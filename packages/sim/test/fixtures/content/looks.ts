/** The bob fields of a synthetic record: no atlas draws it. */
const SYNTHETIC_BODY = { bmd: 'synthetic', paletteName: 'synthetic', bobId: 0 } as const;
/** The set every nation shares; it holds every type at the values a tribe without a set stands it on. */
const SHARED_SET = 'shared';
/** The record tribe of a shared look: a shared set belongs to no nation. */
const SHARED_RECORD_TRIBE = 0;
const LOOK_ID = /^[a-z][a-z0-9_]*$/;

interface SourceBuilding {
  readonly typeId: number;
  readonly id: string;
  readonly footprint?: unknown;
  readonly hitpoints?: number | undefined;
  readonly upgradeTarget?: number | undefined;
  readonly tribeVariants?: readonly {
    readonly tribe: number;
    readonly footprint?: unknown;
    readonly hitpoints?: number | undefined;
  }[];
  readonly recordFootprints?: readonly {
    readonly tribe: number;
    readonly editName: string;
    readonly footprint: unknown;
    readonly mapOnly?: boolean | undefined;
  }[];
}

interface SourceTribe {
  readonly typeId: number;
  readonly id: string;
  readonly monster?: unknown;
  readonly buildingSet?: string | undefined;
}

interface SourceBob {
  readonly tribeId: number;
  readonly typeId: number;
  readonly level: number;
  readonly bmd: string;
  readonly editName?: string | undefined;
}

/** The lanes a content literal derives its looks from. */
export interface LookSource {
  readonly buildings?: readonly SourceBuilding[];
  readonly tribes?: readonly SourceTribe[];
  readonly animals?: readonly { readonly tribeType: number }[];
  readonly buildingBobs?: readonly SourceBob[];
}

interface LookRow {
  readonly set: string;
  readonly typeId: number;
  readonly variant?: string;
  readonly record: { readonly tribeId: number; readonly editName: string };
  readonly stageLevels: readonly number[];
  readonly mapOnly?: true;
  readonly footprint?: unknown;
  readonly hitpoints?: number;
}

type LookLane = 'buildingSets' | 'buildingLooks' | 'buildingBobs' | 'tribes';

/**
 * `raw` with its building sets and looks rebuilt: a set per nation tribe (no animal record, no monster
 * rules) and a {@link SHARED_SET}, each holding every type at the values `buildingFootprintFor` and
 * `buildingHitpointsFor` give that tribe (a record footprint adds a named look), staged from the type's
 * chain rung to the highest level an authored bob row draws. Rows an earlier call derived are replaced.
 */
