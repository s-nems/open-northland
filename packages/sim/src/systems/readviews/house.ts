import type { ContentSet } from '@open-northland/data';
import { type LookEntry, lookById, lookOfHouse, startableLooks } from '../../core/content-index/looks.js';
import { contentIndex } from '../../core/content-index.js';

/** A house as the identity accessors read it: a {@link Building} component, or a look a placement names.
 *  Every rule that depends on which house a building stands as reads it through this file or
 *  `footprint/geometry.ts`, never through the fields. */
export interface HouseKey {
  /** The house's row in `content.buildingLooks`. */
  readonly look: number;
}

/** The identity fields of a `Building` component: its type and the look it stands as. */
export interface StandingHouseFields extends HouseKey {
  readonly buildingType: number;
}

/** The look of no row, which a placement drops. */
export const NO_LOOK = -1;

/** The look of `house`; undefined for one the content has no row for. */
export function houseLookOf(content: ContentSet, house: HouseKey): LookEntry | undefined {
  return lookById(contentIndex(content).looks, house.look);
}

/** The look a pre-placement key names, or {@link NO_LOOK}: `buildingType` as `tribe` builds it, or as
 *  the map `record` names it. */
function placingLook(content: ContentSet, buildingType: number, tribe: number, record?: string): number {
  const house = { buildingType, tribe, ...(record === undefined ? {} : { record }) };
  return lookOfHouse(contentIndex(content).looks, house)?.id ?? NO_LOOK;
}

/** The look a `placeBuilding` command names its house by: `buildingType` as `tribe` builds it, or as
 *  the map `record` names it. */
export function placingHouse(
  content: ContentSet,
  buildingType: number,
  tribe: number,
  record?: string,
): HouseKey {
  return { look: placingLook(content, buildingType, tribe, record) };
}

/** The identity fields of a `Building` component an authored setup stands directly, named as
 *  {@link placingHouse} names them. */
export function standingHouse(
  content: ContentSet,
  buildingType: number,
  tribe: number,
  record?: string,
): StandingHouseFields {
  return { buildingType, look: placingLook(content, buildingType, tribe, record) };
}

/** The nation whose rules the house body follows: its bow and watch band, its in-house programs, its
 *  build and upgrade permission, the recipe gate while no worker is bound. Undefined for a house of a set
 *  every nation shares (a wall, a wonder). */
export function houseNationOf(content: ContentSet, house: HouseKey): number | undefined {
  return houseLookOf(content, house)?.nation;
}

/** The last stage `house`'s look draws its type at; 0 for a look of one stage or none. */
export function houseTopStage(content: ContentSet, house: HouseKey): number {
  return Math.max(0, (houseLookOf(content, house)?.stages ?? 0) - 1);
}

/** The house's max hit points, or undefined for a look that carries none. */
export function houseHitpointsOf(content: ContentSet, house: HouseKey): number | undefined {
  return houseLookOf(content, house)?.hitpoints;
}

/** A detached copy of `house`'s identity, for a holder that must notice when the building changes it. */
export function houseKeyOf(house: HouseKey): HouseKey {
  return { look: house.look };
}

/** Whether `a` and `b` stand as the same house. */
export function sameHouse(a: HouseKey, b: HouseKey): boolean {
  return a.look === b.look;
}

/** A string naming `house`'s identity, for a per-content memo keyed by house. */
export function houseIdentityKey(house: HouseKey): string {
  return String(house.look);
}

/** The looks a seat building with `nation` may start `typeId` as, the build menu's offer for the
 *  nation, its default look first; empty where the nation builds no such type. */
export function startableHouses(content: ContentSet, nation: number, typeId: number): readonly LookEntry[] {
  return startableLooks(contentIndex(content).looks, nation, typeId);
}
