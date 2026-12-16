import type { ConstructionSign } from '@open-northland/render';
import { entitiesWith, nodeOfPosition, positionOfNode, type WorldSnapshot } from '@open-northland/sim';
import {
  buildingLevelOf,
  buildingTypeOf,
  houseOf,
  isBuilding,
  ownerPlayerOf,
  placedPositionOf,
} from '@open-northland/world/game/snapshot/index';
import { doorNode } from './building-points.js';
import type { BuildingDoorInfoOf } from './door-badges.js';

/**
 * One player-coloured construction stand per building carrying `UnderConstruction`, planted at the
 * type's `GfxFlagPoint` sign post or the door node when the content has none. An in-place upgrade
 * re-opens the building as a site, so it signs too.
 */
export function computeConstructionSigns(
  snapshot: WorldSnapshot,
  buildingInfoOf: BuildingDoorInfoOf,
): ConstructionSign[] {
  const out: ConstructionSign[] = [];
  for (const e of entitiesWith(snapshot, 'UnderConstruction')) {
    if (!isBuilding(e)) continue;
    const pos = placedPositionOf(e);
    if (pos === undefined) continue;
    const info = buildingInfoOf(buildingTypeOf(e), houseOf(e), buildingLevelOf(e));
    const player = ownerPlayerOf(e);
    if (info?.flagPoint !== undefined) {
      out.push({
        id: e.id,
        x: pos.x,
        y: pos.y,
        dx: info.flagPoint.x,
        dy: info.flagPoint.y,
        ...(player !== undefined ? { player } : {}),
      });
      continue;
    }
    const node = doorNode(info?.footprint, nodeOfPosition(pos.x, pos.y));
    const dpos = positionOfNode(node.hx, node.hy);
    out.push({ id: e.id, x: dpos.x, y: dpos.y, ...(player !== undefined ? { player } : {}) });
  }
  return out;
}
