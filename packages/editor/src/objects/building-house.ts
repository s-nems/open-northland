import type { TerrainEntities } from '@open-northland/data';
import type { MapContentNames, ScriptDocument } from '@open-northland/map-format';

type Building = Extract<ScriptDocument['units'][number], { kind: 'building' }>;

/**
 * What a building unit stands as: the fields of the unit that name its house. A building unit is one,
 * so a reader passes the unit itself. Only this module and the app's join of a house to the content
 * (`PlayerChoices`) read or write the fields.
 */
export type BuildingHouse = Pick<Building, 'house' | 'level'>;

/** The fields of `house` alone, for a copy or a shape that must not carry the rest of a unit. */
export function houseOf(house: BuildingHouse): BuildingHouse {
  return { house: house.house, level: house.level };
}

/** `unit` standing as `house`. */
export function withHouse<T extends Building>(unit: T, house: BuildingHouse): T {
  return { ...unit, ...houseOf(house) };
}

/** `house` as a key two houses share only when they are the same; no name holds the separator. */
export function houseKey(house: BuildingHouse): string {
  return `${house.house}\u0000${house.level}`;
}

/** How a house the content lacks reads: as the map spells it. */
export function houseText(house: BuildingHouse): string {
  return house.house;
}

/** Where `house` stands in its chain, as the level picker counts. */
export function houseLevel(house: BuildingHouse): number {
  return house.level;
}

/** `house` at `level` of its chain. */
export function atHouseLevel(house: BuildingHouse, level: number): BuildingHouse {
  return { house: house.house, level };
}

/** The house a world's lowered building row stands as, the house of the unit it was lowered from. */
export function loweredHouse(row: TerrainEntities['buildings'][number]): BuildingHouse {
  return { house: row.name, level: row.level };
}

/** Every house the content names, in the names view's order. */
export function contentHouses(names: MapContentNames): BuildingHouse[] {
  return names.houses.flatMap(({ name, levels }) => levels.map((level) => ({ house: name, level })));
}
