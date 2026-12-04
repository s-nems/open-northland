import type { ContentSet } from '@open-northland/data';
import { type HouseKey, houseNationOf } from '../../src/systems/readviews/house.js';

// How a test names a house: through these helpers, never through a building's identity fields, so the
// fields can change shape without touching the tests. The content argument is the set the house resolves
// in.

/** The fields a `placeBuilding` command names its house by. */
export { placingHouse as placing, standingHouse } from '../../src/systems/readviews/house.js';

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
