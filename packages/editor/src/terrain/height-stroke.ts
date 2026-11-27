import type { EditorTerrain, TerrainEdit } from '../model/index.js';
import type { BrushStamp } from './brush.js';
import type { TerrainUpkeep } from './terrain-upkeep.js';
import { VERTEX_NEIGHBOURS, vertexNeighbour } from './triangles.js';

/** The heights the tools write (UI.md "Teren", „Ustaw wysokość”); the format's lane holds more.
 *  Editor design values. */
export const HEIGHT_RANGE = { least: 0, most: 250, initial: 50 } as const;

/** „Siła” of the height tools. */
export type Strength = 1 | 2 | 3;
export const STRENGTHS: readonly Strength[] = [1, 2, 3];

/** How far one stamp of „Podnieś” or „Obniż” moves the vertex under the brush's centre, by
 *  strength. Editor design values. */
const HEIGHT_STEPS: Readonly<Record<Strength, number>> = { 1: 5, 2: 10, 3: 25 };
/** The share of the way to the mean of its neighbours one stamp of „Wygładź” moves a vertex, by
 *  strength, as a fraction. Editor design values. */
const SMOOTH_SHARES: Readonly<Record<Strength, readonly [number, number]>> = {
  1: [1, 4],
  2: [1, 2],
  3: [1, 1],
};
/** The most one stamp of „Nierówności” moves the vertex under the brush's centre, up or down, by
 *  strength. Editor design values. */
const NOISE_STEPS: Readonly<Record<Strength, number>> = { 1: 5, 2: 10, 3: 25 };
/** The patterns „Nierówności” offers, each its own bumps. Editor design values. */
export const NOISE_PATTERNS = { least: 1, most: 9999, initial: 1 } as const;

/** What a height stroke does at each stamp. „Nierówności” moves each vertex by the amount its pattern
 *  gives it there. */
export type HeightTool =
  | { readonly kind: 'raise' | 'lower' | 'smooth'; readonly strength: Strength }
  | { readonly kind: 'noise'; readonly strength: Strength; readonly pattern: number }
  | { readonly kind: 'level'; readonly height: number };

export interface HeightStroke {
  stamp(stamp: BrushStamp): void;
}

/**
 * How far a stamp of `step` at the centre moves a vertex `distance` cells from the centre of a
 * brush of `radius`: the step times `1 - distance / (radius + 1)`, rounded down. The falloff is an
 * editor design value.
 */
export function heightFalloff(step: number, distance: number, radius: number): number {
  return Math.floor((step * (radius + 1 - distance)) / (radius + 1));
}

/** Odd multipliers that spread the bits of a vertex and a pattern over the hash (32-bit). */
const HASH_CELL = 0x9e3779b1;
const HASH_PATTERN = 0x85ebca77;
const HASH_MIX = [0x7feb352d, 0x846ca68b] as const;

/**
 * The whole amount from `-most` to `most` the pattern `pattern` gives the vertex of the cell `cell`:
 * the same for the same three, and as good as unrelated from one vertex to the next. Integers only.
 */
export function noiseAmount(pattern: number, cell: number, most: number): number {
  let hash = Math.imul(cell, HASH_CELL) ^ Math.imul(pattern, HASH_PATTERN);
  hash = Math.imul(hash ^ (hash >>> 16), HASH_MIX[0]);
  hash = Math.imul(hash ^ (hash >>> 15), HASH_MIX[1]);
  hash ^= hash >>> 16;
  return ((hash >>> 0) % (2 * most + 1)) - most;
}

/**
 * The height a tool may leave where a vertex of height `now` would take `to`: nothing below the
 * least, and nothing above the most, except that a vertex an imported map holds higher stays where
 * it is until a tool lowers it.
 */
export function cappedHeight(now: number, to: number): number {
  if (to <= HEIGHT_RANGE.most) return Math.max(HEIGHT_RANGE.least, to);
  return Math.max(HEIGHT_RANGE.most, Math.min(now, to));
}

/**
 * The height tools of one terrain edit. Every vertex moves alike, whatever its ground: water is a
 * ground like any other, and no height turns it into land. A stamp reads every height before it
 * writes one, and tells the upkeep only the heights it changed.
 */
export function heightStroke(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  upkeep: TerrainUpkeep,
  tool: HeightTool,
): HeightStroke {
  if (tool.kind === 'level') {
    const { least, most } = HEIGHT_RANGE;
    if (!Number.isInteger(tool.height) || tool.height < least || tool.height > most)
      throw new RangeError(`height stroke: no height ${tool.height} in ${least} to ${most}`);
  }
  if (tool.kind === 'noise') {
    const { least, most } = NOISE_PATTERNS;
    if (!Number.isInteger(tool.pattern) || tool.pattern < least || tool.pattern > most)
      throw new RangeError(`height stroke: no pattern ${tool.pattern} in ${least} to ${most}`);
  }
  const { width, height, lanes } = terrain;
  const { elevation } = lanes;

  /** The heights beside `cell` on the map, as their sum and their count. */
  const beside = (cell: number): readonly [sum: number, count: number] => {
    const column = cell % width;
    const row = (cell - column) / width;
    let sum = 0;
    let count = 0;
    for (const step of VERTEX_NEIGHBOURS) {
      const at = vertexNeighbour(width, height, column, row, step);
      if (at === -1) continue;
      sum += elevation[at] ?? 0;
      count++;
    }
    return [sum, count];
  };

  /** The height `cell`, `distance` from the centre of a brush of `radius`, takes at this stamp. */
  const heightAt = (cell: number, distance: number, radius: number): number => {
    const now = elevation[cell] ?? 0;
    switch (tool.kind) {
      case 'raise':
        return now + heightFalloff(HEIGHT_STEPS[tool.strength], distance, radius);
      case 'lower':
        return now - heightFalloff(HEIGHT_STEPS[tool.strength], distance, radius);
      case 'level':
        return tool.height;
      case 'noise': {
        const amount = noiseAmount(tool.pattern, cell, NOISE_STEPS[tool.strength]);
        return now + Math.sign(amount) * heightFalloff(Math.abs(amount), distance, radius);
      }
      case 'smooth': {
        const [sum, count] = beside(cell);
        if (count === 0) return now;
        const [share, of] = SMOOTH_SHARES[tool.strength];
        // Rounded toward the vertex's own height.
        return now + Math.trunc(((sum - count * now) * share) / (count * of));
      }
    }
  };

  let heights = new Uint8Array(0);
  return {
    stamp({ cells, distances, radius, box }) {
      upkeep.covered(cells);
      if (heights.length < cells.length) heights = new Uint8Array(cells.length);
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i] ?? 0;
        heights[i] = cappedHeight(elevation[cell] ?? 0, heightAt(cell, distances[i] ?? 0, radius));
      }
      let changed = false;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i] ?? 0;
        const to = heights[i] ?? 0;
        if (to === elevation[cell]) continue;
        edit.set('elevation', cell, to);
        changed = true;
      }
      if (changed) upkeep.elevationChanged(box);
    },
  };
}
