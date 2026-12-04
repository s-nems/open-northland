import type { BuildingType, GoodQuantity } from '@open-northland/data';

/**
 * The `[GfxHouse]` graphics-table fields keyed by building `typeId`. The logic house table carries none
 * of them.
 */
export interface BuildingGraphicsOverlays {
  readonly constructionCosts: ReadonlyMap<number, GoodQuantity[]>;
  /** Building `typeId` → the next size level's `typeId`. */
  readonly upgradeTargets: ReadonlyMap<number, number>;
}

/**
 * Joins the graphics-table overlays onto the logic buildings by `typeId`. A building the graphics table
 * omits keeps its schema defaults, which leaves it with no cost or upgrade target.
 */
export function applyBuildingGraphicsOverlays(
  buildings: readonly BuildingType[],
  overlays: BuildingGraphicsOverlays,
): BuildingType[] {
  return buildings.map((b) => {
    const cost = overlays.constructionCosts.get(b.typeId);
    const upgradeTarget = overlays.upgradeTargets.get(b.typeId);
    return {
      ...b,
      ...(cost ? { construction: cost } : {}),
      ...(upgradeTarget !== undefined ? { upgradeTarget } : {}),
    };
  });
}
