import type { BuildingDoorInfo, BuildingDoorInfoOf } from '../../src/view/projections/index.js';

/** The `(typeId, tribe)` lookup the door-badge and construction-sign projections read a building's
 *  anchors through, from a per-type table: a case that does not vary the tribe passes its map here. */
export function buildingInfoOf(types: ReadonlyMap<number, BuildingDoorInfo>): BuildingDoorInfoOf {
  return (typeId) => (typeId === undefined ? undefined : types.get(typeId));
}
