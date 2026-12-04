import { type BuildingFootprint, type ContentSet, defaultLook } from '@open-northland/data';
import type { systems } from '@open-northland/sim';
import { num, type SnapshotEntity } from './base.js';

// The app reads which house a building stands as here alone: everything else takes a `HouseKey` from
// `houseOf` and hands it to these accessors or the sim's (`systems.houseNationOf`,
// `systems.houseFootprintOf`, `systems.houseIdentityKey`), never reading its fields.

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

/** What the building art tables key a house on: the tribe whose skins draw it and, where its look is
 *  not its pair's default, the house record it stands as. */
export interface HouseArt {
  readonly tribe: number;
  readonly record: string | undefined;
}

const artTables = new WeakMap<HouseLooks, readonly HouseArt[]>();

/** The art key of every look of `looks`, by row, built once per look list. */
export function lookArts(looks: HouseLooks): readonly HouseArt[] {
  const held = artTables.get(looks);
  if (held !== undefined) return held;
  const pairs = new Map<string, (typeof looks)[number][]>();
  for (const look of looks) {
    const key = `${look.set}\u0000${look.typeId}`;
    const pair = pairs.get(key);
    if (pair === undefined) pairs.set(key, [look]);
    else pair.push(look);
  }
  const arts = looks.map((look) => {
    const isDefault = defaultLook(pairs.get(`${look.set}\u0000${look.typeId}`) ?? []) === look;
    return { tribe: look.record.tribeId, record: isDefault ? undefined : look.record.editName };
  });
  artTables.set(looks, arts);
  return arts;
}

/** The art key of `house`; undefined for a look `looks` has no row for. */
export function houseArtOf(looks: HouseLooks, house: HouseKey): HouseArt | undefined {
  return lookArts(looks)[house.look];
}

/** The footprint `house` stands on, read off `looks`, for a caller holding rows rather than a whole
 *  content set (which asks `systems.houseFootprintOf`). */
export function houseFootprintIn(looks: HouseLooks, house: HouseKey): BuildingFootprint | undefined {
  return looks[house.look]?.footprint;
}
