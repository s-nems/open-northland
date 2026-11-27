import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import { isOwnedUnit, type OwnedUnit, shownUnits } from '@open-northland/editor/objects';
import type { ObjectsMap } from '../map.js';

/**
 * The building, person, vehicle or signpost on node `(hx, hy)` as the view holds it: the first one the
 * documents stand there of a player whose units the match creates, else the building whose walls stand
 * there in the world the view shows. Null for none. It costs a pass over the units.
 */
export function ownedOn(
  scope: Pick<MapScopeModel, 'script' | 'terrain'>,
  map: Pick<ObjectsMap, 'buildingOn'>,
  hx: number,
  hy: number,
): OwnedUnit | null {
  const { script, terrain } = scope;
  const shown = shownUnits(script);
  const standing = script.units.find(
    (unit): unit is OwnedUnit => isOwnedUnit(unit) && unit.hx === hx && unit.hy === hy && shown(unit),
  );
  if (standing !== undefined) return standing;
  const id = map.buildingOn(hy * terrain.width * HALF_CELLS_PER_CELL + hx);
  const building = id === null ? undefined : script.units.find((unit) => unit.id === id);
  return building !== undefined && isOwnedUnit(building) ? building : null;
}
