import type { MapScopeModel } from '@open-northland/editor/model';
import { isOwnedUnit, nodeIndex, type OwnedUnit, shownUnits } from '@open-northland/editor/objects';
import type { ObjectsMap } from '../map.js';

/** The first building, person, vehicle or signpost the documents stand on node `(hx, hy)` of a player
 *  whose units the match creates; null for none. It costs a pass over the units. */
export function standingOn(scope: Pick<MapScopeModel, 'script'>, hx: number, hy: number): OwnedUnit | null {
  const shown = shownUnits(scope.script);
  return (
    scope.script.units.find(
      (unit): unit is OwnedUnit => isOwnedUnit(unit) && unit.hx === hx && unit.hy === hy && shown(unit),
    ) ?? null
  );
}

/**
 * The building, person, vehicle or signpost that takes node `(hx, hy)` as the view holds it: the one
 * standing there (`standingOn`), else the building whose walls stand there in the world the view shows.
 * Null for none. A click picks what is drawn under it instead: walls reach past a building's picture.
 */
export function ownedOn(
  scope: Pick<MapScopeModel, 'script' | 'terrain'>,
  map: Pick<ObjectsMap, 'buildingOn'>,
  hx: number,
  hy: number,
): OwnedUnit | null {
  const standing = standingOn(scope, hx, hy);
  if (standing !== null) return standing;
  const id = map.buildingOn(nodeIndex(scope.terrain, hx, hy));
  const building = id === null ? undefined : scope.script.units.find((unit) => unit.id === id);
  return building !== undefined && isOwnedUnit(building) ? building : null;
}
