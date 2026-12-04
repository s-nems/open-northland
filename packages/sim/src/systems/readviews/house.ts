import { buildingHitpointsFor, type ContentSet } from '@open-northland/data';
import { contentIndex } from '../../core/content-index.js';

/** A house as the identity accessors read it: a {@link Building} component, or a type a tribe would
 *  place. Every rule that depends on which house a building stands as reads it through this file or
 *  `footprint/geometry.ts`, never through the fields. */
export interface HouseKey {
  readonly buildingType: number;
  readonly tribe: number;
  readonly record?: string | undefined;
}

/** A house as a command or a component literal names it; a {@link HouseKey} too. */
export interface HouseFields {
  readonly buildingType: number;
  readonly tribe: number;
  readonly record?: string;
}

/** The identity fields a `placeBuilding` command names its house by, and a {@link HouseKey} for a
 *  house not yet standing: `buildingType` as `tribe` builds it, or as the map `record` names it.
 *  `content` is the set the house resolves in. */
export function placingHouse(
  _content: ContentSet,
  buildingType: number,
  tribe: number,
  record?: string,
): HouseFields {
  return { buildingType, tribe, ...(record === undefined ? {} : { record }) };
}

/** The identity fields of a `Building` component an authored setup stands directly, named as
 *  {@link placingHouse} names them. */
export function standingHouse(
  _content: ContentSet,
  buildingType: number,
  tribe: number,
  record?: string,
): HouseFields {
  return { buildingType, tribe, ...(record === undefined ? {} : { record }) };
}

/** The nation whose rules the house body follows: its bow and watch band, its in-house programs, its
 *  build and upgrade permission, the recipe gate while no worker is bound, the vehicle a yard site
 *  launches. */
export function houseNationOf(house: HouseKey): number {
  return house.tribe;
}

/** The house's max hit points, or undefined for an unknown type or one that carries none. */
export function houseHitpointsOf(content: ContentSet, house: HouseKey): number | undefined {
  const type = contentIndex(content).buildings.get(house.buildingType);
  return type === undefined ? undefined : buildingHitpointsFor(type, house.tribe);
}

/** A detached copy of `house`'s identity, for a holder that must notice when the building changes it. */
export function houseKeyOf(house: HouseKey): HouseKey {
  return {
    buildingType: house.buildingType,
    tribe: house.tribe,
    ...(house.record === undefined ? {} : { record: house.record }),
  };
}

/** Whether `a` and `b` stand as the same house. */
export function sameHouse(a: HouseKey, b: HouseKey): boolean {
  return a.buildingType === b.buildingType && a.tribe === b.tribe && a.record === b.record;
}

/** A string naming `house`'s identity, for a per-content memo keyed by house. */
export function houseIdentityKey(house: HouseKey): string {
  return `${house.buildingType}:${house.tribe}:${house.record ?? ''}`;
}
