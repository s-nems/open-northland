import type { MapContentNames } from '@open-northland/map-format';
import { contentHouses, houseKey } from '../objects/building-house.js';
import type { HeadquartersTest } from '../players/index.js';
import type { HouseWater, HouseWaterOf } from './catalogue/ground.js';

/** Each house of the content that is a headquarters, as a key (`houseKey`) the check worker can hold. */
export function headquartersKeys(names: MapContentNames, isHeadquarters: HeadquartersTest): string[] {
  return contentHouses(names).filter(isHeadquarters).map(houseKey);
}

/** What the game's load tests against water of each house of the content, keyed as
 *  {@link headquartersKeys}; a ship house left out. */
export function housesInWater(names: MapContentNames, houseWater: HouseWaterOf): [string, HouseWater][] {
  return contentHouses(names).flatMap((house): [string, HouseWater][] => {
    const water = houseWater(house);
    return water === null ? [] : [[houseKey(house), water]];
  });
}
