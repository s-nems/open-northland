/** The decoded body choices of one authored house, in palette order. */
export interface AuthoredBuildingGraphics {
  readonly editName: string;
  readonly level: number;
  readonly bmd: string;
  readonly paletteName: string;
  readonly bobId: number;
  readonly flagPoint?: { readonly x: number; readonly y: number };
}

/** A building as a map names it: a type, a set, a variant where the pair has several looks, a stage. */
export interface BuildingIdentity {
  readonly houseType: string;
  readonly set: string;
  readonly variant?: string | undefined;
  readonly stage?: number | undefined;
}

/** Why an identity names no look. */
export type BuildingMiss =
  | 'unknownHouseType'
  | 'unknownSet'
  | 'typeNotInSet'
  | 'variantRequired'
  | 'unknownVariant'
  | 'stageOutOfRange'
  | 'stageOnUnstagedLook';

export type BuildingLookMiss =
  | { readonly miss: Exclude<BuildingMiss, 'stageOutOfRange'> }
  /** A stage past the look's last, with the number of stages the look has. */
  | { readonly miss: 'stageOutOfRange'; readonly stages: number };

/** One look of a set, with its type's slug. */
export interface BuildingLookEntry {
  /** The look's row in `buildingLooks`. */
  readonly index: number;
  readonly set: string;
  readonly houseType: string;
  readonly typeId: number;
  readonly variant?: string;
  readonly record: { readonly tribeId: number; readonly editName: string };
  /** Ascending record levels; stage `n` draws level `stageLevels[n]`. */
  readonly stageLevels: readonly number[];
  readonly mapOnly: boolean;
}

export interface BuildingSetEntry {
  readonly id: string;
  /** The tribe type id whose buildings the set holds; absent for a set every nation shares. */
  readonly nation?: number;
}

/** What an identity stands as: the house record, the record level of its stage and the decoded bodies. */
export interface ResolvedBuilding {
  /** The look's row in `buildingLooks`. */
  readonly look: number;
  readonly typeId: number;
  readonly tribeId: number;
  readonly editName: string;
  readonly level: number;
  readonly stages: number;
  readonly nation?: number;
  readonly mapOnly: boolean;
  readonly graphics?: readonly AuthoredBuildingGraphics[];
}

/** The IR rows the resolver reads, as structural picks so the raw fetched JSON, a parsed content set
 *  and a conversion view all qualify. */
export interface BuildingLookRows {
  readonly buildingBobs?: readonly {
    readonly editName?: string | undefined;
    readonly level?: number | undefined;
    readonly typeId?: number | undefined;
    readonly tribeId?: number | undefined;
    readonly bmd?: string | undefined;
    readonly paletteName?: string | undefined;
    readonly bobId?: number | undefined;
  }[];
  readonly buildingFlagPoints?: readonly {
    readonly editName?: string | undefined;
    readonly tribeId: number;
    readonly typeId: number;
    readonly level: number;
    readonly x: number;
    readonly y: number;
  }[];
  readonly buildings?: readonly { readonly typeId?: number | undefined; readonly id?: string | undefined }[];
  readonly buildingSets?: readonly { readonly id: string; readonly nation?: number | undefined }[];
  readonly buildingLooks?: readonly {
    readonly set: string;
    readonly typeId: number;
    readonly variant?: string | undefined;
    readonly record: { readonly tribeId: number; readonly editName: string };
    readonly stageLevels: readonly number[];
    readonly mapOnly?: true | undefined;
  }[];
  readonly tribes?: readonly {
    readonly typeId?: number | undefined;
    readonly buildingSet?: string | undefined;
  }[];
}

export interface BuildingLookResolver {
  /** The sets, in pack order. */
  readonly sets: readonly BuildingSetEntry[];
  /** The look `identity` names exactly; nothing defaults but an absent stage, which is the first. */
  resolve(identity: BuildingIdentity): ResolvedBuilding | BuildingLookMiss;
  /** The identity of a house record at one level, in canonical form (no `variant` on an unnamed look,
   *  no `stage` 0); undefined for a record no look names at that level. */
  ofRecord(tribeId: number, editName: string, level: number): BuildingIdentity | undefined;
  /** The looks of `set`, in palette order; empty for an unknown set. */
  looksOf(set: string): readonly BuildingLookEntry[];
  /** The look a nation building with `set` builds as `typeId`: the pair's {@link defaultLook}. */
  buildDefault(set: string, typeId: number): BuildingLookEntry | undefined;
  setOfTribe(tribeId: number): string | undefined;
}

const FIRST_STAGE = 0;

/** A pair's default look, in pack order: the one a nation builds and a map-only look's hit points come
 *  from. The pipeline guarantees that a pair's unnamed look is this one. */
export function defaultLook<L extends { readonly mapOnly?: boolean | undefined }>(
  pair: readonly L[],
): L | undefined {
  return pair.find((look) => look.mapOnly !== true);
}

/** The look of `pair` a house of `variant` takes there: the one of the same variant id, map-only or not,
 *  else the pair's {@link defaultLook}. An unnamed house takes the default look. */
export function variantLook<
  L extends { readonly variant?: string | undefined; readonly mapOnly?: boolean | undefined },
>(pair: readonly L[], variant: string | undefined): L | undefined {
  const same = variant === undefined ? undefined : pair.find((look) => look.variant === variant);
  return same ?? defaultLook(pair);
}

