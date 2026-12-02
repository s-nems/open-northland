import type { MapContentNames } from '@open-northland/data/map-format';
import type { HouseWater, HouseWaterOf } from '@open-northland/editor/check';
import type { HeadquartersTest } from '@open-northland/editor/players';

/** What joins a house record's name and level in a key of {@link headquartersKeys}: no name holds it. */
export const HEADQUARTERS_KEY_JOIN = '\u0000';

/** Each house record of the content that is a headquarters, as a key the check worker can hold. */
export function headquartersKeys(names: MapContentNames, isHeadquarters: HeadquartersTest): string[] {
  return names.houses.flatMap(({ name, levels }) =>
    levels
      .filter((level) => isHeadquarters(name, level))
      .map((level) => `${name}${HEADQUARTERS_KEY_JOIN}${level}`),
  );
}

/** What the game's load tests against water of each house record of the content, keyed as
 *  {@link headquartersKeys}; a ship house left out. */
export function housesInWater(names: MapContentNames, houseWater: HouseWaterOf): [string, HouseWater][] {
  return names.houses.flatMap(({ name, levels }) =>
    levels.flatMap((level): [string, HouseWater][] => {
      const water = houseWater(name, level);
      return water === null ? [] : [[`${name}${HEADQUARTERS_KEY_JOIN}${level}`, water]];
    }),
  );
}