export function withLooks<T extends LookSource>(raw: T): Omit<T, LookLane> & Record<LookLane, unknown[]> {
  const buildings = raw.buildings ?? [];
  const authoredBobs = (raw.buildingBobs ?? []).filter((row) => row.bmd !== SYNTHETIC_BODY.bmd);
  const tribes = (raw.tribes ?? []).map(({ buildingSet: _derived, ...tribe }) => tribe);
  if (buildings.length === 0) {
    return { ...raw, buildingSets: [], buildingLooks: [], buildingBobs: authoredBobs, tribes };
  }
  const animalTribes = new Set((raw.animals ?? []).map((animal) => animal.tribeType));
  const setOfTribe = new Map<number, string>();
  for (const tribe of tribes) {
    if (animalTribes.has(tribe.typeId) || tribe.monster !== undefined) continue;
    const taken = new Set([SHARED_SET, ...setOfTribe.values()]);
    setOfTribe.set(
      tribe.typeId,
      LOOK_ID.test(tribe.id) && !taken.has(tribe.id) ? tribe.id : `tribe_${tribe.typeId}`,
    );
  }
  const stageLevelsOf = stageLevels(buildings, authoredBobs);
  const looks: LookRow[] = [];
  for (const [nation, set] of setOfTribe) {
    for (const building of buildings) {
      const stages = stageLevelsOf(building.typeId);
      const variant = building.tribeVariants?.find((each) => each.tribe === nation);
      const footprint = variant?.footprint ?? building.footprint;
      const hitpoints = variant?.hitpoints ?? building.hitpoints;
      const values = {
        ...(footprint === undefined ? {} : { footprint }),
        ...(hitpoints === undefined ? {} : { hitpoints }),
      };
      looks.push({
        set,
        typeId: building.typeId,
        record: { tribeId: nation, editName: `${set} ${building.id}` },
        stageLevels: stages,
        ...values,
      });
      for (const record of building.recordFootprints ?? []) {
        if (record.tribe !== nation) continue;
        looks.push({
          set,
          typeId: building.typeId,
          variant: variantId(record.editName),
          record: { tribeId: nation, editName: record.editName },
          stageLevels: stages,
          ...(record.mapOnly === true ? { mapOnly: true as const } : {}),
          ...values,
          footprint: record.footprint,
        });
      }
    }
  }
  for (const building of buildings) {
    looks.push({
      set: SHARED_SET,
      typeId: building.typeId,
      record: { tribeId: SHARED_RECORD_TRIBE, editName: `${SHARED_SET} ${building.id}` },
      stageLevels: stageLevelsOf(building.typeId),
      ...(building.footprint === undefined ? {} : { footprint: building.footprint }),
      ...(building.hitpoints === undefined ? {} : { hitpoints: building.hitpoints }),
    });
  }
  return {
    ...raw,
    buildingSets: [...[...setOfTribe].map(([nation, id]) => ({ id, nation })), { id: SHARED_SET }],
    buildingLooks: looks,
    buildingBobs: [...authoredBobs, ...syntheticBobs(looks, authoredBobs)],
    tribes: tribes.map((tribe) => {
      const set = setOfTribe.get(tribe.typeId);
      return set === undefined ? tribe : { ...tribe, buildingSet: set };
    }),
  };
}

/** A record name as a variant id: lower case, runs of other characters as one underscore. */
function variantId(editName: string): string {
  const slug = editName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return LOOK_ID.test(slug) ? slug : `record_${slug}`;
}

/** A type's levels, from its rung on the upgrade chain to the highest level an authored record draws it
 *  at: the levels a placement may stand it on. */
function stageLevels(
  buildings: readonly SourceBuilding[],
  bobs: readonly SourceBob[],
): (typeId: number) => readonly number[] {
  const below = new Map<number, number>();
  for (const building of buildings) {
    const above = building.upgradeTarget;
    if (above !== undefined && !below.has(above)) below.set(above, building.typeId);
  }
  const drawnTop = new Map<number, number>();
  for (const row of bobs)
    drawnTop.set(row.typeId, Math.max(drawnTop.get(row.typeId) ?? row.level, row.level));
  return (typeId) => {
    let rung = 0;
    for (let at = below.get(typeId); at !== undefined && rung < buildings.length; at = below.get(at)) rung++;
    const top = Math.max(rung, drawnTop.get(typeId) ?? rung);
    return Array.from({ length: top - rung + 1 }, (_, stage) => rung + stage);
  };
}

/** One bob row per record level the looks name and no authored row draws. */
function syntheticBobs(looks: readonly LookRow[], authored: readonly SourceBob[]): unknown[] {
  const key = (tribeId: number, editName: string, level: number, typeId: number): string =>
    [tribeId, editName, level, typeId].join('\u0000');
  const drawn = new Set(authored.map((row) => key(row.tribeId, row.editName ?? '', row.level, row.typeId)));
  const rows: unknown[] = [];
  for (const { typeId, record, stageLevels: levels } of looks) {
    for (const level of levels) {
      const at = key(record.tribeId, record.editName, level, typeId);
      if (drawn.has(at)) continue;
      drawn.add(at);
      rows.push({ tribeId: record.tribeId, typeId, level, editName: record.editName, ...SYNTHETIC_BODY });
    }
  }
  return rows;
}
