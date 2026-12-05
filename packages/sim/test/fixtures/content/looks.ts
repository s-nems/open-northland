import { BUILDING_KIND } from '@open-northland/data';

/** The bob fields of a synthetic record: no atlas draws it. */
const SYNTHETIC_BODY = { bmd: 'synthetic', paletteName: 'synthetic', bobId: 0 } as const;
/** The set every nation shares, as the pack's walls and wonders sets. */
const SHARED_SET = 'shared';
/** The record tribe of a shared look in a literal without a nation tribe. */
const NO_NATION_RECORD_TRIBE = 0;
const LOOK_ID = /^[a-z][a-z0-9_]*$/;

/** A look a building literal states for one nation: without a `variant` it replaces that nation's
 *  default look's values, with one it is a further look of the pair, after the default. */
export interface SourceLook {
  readonly nation: number;
  readonly variant?: string | undefined;
  readonly footprint?: unknown;
  readonly hitpoints?: number | undefined;
  readonly mapOnly?: true | undefined;
}

interface SourceBuilding {
  readonly typeId: number;
  readonly id: string;
  readonly kind?: string | undefined;
  readonly upgradeTarget?: number | undefined;
  /** Every look's footprint and hit points, where a {@link SourceLook} states none of its own. */
  readonly footprint?: unknown;
  readonly hitpoints?: number | undefined;
  readonly looks?: readonly SourceLook[] | undefined;
  /** The nations whose sets hold the type; every nation's when absent. */
  readonly nations?: readonly number[] | undefined;
  /** The type stands only in the set every nation shares, as the pack's walls do; a wonder always does. */
  readonly shared?: true | undefined;
}

interface SourceTribe {
  readonly typeId: number;
  readonly id: string;
  readonly kind?: string | undefined;
  readonly buildingSet?: string | undefined;
}

interface SourceBob {
  readonly tribeId: number;
  readonly typeId: number;
  readonly level: number;
  readonly bmd: string;
  readonly editName?: string | undefined;
}

/** The lanes a content literal derives its looks from: an earlier call's sets and looks state the values
 *  of a building that states none of its own. */
export interface LookSource {
  readonly buildings?: readonly SourceBuilding[];
  readonly tribes?: readonly SourceTribe[];
  readonly animals?: readonly { readonly tribeType: number }[];
  readonly buildingBobs?: readonly SourceBob[];
  readonly buildingSets?: readonly { readonly id: string; readonly nation?: number | undefined }[];
  readonly buildingLooks?: readonly EarlierLook[];
}

