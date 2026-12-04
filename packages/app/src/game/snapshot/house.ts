import { buildingFootprintFor } from '@open-northland/data';
import type { systems } from '@open-northland/sim';
import { num, type SnapshotEntity } from './base.js';

// The app reads which house a building stands as here alone: everything else takes a `HouseKey` from
// `houseOf` and hands it to these accessors or the sim's (`systems.houseNationOf`,
// `systems.houseFootprintOf`, `systems.houseIdentityKey`), never reading its fields.

type HouseKey = systems.HouseKey;

/** One key per snapshot `Building` component object: the mirror keeps an unwritten component's object,
 *  so a frame that asks again of an unchanged house builds nothing. */
const houses = new WeakMap<object, HouseKey | null>();

/** The house a snapshot building stands as; undefined for anything that is no building. */
export function houseOf(e: SnapshotEntity): HouseKey | undefined {
  const building = e.components.Building;
  if (typeof building !== 'object' || building === null) return undefined;
  const held = houses.get(building);
  if (held !== undefined) return held ?? undefined;
  const fields = building as { buildingType?: unknown; tribe?: unknown; record?: unknown };
  const buildingType = num(fields.buildingType);
  const tribe = num(fields.tribe);
  const house =
    buildingType === undefined || tribe === undefined
      ? null
      : { buildingType, tribe, ...(typeof fields.record === 'string' ? { record: fields.record } : {}) };
  houses.set(building, house);
  return house ?? undefined;
}

/** What the building art tables key a house on: the tribe whose skins draw it and, where it stands as a
 *  house record of its own, that record. */
export interface HouseArt {
  readonly tribe: number;
  readonly record: string | undefined;
}

export function houseArtOf(house: HouseKey): HouseArt {
  return { tribe: house.tribe, record: house.record };
}

/** The footprint `house` stands on, read off `type`, its building type row, for a caller holding rows
 *  rather than a whole content set (which asks `systems.houseFootprintOf`). */
export function houseFootprintIn<F>(
  type: Parameters<typeof buildingFootprintFor<F>>[0],
  house: HouseKey,
): F | undefined {
  return buildingFootprintFor(type, house.tribe, house.record);
}
