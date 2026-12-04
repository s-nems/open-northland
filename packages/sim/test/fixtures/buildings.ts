import type { ContentSet } from '@open-northland/data';
import { type HouseKey, houseNationOf } from '../../src/systems/readviews/house.js';

// How a test names a house: through these helpers, never through a building's identity fields, so the
// fields can change shape without touching the tests. The content argument is the set the house resolves
// in.

/** A house as a command or component literal names it. */
interface HouseFields {
  readonly buildingType: number;
  readonly tribe: number;
  readonly record?: string;
}

/** The identity fields of a house: `buildingType` as `tribe` builds it, or as the house `record` a map
 *  names. */
function identity(buildingType: number, tribe: number, record: string | undefined): HouseFields {
  return { buildingType, tribe, ...(record === undefined ? {} : { record }) };
}

/** The fields a `placeBuilding` command names its house by. */
export function placing(
  _content: ContentSet,
  buildingType: number,
  tribe: number,
  record?: string,
): HouseFields {
  return identity(buildingType, tribe, record);
}

/** The identity fields of a `Building` component literal. */
export function standingHouse(
  _content: ContentSet,
  buildingType: number,
  tribe: number,
  record?: string,
): HouseFields {
  return identity(buildingType, tribe, record);
}

/** The nation a standing building's house follows. */
export function nationOf(_content: ContentSet, building: HouseKey): number {
  return houseNationOf(building);
}

/** Stand `house`, a building's mutable component, as `tribe`'s house of its type. */
export function retribeHouse(
  _content: ContentSet,
  house: { buildingType: number; tribe: number },
  tribe: number,
): void {
  house.tribe = tribe;
}
