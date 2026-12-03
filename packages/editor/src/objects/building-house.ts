import type { TerrainEntities } from '@open-northland/data';
import { FIRST_BUILDING_STAGE, type MapContentNames, type ScriptDocument } from '@open-northland/map-format';

type Building = Extract<ScriptDocument['units'][number], { kind: 'building' }>;

/**
 * What a building unit stands as: the fields of the unit that name its house. A building unit is one,
 * so a reader passes the unit itself. Only this module and the app's join of a house to the content
 * (`PlayerChoices`) read or write the fields.
 */
export type BuildingHouse = Pick<Building, 'houseType' | 'set' | 'variant' | 'stage'>;

/** The fields of `house` alone as a document writes them, without a variant it lacks or its first
 *  stage: for a copy or a shape that must not carry the rest of a unit. */
export function houseOf(house: BuildingHouse): BuildingHouse {
  const { houseType, set, variant, stage = FIRST_BUILDING_STAGE } = house;
  return {
    houseType,
    set,
    ...(variant === undefined ? {} : { variant }),
    ...(stage === FIRST_BUILDING_STAGE ? {} : { stage }),
  };
}

/** `unit` standing as `house`, with nothing left of the house it stood as. */
export function withHouse<T extends BuildingHouse>(
  unit: T,
  house: BuildingHouse,
): Omit<T, keyof BuildingHouse> & BuildingHouse {
  const { houseType: _houseType, set: _set, variant: _variant, stage: _stage, ...rest } = unit;
  return { ...rest, ...houseOf(house) };
}

/** `house` as a key two houses share only when they are the same; no name holds the separator. */
export function houseKey(house: BuildingHouse): string {
  const { houseType, set, variant = '' } = house;
  return [set, houseType, variant, houseStage(house)].join('\u0000');
}

/** How a house the content lacks reads: as the map spells its set, type and variant. */
export function houseText(house: BuildingHouse): string {
  const variant = house.variant === undefined ? '' : `#${house.variant}`;
  return `${house.set}/${house.houseType}${variant}`;
}

/** The stage of its look `house` stands at, as the stage picker counts. */
export function houseStage(house: BuildingHouse): number {
  return house.stage ?? FIRST_BUILDING_STAGE;
}

/** `house` at `stage` of its look. */
export function atHouseStage(house: BuildingHouse, stage: number): BuildingHouse {
  return houseOf({ ...house, stage });
}

/** The house a world's lowered building row stands as, the house of the unit it was lowered from. */
export function loweredHouse(row: TerrainEntities['buildings'][number]): BuildingHouse {
  return houseOf(row);
}

/** Every house the content names, each look at each of its stages, in the names view's order. */
export function contentHouses(names: Pick<MapContentNames, 'buildingLooks'>): BuildingHouse[] {
  return names.buildingLooks.flatMap((look) =>
    Array.from({ length: look.stages }, (_, stage) => houseOf({ ...look, stage })),
  );
}
