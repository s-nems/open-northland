import { type BuildingFootprint, type ContentSet, defaultLook } from '@open-northland/data';

/** A row of `content.buildingLooks`, with the nation of its set. */
export interface LookEntry {
  /** The look's row in `content.buildingLooks`. */
  readonly id: number;
  readonly typeId: number;
  /** The set the look belongs to. */
  readonly set: string;
  /** The nation of the look's set; undefined for a set every nation shares (walls, wonders). */
  readonly nation: number | undefined;
  /** Placed by maps and scripts only; a pair's default look is its first one without this. */
  readonly mapOnly: boolean;
  /** How many stages the look draws its type at; a stage raises the type's rung by its index. */
  readonly stages: number;
  readonly footprint: BuildingFootprint | undefined;
  readonly hitpoints: number | undefined;
}

export interface LookTables {
  /** Every look, by its row in `content.buildingLooks`. */
  readonly byId: readonly LookEntry[];
  /** The looks of each `(set, typeId)` pair in pack order, by set id, then type. */
  readonly pairs: ReadonlyMap<string, ReadonlyMap<number, readonly LookEntry[]>>;
  /** The set each tribe builds from now. */
  readonly currentSetOfTribe: ReadonlyMap<number, string>;
  /** The sets every nation shares, in pack order. */
  readonly sharedSets: readonly string[];
  /** The first look naming each `(record tribe, record name, typeId)`. */
  readonly byRecord: ReadonlyMap<string, LookEntry>;
}

/** A house as a pre-placement caller still names one: a type, the tribe placing it, and the house record
 *  it stands as where it has one of its own. */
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
  const byId: LookEntry[] = [];
  const pairs = new Map<string, Map<number, LookEntry[]>>();
  const byRecord = new Map<string, LookEntry>();
  for (const [id, row] of content.buildingLooks.entries()) {
    const look: LookEntry = {
      id,
      typeId: row.typeId,
      set: row.set,
      nation: nationOf.get(row.set),
      mapOnly: row.mapOnly === true,
      stages: row.stageLevels.length,
      footprint: row.footprint,
      hitpoints: row.hitpoints,
    };
    byId.push(look);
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
    byId,
    pairs,
    currentSetOfTribe,
    sharedSets: content.buildingSets.filter((set) => set.nation === undefined).map((set) => set.id),
    byRecord,
  };
}

/** The look of row `id`; undefined for an id the content has no row for. */
export function lookById(tables: LookTables, id: number): LookEntry | undefined {
  return Number.isInteger(id) ? tables.byId[id] : undefined;
}

function sharedLook(tables: LookTables, typeId: number): LookEntry | undefined {
  for (const set of tables.sharedSets) {
    const pair = tables.pairs.get(set)?.get(typeId);
    if (pair !== undefined) return defaultLook(pair);
  }
  return undefined;
}

/** The look `tribe` builds `typeId` as: the default look of the tribe's current set, else of the first
 *  shared set holding the type; undefined when neither holds it. */
export function buildLook(tables: LookTables, tribe: number, typeId: number): LookEntry | undefined {
  const own = tables.currentSetOfTribe.get(tribe);
  const ownPair = own === undefined ? undefined : tables.pairs.get(own)?.get(typeId);
  return ownPair !== undefined ? defaultLook(ownPair) : sharedLook(tables, typeId);
}

/** The look a pre-placement key names: the look of its record where it names one, else the look its
 *  tribe builds its type as. */
export function lookOfHouse(tables: LookTables, house: TribeHouse): LookEntry | undefined {
  const named =
    house.record === undefined
      ? undefined
      : tables.byRecord.get(recordKey(house.tribe, house.record, house.buildingType));
  return named ?? buildLook(tables, house.tribe, house.buildingType);
}

/** The look a building of `look` stands as once it is of `typeId`: the look itself for its own type, else
 *  the default look of its set's pair for the type, else of the first shared set holding it. */
export function lookOfType(tables: LookTables, look: LookEntry, typeId: number): LookEntry | undefined {
  if (look.typeId === typeId) return look;
  const pair = tables.pairs.get(look.set)?.get(typeId);
  return pair !== undefined ? defaultLook(pair) : sharedLook(tables, typeId);
}

/** The default look of `look`'s own `(set, typeId)` pair: what a seat raises in its place. */
export function pairDefaultLook(tables: LookTables, look: LookEntry): LookEntry | undefined {
  const pair = tables.pairs.get(look.set)?.get(look.typeId);
  return pair === undefined ? undefined : defaultLook(pair);
}
