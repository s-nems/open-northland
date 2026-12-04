import type { BuildingFootprint, ContentSet } from '@open-northland/data';
import type { systems } from '@open-northland/sim';
import { num, type SnapshotEntity } from './base.js';

// The app reads which house a building stands as here alone: everything else takes a `HouseKey` from
// `houseOf` and hands it to these accessors or the sim's (`systems.houseNationOf`,
// `systems.houseFootprintOf`); its look number is the house's identity, a memo key.

type HouseKey = systems.HouseKey;

/** The look rows the app's house accessors read, as a structural pick so the sandbox catalog and a parsed
 *  content set both qualify. */
export type HouseLooks = readonly Pick<
  ContentSet['buildingLooks'][number],
  'set' | 'typeId' | 'mapOnly' | 'record' | 'footprint'
>[];

/** One key per snapshot `Building` component object: the mirror keeps an unwritten component's object,
 *  so a frame that asks again of an unchanged house builds nothing. */
const houses = new WeakMap<object, HouseKey | null>();

/** The house a snapshot building stands as; undefined for anything that is no building. */
export function houseOf(e: SnapshotEntity): HouseKey | undefined {
  const building = e.components.Building;
  if (typeof building !== 'object' || building === null) return undefined;
  const held = houses.get(building);
  if (held !== undefined) return held ?? undefined;
  const look = num((building as { look?: unknown }).look);
  const house = look === undefined ? null : { look };
  houses.set(building, house);
  return house ?? undefined;
}

/** The footprint `house` stands on, read off `looks`, for a caller holding rows rather than a whole
 *  content set (which asks `systems.houseFootprintOf`). */
export function houseFootprintIn(looks: HouseLooks, house: HouseKey): BuildingFootprint | undefined {
  return looks[house.look]?.footprint;
}