interface EarlierLook {
  readonly set: string;
  readonly typeId: number;
  readonly variant?: string | undefined;
  readonly mapOnly?: true | undefined;
  readonly footprint?: unknown;
  readonly hitpoints?: number | undefined;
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
/** The fields a building literal states its looks by, which the building row itself does not keep. */
type LookFields = 'footprint' | 'hitpoints' | 'looks' | 'nations' | 'shared';

type Derived<T extends LookSource> = Omit<T, LookLane | 'buildings'> &
  Record<LookLane, unknown[]> & {
    buildings: Omit<NonNullable<T['buildings']>[number], LookFields>[];
  };

/**
 * `raw` with its building sets and looks rebuilt the way the pack groups them: a set per nation tribe (no
 * animal record, no monster rules) holding each type the building states no `nations` for or names that
 * nation in, and one {@link SHARED_SET} holding the wonders and the types marked `shared`, drawn by one
 * record tribe for every nation (the lowest nation, as the pack draws every nation's wall with the viking
 * record). A literal without a nation tribe stands every type in the shared set. Each look stands on its
 * building's `footprint` and `hitpoints` unless a stated {@link SourceLook} gives its own, staged from the
 * type's chain rung to the highest level an authored bob row draws. Rows an earlier call derived are
 * replaced, and state the looks of a building that states none of its own ({@link earlierSource}).
 */
export function withLooks<T extends LookSource>(raw: T): Derived<T> {
  const sources = (raw.buildings ?? []).map(earlierSource(raw));
  const buildings: Derived<T>['buildings'] = (raw.buildings ?? []).map(bareRow);
  const authoredBobs = (raw.buildingBobs ?? []).filter((row) => row.bmd !== SYNTHETIC_BODY.bmd);
  const tribes = (raw.tribes ?? []).map(({ buildingSet: _derived, ...tribe }) => tribe);
  if (sources.length === 0) {
    return { ...raw, buildings, buildingSets: [], buildingLooks: [], buildingBobs: authoredBobs, tribes };
  }
  const animalTribes = new Set((raw.animals ?? []).map((animal) => animal.tribeType));
  const setOfTribe = new Map<number, string>();
  for (const tribe of tribes) {
    if (animalTribes.has(tribe.typeId) || tribe.kind === 'monster') continue;
    const taken = new Set([SHARED_SET, ...setOfTribe.values()]);
    setOfTribe.set(
      tribe.typeId,
      LOOK_ID.test(tribe.id) && !taken.has(tribe.id) ? tribe.id : `tribe_${tribe.typeId}`,
    );
  }
  const nations = [...setOfTribe.keys()];
  const sharedRecordTribe = nations.length === 0 ? NO_NATION_RECORD_TRIBE : Math.min(...nations);
  const isShared = (building: SourceBuilding): boolean =>
    nations.length === 0 || building.shared === true || building.kind === BUILDING_KIND.wonder;
  const stageLevelsOf = stageLevels(sources, authoredBobs);
  const looks: LookRow[] = [];
  const pairLooks = (
    set: string,
    recordTribe: number,
    nation: number | undefined,
    building: SourceBuilding,
  ) => {
    const stated = (building.looks ?? []).filter((look) => look.nation === nation);
    const own = stated.find((look) => look.variant === undefined);
    const look = (
      variant: string | undefined,
      values: Pick<SourceLook, 'footprint' | 'hitpoints'> | undefined,
    ) => {
      const footprint = values?.footprint ?? building.footprint;
      const hitpoints = values?.hitpoints ?? building.hitpoints;
      return {
        set,
        typeId: building.typeId,
        ...(variant === undefined ? {} : { variant }),
        record: {
          tribeId: recordTribe,
          editName: `${set} ${building.id}${variant === undefined ? '' : ` ${variant}`}`,
        },
        stageLevels: stageLevelsOf(building.typeId),
        ...(footprint === undefined ? {} : { footprint }),
        ...(hitpoints === undefined ? {} : { hitpoints }),
      };
    };
    looks.push(look(undefined, own));
    for (const named of stated) {
      if (named.variant === undefined) continue;
      looks.push({
        ...look(named.variant, named),
        ...(named.mapOnly === true ? { mapOnly: true as const } : {}),
      });
    }
  };
  for (const [nation, set] of setOfTribe) {
    for (const building of sources) {
      if (isShared(building) || (building.nations !== undefined && !building.nations.includes(nation)))
        continue;
      pairLooks(set, nation, nation, building);
    }
  }
  const shared = sources.filter(isShared);
  for (const building of shared) pairLooks(SHARED_SET, sharedRecordTribe, undefined, building);
  return {
    ...raw,
    buildings,
    buildingSets: [
      ...[...setOfTribe].map(([nation, id]) => ({ id, nation })),
      ...(shared.length === 0 ? [] : [{ id: SHARED_SET }]),
    ],
    buildingLooks: looks,
    buildingBobs: [...authoredBobs, ...syntheticBobs(looks, authoredBobs)],
    tribes: tribes.map((tribe) => {
      const set = setOfTribe.get(tribe.typeId);
      return set === undefined ? tribe : { ...tribe, buildingSet: set };
    }),
  };
}

/** `building` without the fields it states its looks by. */
function bareRow<B extends SourceBuilding>(building: B): Omit<B, LookFields> {
  const { footprint: _f, hitpoints: _h, looks: _l, nations: _n, shared: _s, ...row } = building;
  return row;
}

/** The source of a building as an earlier call derived its looks, for each look field the building does
 *  not state itself: a parsed content set keeps its looks, not the fields they came from. */
function earlierSource(raw: LookSource): (building: SourceBuilding) => SourceBuilding {
  const nationOf = new Map((raw.buildingSets ?? []).map((set) => [set.id, set.nation]));
  const nationSets = (raw.buildingSets ?? []).filter((set) => set.nation !== undefined).length;
  const byType = new Map<number, EarlierLook[]>();
  for (const look of raw.buildingLooks ?? [])
    byType.set(look.typeId, [...(byType.get(look.typeId) ?? []), look]);
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
  return (building) => {
    const earlier = byType.get(building.typeId);
    if (earlier === undefined) return building;
    const defaults = earlier.filter((look) => look.variant === undefined);
    const base = defaults.find((look) => nationOf.get(look.set) !== undefined) ?? defaults[0];
    const footprint = building.footprint ?? base?.footprint;
    const hitpoints = building.hitpoints ?? base?.hitpoints;
    const stated: SourceLook[] = [];
    const nations: number[] = [];
    for (const look of earlier) {
      const nation = nationOf.get(look.set);
      if (nation === undefined) continue;
      if (look.variant === undefined) nations.push(nation);
      if (
        look.variant === undefined &&
        same(look.footprint, base?.footprint) &&
        look.hitpoints === base?.hitpoints
      )
        continue;
      stated.push({
        nation,
        ...(look.variant === undefined ? {} : { variant: look.variant }),
        ...(look.footprint === undefined ? {} : { footprint: look.footprint }),
        ...(look.hitpoints === undefined ? {} : { hitpoints: look.hitpoints }),
        ...(look.mapOnly === true ? { mapOnly: true as const } : {}),
      });
    }
    return {
      ...building,
      ...(footprint === undefined ? {} : { footprint }),
      ...(hitpoints === undefined ? {} : { hitpoints }),
      ...(building.looks !== undefined || stated.length === 0 ? {} : { looks: stated }),
      ...(building.nations !== undefined || nations.length === nationSets ? {} : { nations }),
      ...(building.shared !== undefined || nations.length > 0 || nationSets === 0
        ? {}
        : { shared: true as const }),
    };
  };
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
