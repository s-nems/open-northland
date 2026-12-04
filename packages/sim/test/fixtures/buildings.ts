import type { ContentSet } from '@open-northland/data';
import { buildLook, type LookEntry, lookById, lookOfType } from '../../src/core/content-index/looks.js';
import { contentIndex } from '../../src/core/content-index.js';
import type { MissionHouseRef } from '../../src/systems/missions/script.js';
import { type HouseKey, houseNationOf, placingHouse } from '../../src/systems/readviews/house.js';

// How a test names a house: through these helpers, never through a building's identity fields, so the
// fields can change shape without touching the tests. The content argument is the set the house resolves
// in.

/** The fields a `placeBuilding` command names its house by. */
export { placingHouse as placing, standingHouse } from '../../src/systems/readviews/house.js';

/** The nation a standing building's house follows; undefined for a house of a set every nation shares. */
export function nationOf(content: ContentSet, building: HouseKey): number | undefined {
  return houseNationOf(content, building);
}

/** The first look of `buildingType` in pack order, for a test whose content stands the type on one
 *  footprint whichever nation builds it. */
export function typeHouse(content: ContentSet, buildingType: number): HouseKey {
  const look = contentIndex(content).looks.byId.find((each) => each.typeId === buildingType);
  if (look === undefined) throw new Error(`no look of type ${buildingType}`);
  return { look: look.id };
}

/** The look `variant` of `buildingType` in `tribe`'s current set. */
export function namedHouse(
  content: ContentSet,
  buildingType: number,
  tribe: number,
  variant: string,
): HouseKey {
  const tables = contentIndex(content).looks;
  const set = tables.currentSetOfTribe.get(tribe);
  const look =
    set === undefined
      ? undefined
      : tables.pairs
          .get(set)
          ?.get(buildingType)
          ?.find((each) => each.variant === variant);
  if (look === undefined) throw new Error(`tribe ${tribe} has no look "${variant}" of type ${buildingType}`);
  return { look: look.id };
}

/** The look `tribe` builds `buildingType` as, for a caller assembling a building directly. */
export function lookBuiltBy(content: ContentSet, buildingType: number, tribe: number): LookEntry {
  const look = buildLook(contentIndex(content).looks, tribe, buildingType);
  if (look === undefined) throw new Error(`tribe ${tribe} builds no look of type ${buildingType}`);
  return look;
}

/** Stand `house`, a building's mutable component, as `tribe`'s house of its type. */
export function retribeHouse(
  content: ContentSet,
  house: { buildingType: number; look: number },
  tribe: number,
): void {
  house.look = lookBuiltBy(content, house.buildingType, tribe).id;
}

/** Stand `house`, a building's mutable component, as type `typeId` in place, at the look its own set
 *  raises that type as. */
export function retypeHouse(
  content: ContentSet,
  house: { buildingType: number; look: number },
  typeId: number,
): void {
  const tables = contentIndex(content).looks;
  const current = lookById(tables, house.look);
  const look = current === undefined ? undefined : lookOfType(tables, current, typeId);
  if (look === undefined) throw new Error(`look ${house.look} raises no look of type ${typeId}`);
  house.buildingType = typeId;
  house.look = look.id;
}

/** The building type a placement's look stands as; undefined for no placement or a look of no row. */
export function placedType(
  content: ContentSet,
  placement: { readonly look: number } | null | undefined,
): number | undefined {
  return placement == null ? undefined : lookById(contentIndex(content).looks, placement.look)?.typeId;
}

/** `value` with the building type its look stands as where it is a placement or a site, so a test can
 *  match the type a decision placed; anything else is returned as it is. */
export function typedPlacement(content: ContentSet, value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('look' in value)) return value;
  const { look } = value;
  if (typeof look !== 'number') return value;
  return { ...value, buildingType: placedType(content, { look }) };
}

/** A script line's house: `buildingType` as `tribe` builds it, at `stage`. */
export function houseRef(
  content: ContentSet,
  buildingType: number,
  tribe: number,
  stage = 0,
): MissionHouseRef {
  return { look: placingHouse(content, buildingType, tribe).look, stage };
}