function key(...parts: readonly (string | number)[]): string {
  return parts.join('\u0000');
}

/** The exact resolver over the building set lanes: every lookup matches ids and names as written. */
export function buildingLooks(rows: BuildingLookRows): BuildingLookResolver {
  const typeIdOf = new Map<string, number>();
  const slugOf = new Map<number, string>();
  for (const { typeId, id } of rows.buildings ?? []) {
    if (typeId === undefined || id === undefined) continue;
    if (!typeIdOf.has(id)) typeIdOf.set(id, typeId);
    if (!slugOf.has(typeId)) slugOf.set(typeId, id);
  }
  const sets: BuildingSetEntry[] = (rows.buildingSets ?? []).map(({ id, nation }) => ({
    id,
    ...(nation === undefined ? {} : { nation }),
  }));
  const setById = new Map(sets.map((set) => [set.id, set]));

  const looksOfSet = new Map<string, BuildingLookEntry[]>();
  const looksOfPair = new Map<string, BuildingLookEntry[]>();
  const lookOfRecordLevel = new Map<string, { readonly look: BuildingLookEntry; readonly stage: number }>();
  for (const [index, row] of (rows.buildingLooks ?? []).entries()) {
    const houseType = slugOf.get(row.typeId);
    if (houseType === undefined) continue;
    const look: BuildingLookEntry = {
      index,
      set: row.set,
      houseType,
      typeId: row.typeId,
      ...(row.variant === undefined ? {} : { variant: row.variant }),
      record: { tribeId: row.record.tribeId, editName: row.record.editName },
      stageLevels: [...row.stageLevels],
      mapOnly: row.mapOnly === true,
    };
    looksOfSet.set(row.set, [...(looksOfSet.get(row.set) ?? []), look]);
    const pair = key(row.set, row.typeId);
    looksOfPair.set(pair, [...(looksOfPair.get(pair) ?? []), look]);
    for (const [stage, level] of look.stageLevels.entries()) {
      const recordLevel = key(look.record.tribeId, look.record.editName, level);
      if (!lookOfRecordLevel.has(recordLevel)) lookOfRecordLevel.set(recordLevel, { look, stage });
    }
  }

  const flagPoints = new Map(
    (rows.buildingFlagPoints ?? []).map((p) => [
      key(p.tribeId, p.editName ?? '', p.level),
      { x: p.x, y: p.y },
    ]),
  );
  const graphicsOf = new Map<string, AuthoredBuildingGraphics[]>();
  for (const b of rows.buildingBobs ?? []) {
    const { editName, typeId, tribeId, level, bmd, paletteName, bobId } = b;
    if (editName === undefined || typeId === undefined || tribeId === undefined || level === undefined)
      continue;
    if (bmd === undefined || paletteName === undefined || bobId === undefined) continue;
    const flagPoint = flagPoints.get(key(tribeId, editName, level));
    const bodies = key(tribeId, editName, level, typeId);
    graphicsOf.set(bodies, [
      ...(graphicsOf.get(bodies) ?? []),
      { editName, level, bmd, paletteName, bobId, ...(flagPoint === undefined ? {} : { flagPoint }) },
    ]);
  }

  const setOfTribe = new Map<number, string>();
  for (const { typeId, buildingSet } of rows.tribes ?? []) {
    if (typeId !== undefined && buildingSet !== undefined) setOfTribe.set(typeId, buildingSet);
  }

  return {
    sets,
    resolve(identity) {
      const typeId = typeIdOf.get(identity.houseType);
      if (typeId === undefined) return { miss: 'unknownHouseType' };
      const set = setById.get(identity.set);
      if (set === undefined) return { miss: 'unknownSet' };
      const pair = looksOfPair.get(key(set.id, typeId));
      if (pair === undefined) return { miss: 'typeNotInSet' };
      const look = pair.find((candidate) => candidate.variant === identity.variant);
      if (look === undefined)
        return { miss: identity.variant === undefined ? 'variantRequired' : 'unknownVariant' };
      const level = look.stageLevels[identity.stage ?? FIRST_STAGE];
      if (level === undefined)
        return look.stageLevels.length === 1
          ? { miss: 'stageOnUnstagedLook' }
          : { miss: 'stageOutOfRange', stages: look.stageLevels.length };
      const { tribeId, editName } = look.record;
      const graphics = graphicsOf.get(key(tribeId, editName, level, typeId));
      return {
        look: look.index,
        typeId,
        tribeId,
        editName,
        level,
        stages: look.stageLevels.length,
        ...(set.nation === undefined ? {} : { nation: set.nation }),
        mapOnly: look.mapOnly,
        ...(graphics === undefined ? {} : { graphics }),
      };
    },
    ofRecord(tribeId, editName, level) {
      const hit = lookOfRecordLevel.get(key(tribeId, editName, level));
      if (hit === undefined) return undefined;
      const { look, stage } = hit;
      return {
        houseType: look.houseType,
        set: look.set,
        ...(look.variant === undefined ? {} : { variant: look.variant }),
        ...(stage === FIRST_STAGE ? {} : { stage }),
      };
    },
    looksOf: (set) => looksOfSet.get(set) ?? [],
    buildDefault: (set, typeId) => defaultLook(looksOfPair.get(key(set, typeId)) ?? []),
    setOfTribe: (tribeId) => setOfTribe.get(tribeId),
  };
}
