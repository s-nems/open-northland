import type { ContentIr } from '@open-northland/content/ir/rows';
import {
  playerWallRows,
  wallLevelHitpoints,
  wallStrengthScales,
} from '@open-northland/content/map/palisade-rows';
import { forEachPlacement } from '@open-northland/content/map/placements';
import type { MapObjectsData } from '@open-northland/content/object-gfx/objects';

const PERCENT = 100;

/** A wall graphic's states and its pool: what the world reads its look by. */
interface WallLook {
  readonly states: number;
  readonly scale: number;
  readonly highest: number;
}

/**
 * The 1-based state level the landscape loader draws a wall graphic of `look` at `level` by, picked as
 * the world draws a standing wall: its hit points' whole percent of its pool, under full, steps down the
 * graphic's states from the highest in equal shares.
 */
export function wallStateLevel(look: WallLook, level: number): number {
  const hitpoints = Math.max(1, wallLevelHitpoints(level, look.scale));
  const max = wallLevelHitpoints(look.highest, look.scale);
  if (hitpoints >= max || look.states <= 0) return look.states;
  const pct = Math.floor((hitpoints * PERCENT) / max);
  return Math.min(look.states - 1, Math.floor((pct * look.states) / PERCENT)) + 1;
}

/**
 * `loader` drawing each wall and gate at the state the world draws it at its level, so a post the
 * world has not taken over yet, and the one „Postaw” holds under the pointer, stands as sunk as the
 * game shows it. Every other object keeps its level.
 */
export function withWallLooks<Loaded>(
  loader: (objects: MapObjectsData) => Promise<Loaded>,
  ir: ContentIr,
): (objects: MapObjectsData) => Promise<Loaded> {
  const walls = playerWallRows(ir);
  const scales = wallStrengthScales(ir);
  const looks = new Map<string, WallLook>();
  for (const gfx of ir.landscapeGfx ?? []) {
    const row = walls.get(gfx.logicType);
    if (row === undefined || gfx.editName === undefined || looks.has(gfx.editName)) continue;
    looks.set(gfx.editName, {
      states: gfx.frames?.length ?? 0,
      scale: scales.get(gfx.index) ?? 1,
      highest: row.maxValency,
    });
  }
  return (objects) => {
    const { types, placements, levels } = objects;
    if (levels === undefined) return loader(objects);
    const drawn = [...levels];
    forEachPlacement(placements, (_hx, _hy, type, at) => {
      const look = looks.get(types[type] ?? '');
      const level = drawn[at];
      if (look !== undefined && level !== undefined) drawn[at] = wallStateLevel(look, level);
    });
    return loader({ ...objects, levels: drawn });
  };
}
