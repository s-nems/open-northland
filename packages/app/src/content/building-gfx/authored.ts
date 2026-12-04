import {
  type AuthoredBuildingDraw,
  type BuildingTypeBinding,
  buildingBodiesRebound,
  lookupFrame,
  type SpriteSheet,
} from '@open-northland/render';
import { entitiesWith, nodeOfPosition, type WorldSnapshot } from '@open-northland/sim';
import { buildingTypeOf, positionOf } from '../../game/snapshot/base.js';
import { houseArtOf, houseOf } from '../../game/snapshot/house.js';
import type { AuthoredPlacement } from '../../game/world/authored-placements.js';
import { type AuthoredHolyFireVariant, holyFireLookup, servedAtlasStem } from '../ir/joins.js';
import type { ContentIr } from '../ir/rows.js';
import { HOUSE_ATLAS, skinPalettePool } from './families.js';
import { landscapeOverlayRefs } from './landscape-overlays.js';

type AuthoredBodies = Map<number, AuthoredBuildingDraw>;
type AuthoredFires = Map<number, AuthoredHolyFireVariant>;

/**
 * Write into `byEntity` and `fires` the body each building of `snapshot` takes from the authored
 * placement on its anchor; returns how many bodies the sheet lacks. A civilization chosen in the lobby
 * takes its own canonical body, so a building of another type or tribe than its placement gets none.
 */
function joinAuthoredBodies(
  sheet: SpriteSheet,
  placements: readonly AuthoredPlacement[],
  snapshot: WorldSnapshot,
  ir: ContentIr | null,
  byEntity: AuthoredBodies,
  fires: AuthoredFires,
): number {
  const byAnchor = new Map(
    placements.flatMap((p) =>
      p.kind === 'building' && p.graphics !== undefined ? [[`${p.x},${p.y}`, p] as const] : [],
    ),
  );
  let skipped = 0;
  for (const entity of entitiesWith(snapshot, 'Building')) {
    const position = positionOf(entity);
    if (position === undefined) continue;
    const { hx, hy } = nodeOfPosition(position.x, position.y);
    const placement = byAnchor.get(`${hx},${hy}`);
    if (placement?.graphics === undefined) continue;
    const house = houseOf(entity);
    if (house === undefined || buildingTypeOf(entity) !== placement.typeId) continue;
    if (houseArtOf(house).tribe !== placement.tribe) continue;
    const row = skinPalettePool(placement.graphics, entity.id)[0];
    if (row === undefined) continue;
    const stem = servedAtlasStem(row);
    if (stem === undefined) continue;
    const isDefault = stem === HOUSE_ATLAS;
    const atlas = isDefault ? sheet.kindLayers?.building?.atlas : sheet.families?.[stem]?.atlas;
    if (atlas === undefined || lookupFrame(atlas, row.bobId) === null) {
      skipped++;
      continue;
    }
    fires.set(entity.id, {
      typeId: placement.typeId,
      tribe: placement.tribe,
      editName: row.editName,
      level: row.level,
    });
    byEntity.set(entity.id, {
      typeId: placement.typeId,
      tribe: placement.tribe,
      level: row.level,
      landscapeOverlays:
        landscapeOverlayRefs(ir, placement.tribe, row.editName)[placement.typeId]?.[row.level] ?? [],
      body: isDefault ? row.bobId : { layer: stem, bob: row.bobId },
      ...(row.flagPoint !== undefined ? { flagPoint: row.flagPoint } : {}),
    });
  }
  return skipped;
}

/** `sheet` drawing the bodies of `byEntity`, its holy fires on the variants of `fires`. */
function withBodies(
  sheet: SpriteSheet,
  binding: BuildingTypeBinding,
  ir: ContentIr | null,
  byEntity: AuthoredBodies,
  fires: AuthoredFires,
): SpriteSheet {
  return {
    ...sheet,
    bindings: { ...sheet.bindings, building: { ...binding, byEntity } },
    ...(ir !== null && sheet.holyFire !== undefined ? { holyFire: holyFireLookup(ir, fires) } : {}),
  };
}

/** Bind once, before the first draw; subsequent frames only look up the entity id. On restore the map
 *  is rejoined by anchor and type. Approximation: a replacement of the same type on that exact anchor
 *  inherits its authored appearance after loading a save; saves carry no presentation provenance. */
export function authoredBuildingSheet(
  sheet: SpriteSheet,
  placements: readonly AuthoredPlacement[],
  snapshot: WorldSnapshot,
  ir: ContentIr | null = null,
): { sheet: SpriteSheet; skipped: number } {
  const binding = sheet.bindings.building;
  if (binding === undefined || typeof binding === 'number') return { sheet, skipped: 0 };
  const byEntity: AuthoredBodies = new Map();
  const fires: AuthoredFires = new Map();
  const skipped = joinAuthoredBodies(sheet, placements, snapshot, ir, byEntity, fires);
  if (byEntity.size === 0) return { sheet, skipped };
  return { sheet: withBodies(sheet, binding, ir, byEntity, fires), skipped };
}

/** A sheet whose authored building bodies are joined to one world after another. */
export interface RebindableBuildingSheet {
  readonly sheet: SpriteSheet;
  /** Take the bodies `placements` give the buildings of `snapshot` in place of the ones held; returns
   *  how many bodies the sheet lacks. */
  bind(placements: readonly AuthoredPlacement[], snapshot: WorldSnapshot): number;
}

/**
 * `sheet` for a view whose world is built anew while the sheet stays: each {@link
 * RebindableBuildingSheet.bind} joins the authored bodies as {@link authoredBuildingSheet} does, by
 * the entity ids of the world it is given. A sheet without building bindings stays as it is.
 */
export function rebindableBuildingSheet(sheet: SpriteSheet, ir: ContentIr | null): RebindableBuildingSheet {
  const binding = sheet.bindings.building;
  if (binding === undefined || typeof binding === 'number') return { sheet, bind: () => 0 };
  const byEntity: AuthoredBodies = new Map();
  const fires: AuthoredFires = new Map();
  const bound = withBodies(sheet, binding, ir, byEntity, fires);
  return {
    sheet: bound,
    bind(placements, snapshot) {
      byEntity.clear();
      fires.clear();
      const skipped = joinAuthoredBodies(sheet, placements, snapshot, ir, byEntity, fires);
      const rebound = bound.bindings.building;
      // What the renderer gathered from the bodies of the world before no longer holds.
      if (rebound !== undefined && typeof rebound !== 'number') buildingBodiesRebound(rebound);
      return skipped;
    },
  };
}
