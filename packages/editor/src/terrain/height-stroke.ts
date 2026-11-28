import type { EditorTerrain, TerrainEdit } from '../model/index.js';
import type { BrushStamp } from './brush.js';
import type { TerrainUpkeep } from './terrain-upkeep.js';

/** The heights the tools write; the format's lane holds more.
 *  Editor design values. */
export const HEIGHT_RANGE = { least: 0, most: 250, initial: 50 } as const;

/** „Siła” of the height tools. */
export type Strength = 1 | 2 | 3;
export const STRENGTHS: readonly Strength[] = [1, 2, 3];

/** How far one stamp of „Podnieś” or „Obniż” moves the vertex under the brush's centre, by
 *  strength. Editor design values. */
const HEIGHT_STEPS: Readonly<Record<Strength, number>> = { 1: 5, 2: 10, 3: 25 };
/** The share of the way to its target one stamp of „Wygładź” moves the vertex under the brush's centre,
 *  by strength, as a fraction; the rest of the brush moves less by the falloff. Editor design values. */
const SMOOTH_SHARES: Readonly<Record<Strength, readonly [number, number]>> = {
  1: [1, 4],
  2: [1, 2],
  3: [1, 1],
};
/** The most one stamp of „Nierówności” moves the vertex under the brush's centre, up or down, by
 *  strength. Editor design values. */
const NOISE_STEPS: Readonly<Record<Strength, number>> = { 1: 5, 2: 10, 3: 25 };
/** A held „Nierówności” takes another pattern this often, so a brush held still keeps roughening
 *  differently: four patterns a second. An editor design value. */
export const NOISE_REROLL_MS = 250;

/** What „Wygładź” moves the heights under the brush toward: their mean, which levels the ground, or
 *  the plane fitted through them, which keeps the place's general slope. */
export type SmoothTarget = 'mean' | 'plane';
export const SMOOTH_TARGETS: readonly SmoothTarget[] = ['mean', 'plane'];

/** What a height stroke does at each stamp. „Nierówności” moves each vertex by the amount its pattern
 *  gives it there: the stroke's `seed` picks the patterns, and the pattern changes every
 *  {@link NOISE_REROLL_MS} of `clock` (ms) from the first stamp. */
export type HeightTool =
  | { readonly kind: 'raise' | 'lower'; readonly strength: Strength }
  | { readonly kind: 'smooth'; readonly strength: Strength; readonly target: SmoothTarget }
  | {
      readonly kind: 'noise';
      readonly strength: Strength;
      readonly seed: number;
      readonly clock: () => number;
    }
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
const HASH_SEED = 0xc2b2ae35;

/** The pattern a stroke of `seed` uses in its `tick`-th span of {@link NOISE_REROLL_MS}. */
export function noisePattern(seed: number, tick: number): number {
  return (Math.imul(seed, HASH_SEED) + tick) | 0;
}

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
  if (tool.kind === 'noise' && !Number.isInteger(tool.seed))
    throw new RangeError(`height stroke: no seed ${tool.seed}`);
  const { width, lanes } = terrain;
  const { elevation } = lanes;
  /** When the stroke's first stamp fell, by the noise's clock. */
  let began: number | null = null;
  /** The pattern of this stamp of „Nierówności”. */
  let pattern = 0;
  /** The heights „Wygładź” moves toward at this stamp, by the stamp's covered vertex. */
  let targets = new Float64Array(0);

  /** The height `cell`, the `index`-th of a stamp `distance` from the centre of a brush of `radius`,
   *  takes at this stamp. */
  const heightAt = (cell: number, index: number, distance: number, radius: number): number => {
    const now = elevation[cell] ?? 0;
    switch (tool.kind) {
      case 'raise':
        return now + heightFalloff(HEIGHT_STEPS[tool.strength], distance, radius);
      case 'lower':
        return now - heightFalloff(HEIGHT_STEPS[tool.strength], distance, radius);
      case 'level':
        return tool.height;
      case 'noise': {
        const amount = noiseAmount(pattern, cell, NOISE_STEPS[tool.strength]);
        return now + Math.sign(amount) * heightFalloff(Math.abs(amount), distance, radius);
      }
      case 'smooth': {
        const [share, of] = SMOOTH_SHARES[tool.strength];
        const moved = ((targets[index] ?? now) - now) * share * (radius + 1 - distance);
        return now + Math.round(moved / (of * (radius + 1)));
      }
    }
  };

  let heights = new Uint8Array(0);
  return {
    stamp({ cells, distances, radius, box }) {
      upkeep.covered(cells);
      if (tool.kind === 'noise') {
        const now = tool.clock();
        began ??= now;
        pattern = noisePattern(tool.seed, Math.floor((now - began) / NOISE_REROLL_MS));
      }
      if (tool.kind === 'smooth') {
        if (targets.length < cells.length) targets = new Float64Array(cells.length);
        smoothTargets(elevation, width, cells, tool.target, targets);
      }
      if (heights.length < cells.length) heights = new Uint8Array(cells.length);
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i] ?? 0;
        heights[i] = cappedHeight(elevation[cell] ?? 0, heightAt(cell, i, distances[i] ?? 0, radius));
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

/** Below this the vertices of a stamp lie on one line, and no plane is fitted through them. */
const COLLINEAR = 1e-9;

/**
 * Writes into `into` the height each vertex of `cells` moves toward under „Wygładź”: the mean of their
 * heights, or for `plane` the least-squares plane through them. A vertex sits at its node, two half
 * cells a column and an odd row one further east, so a slope the map draws evenly is a plane here.
 * A stamp on one line, as a brush of one vertex, falls back to the mean.
 * The plane follows the original editor's behaviour as the owner describes it, unconfirmed.
 */
function smoothTargets(
  elevation: ArrayLike<number>,
  width: number,
  cells: Uint32Array,
  target: SmoothTarget,
  into: Float64Array,
): void {
  const count = cells.length;
  const xOf = (cell: number): number => {
    const column = cell % width;
    return 2 * column + (((cell - column) / width) & 1);
  };
  const yOf = (cell: number): number => Math.floor(cell / width);
  let sumX = 0;
  let sumY = 0;
  let sumH = 0;
  for (const cell of cells) {
    sumX += xOf(cell);
    sumY += yOf(cell);
    sumH += elevation[cell] ?? 0;
  }
  const meanX = sumX / count;
  const meanY = sumY / count;
  const meanH = sumH / count;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  let xh = 0;
  let yh = 0;
  if (target === 'plane') {
    for (const cell of cells) {
      const x = xOf(cell) - meanX;
      const y = yOf(cell) - meanY;
      const h = (elevation[cell] ?? 0) - meanH;
      xx += x * x;
      xy += x * y;
      yy += y * y;
      xh += x * h;
      yh += y * h;
    }
  }
  const det = xx * yy - xy * xy;
  const fits = target === 'plane' && det > COLLINEAR;
  const slopeX = fits ? (xh * yy - yh * xy) / det : 0;
  const slopeY = fits ? (yh * xx - xh * xy) / det : 0;
  for (let i = 0; i < count; i++) {
    const cell = cells[i] ?? 0;
    into[i] = meanH + slopeX * (xOf(cell) - meanX) + slopeY * (yOf(cell) - meanY);
  }
}
