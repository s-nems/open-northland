import type { EditorTerrain, TerrainEdit } from '../model/index.js';
import type { BrushStamp } from './brush.js';
import type { GroundRules, MaterialKind } from './ground-rules.js';
import { type GroundStroke, groundStroke } from './ground-stroke.js';
import type { TerrainUpkeep } from './terrain-upkeep.js';
import { VERTEX_NEIGHBOURS, vertexNeighbour } from './triangles.js';

/** The heights the tools write (UI.md "Teren", „Ustaw wysokość”). Editor design values. */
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

/** What a height stroke does at each stamp. */
export type HeightTool =
  | { readonly kind: 'raise' | 'lower' | 'smooth'; readonly strength: Strength }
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

/**
 * The height tools of one terrain edit. Water keeps its height under every tool but „Podnieś”,
 * which lifts the bottom: a water vertex raised above 0 takes the land material most of its six
 * neighbours hold, the one of lower priority on a tie, or `dryGround` where no land is beside the lifted
 * bottom. A vertex takes it without the brush stamp's step to its neighbours, so no land beside it
 * changes its ground.
 */
export function heightStroke(
  terrain: EditorTerrain,
  edit: TerrainEdit,
  rules: GroundRules,
  upkeep: TerrainUpkeep,
  tool: HeightTool,
  dryGround: string,
): HeightStroke {
  if (tool.kind === 'level') {
    const { least, most } = HEIGHT_RANGE;
    if (!Number.isInteger(tool.height) || tool.height < least || tool.height > most)
      throw new RangeError(`height stroke: no height ${tool.height} in ${least} to ${most}`);
  }
  const { width, height, lanes, names } = terrain;
  const { elevation, materials } = lanes;
  /** The kind and the rank of each name of the material dictionary, which only grows. */
  const kinds: MaterialKind[] = [];
  const ranks: number[] = [];
  const know = (): void => {
    for (let at = kinds.length; at < names.materials.length; at++) {
      const rank = rules.rankOf(names.materials[at] ?? '');
      ranks.push(rank);
      kinds.push(rules.materials[rank]?.kind ?? 'void');
    }
  };
  const isWater = (cell: number): boolean => kinds[materials[cell] ?? 0] === 'water';
  const drying = new Map<string, GroundStroke>();
  const dry = (material: string, cells: readonly number[]): void => {
    let stroke = drying.get(material);
    if (stroke === undefined) {
      stroke = groundStroke(terrain, edit, rules, upkeep, { material, spread: false });
      drying.set(material, stroke);
    }
    stroke.paint(cells);
    know();
  };

  /** The land material most of the six neighbours of `cell` hold, or undefined beside no land. */
  const landBeside = (cell: number): string | undefined => {
    const column = cell % width;
    const row = (cell - column) / width;
    const counts = new Map<number, number>();
    for (const step of VERTEX_NEIGHBOURS) {
      const beside = vertexNeighbour(width, height, column, row, step);
      if (beside === -1) continue;
      const material = materials[beside] ?? 0;
      if (kinds[material] === 'land') counts.set(material, (counts.get(material) ?? 0) + 1);
    }
    let best: number | undefined;
    for (const [material, count] of counts) {
      const most = best === undefined ? 0 : (counts.get(best) ?? 0);
      const lower = best !== undefined && (ranks[material] ?? 0) > (ranks[best] ?? 0);
      if (count > most || (count === most && lower)) best = material;
    }
    return best === undefined ? undefined : names.materials[best];
  };

  /** Turns the lifted bottom `cells` into land, from the shore inwards. */
  const dryOut = (cells: readonly number[]): void => {
    let waiting = cells;
    while (waiting.length > 0) {
      const byMaterial = new Map<string, number[]>();
      const still: number[] = [];
      for (const cell of waiting) {
        const material = landBeside(cell);
        if (material === undefined) still.push(cell);
        else {
          const own = byMaterial.get(material);
          if (own === undefined) byMaterial.set(material, [cell]);
          else own.push(cell);
        }
      }
      if (byMaterial.size === 0) {
        dry(dryGround, still);
        return;
      }
      for (const [material, own] of byMaterial) dry(material, own);
      waiting = still;
    }
  };

  /** The mean of the heights beside `cell` on the map, as their sum and their count. */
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
        return Math.min(
          HEIGHT_RANGE.most,
          now + heightFalloff(HEIGHT_STEPS[tool.strength], distance, radius),
        );
      case 'lower':
        return Math.max(
          HEIGHT_RANGE.least,
          now - heightFalloff(HEIGHT_STEPS[tool.strength], distance, radius),
        );
      case 'level':
        return tool.height;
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
      know();
      upkeep.covered(cells);
      // Every height is read before any is written, so a vertex is smoothed by its neighbours as
      // they stood.
      if (heights.length < cells.length) heights = new Uint8Array(cells.length);
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i] ?? 0;
        const keeps = isWater(cell) && tool.kind !== 'raise';
        heights[i] = keeps ? (elevation[cell] ?? 0) : heightAt(cell, distances[i] ?? 0, radius);
      }
      const lifted: number[] = [];
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i] ?? 0;
        const to = heights[i] ?? 0;
        if (to === elevation[cell]) continue;
        edit.set('elevation', cell, to);
        if (to > 0 && isWater(cell)) lifted.push(cell);
      }
      upkeep.elevationChanged(box);
      if (lifted.length > 0) dryOut(lifted);
    },
  };
}
