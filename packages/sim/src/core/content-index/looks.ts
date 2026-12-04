import { type ContentSet, defaultLook } from '@open-northland/data';

/** A row of `content.buildingLooks`, with the nation of its set. */
export interface LookEntry {
  /** The look's row in `content.buildingLooks`. */
  readonly id: number;
  readonly typeId: number;
  /** The nation of the look's set; undefined for a set every nation shares (walls, wonders). */
  readonly nation: number | undefined;
  /** Placed by maps and scripts only; a pair's default look is its first one without this. */
  readonly mapOnly: boolean;
}

export interface LookTables {
  /** The looks of each `(set, typeId)` pair in pack order, by set id, then type. */
  readonly pairs: ReadonlyMap<string, ReadonlyMap<number, readonly LookEntry[]>>;
  /** The set each tribe builds from now. */
  readonly currentSetOfTribe: ReadonlyMap<number, string>;
  /** The sets every nation shares, in pack order. */
  readonly sharedSets: readonly string[];
  /** The first look naming each `(record tribe, record name, typeId)`. */
  readonly byRecord: ReadonlyMap<string, LookEntry>;
}

/** A building as the `Building` component still names it: a type, the tribe it stands as, and the house
 *  record it was placed as where that record stands on a footprint of its own. */
export interface TribeHouse {
  readonly buildingType: number;
  readonly tribe: number;
  readonly record?: string | undefined;
}

function recordKey(tribeId: number, editName: string, typeId: number): string {
  return `${tribeId}\u0000${editName}\u0000${typeId}`;
}

export function lookTables(content: ContentSet): LookTables {
  const nationOf = new Map(content.buildingSets.map((set) => [set.id, set.nation]));
  const pairs = new Map<string, Map<number, LookEntry[]>>();
  const byRecord = new Map<string, LookEntry>();
  for (const [id, row] of content.buildingLooks.entries()) {
    const look: LookEntry = {
      id,
      typeId: row.typeId,
      nation: nationOf.get(row.set),
      mapOnly: row.mapOnly === true,
    };
    let ofSet = pairs.get(row.set);
    if (ofSet === undefined) {
      ofSet = new Map();
      pairs.set(row.set, ofSet);
    }
    const pair = ofSet.get(row.typeId);
    if (pair === undefined) ofSet.set(row.typeId, [look]);
    else pair.push(look);
    const key = recordKey(row.record.tribeId, row.record.editName, row.typeId);
    if (!byRecord.has(key)) byRecord.set(key, look);
  }
  const currentSetOfTribe = new Map<number, string>();
  for (const tribe of content.tribes) {
    if (tribe.buildingSet !== undefined) currentSetOfTribe.set(tribe.typeId, tribe.buildingSet);
  }
  return {
    pairs,
    currentSetOfTribe,
    sharedSets: content.buildingSets.filter((set) => set.nation === undefined).map((set) => set.id),
    byRecord,
  };
}

/** The look `tribe` builds `typeId` as: the default look of the tribe's current set, else of the first
 *  shared set holding the type; undefined when neither holds it. */
export function buildLook(tables: LookTables, tribe: number, typeId: number): LookEntry | undefined {
  const own = tables.currentSetOfTribe.get(tribe);
  const ownPair = own === undefined ? undefined : tables.pairs.get(own)?.get(typeId);
  if (ownPair !== undefined) return defaultLook(ownPair);
  for (const set of tables.sharedSets) {
    const pair = tables.pairs.get(set)?.get(typeId);
    if (pair !== undefined) return defaultLook(pair);
  }
  return undefined;
}

/** The look `house` stands as: the look of its record where it names one, else the look its tribe builds
 *  its type as. */
export function lookOfHouse(tables: LookTables, house: TribeHouse): LookEntry | undefined {
  const named =
    house.record === undefined
      ? undefined
      : tables.byRecord.get(recordKey(house.tribe, house.record, house.buildingType));
  return named ?? buildLook(tables, house.tribe, house.buildingType);
}
