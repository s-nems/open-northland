import {
  type BuildingBob,
  type BuildingLook,
  BuildingLookId,
  type BuildingSet,
  type BuildingType,
  defaultLook,
  type TribeRecord,
} from '@open-northland/data';
import { z } from 'zod';
import { BUILDING_SETS_FILE } from '../../data-layout.js';
import { errorMessage } from '../../errors.js';
import { readSourceFile, resolveSourceFile, type SourceRoots } from '../../roots.js';
import {
  checkLookValues,
  checkVariantLinesFit,
  type LookValueSources,
  withLookValues,
} from './building-look-values.js';

const BUILDING_SETS_VERSION = 1;
const KEY_SEPARATOR = '\u0000';

/** The rows the file's names resolve against and its looks take their values from. */
export interface BuildingSetSources extends LookValueSources {
  readonly buildings: readonly Pick<
    BuildingType,
    | 'typeId'
    | 'id'
    | 'upgradeTarget'
    | 'workers'
    | 'recipes'
    | 'stock'
    | 'shelterCapacity'
    | 'canEnableDefenceMode'
    | 'vehicleType'
    | 'collectAtomic'
  >[];
  readonly tribes: readonly TribeRecord[];
  readonly buildingBobs: readonly Pick<BuildingBob, 'tribeId' | 'typeId' | 'level' | 'editName'>[];
}

export interface BuildingSetLanes {
  readonly buildingSets: BuildingSet[];
  readonly buildingLooks: BuildingLook[];
  /** The tribes, each one the file lists with its `buildingSet`. */
  readonly tribes: TribeRecord[];
}

/** Reads the pack's required building sets file into the IR lanes; any broken rule stops the build. */
export async function loadBuildingSets(
  roots: SourceRoots,
  sources: BuildingSetSources,
): Promise<BuildingSetLanes> {
  const path = await resolveSourceFile(roots, BUILDING_SETS_FILE);
  if (path === undefined) throw new Error(`${BUILDING_SETS_FILE}: missing from the data pack`);
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(await readSourceFile(roots, path)));
  } catch (err) {
    throw new Error(`${BUILDING_SETS_FILE}: invalid JSON: ${errorMessage(err)}`);
  }
  return parseBuildingSets(json, sources);
}

const name = z.string().min(1);

/** The file's layout (`docs/DATA-PACK.md`, "Building sets"); checks against the IR follow. */
const BuildingSetsDocument = z.strictObject({
  version: z.literal(BUILDING_SETS_VERSION),
  sets: z.array(
    z.strictObject({
      id: BuildingLookId,
      nation: name.optional(),
      looks: z.array(
        z.strictObject({
          houseType: name,
          variant: BuildingLookId.optional(),
          record: z.strictObject({ tribe: name, house: name }),
          mapOnly: z.literal(true).optional(),
        }),
      ),
    }),
  ),
  tribes: z.array(z.strictObject({ tribe: name, set: BuildingLookId })),
});

function key(...parts: readonly (string | number)[]): string {
  return parts.join(KEY_SEPARATOR);
}

/** The ascending levels at which each house record draws each type, by record key. */
function recordLevels(rows: BuildingSetSources['buildingBobs']): Map<string, Map<number, number[]>> {
  const out = new Map<string, Map<number, number[]>>();
  for (const row of rows) {
    if (row.editName === undefined) continue;
    const byType = out.get(key(row.tribeId, row.editName)) ?? new Map<number, number[]>();
    out.set(key(row.tribeId, row.editName), byType);
    const levels = byType.get(row.typeId) ?? [];
    if (!levels.includes(row.level))
      byType.set(
        row.typeId,
        [...levels, row.level].sort((a, b) => a - b),
      );
  }
  return out;
}

/** The building types `tribe` may build, its upgrade targets included; a tribe without permission
 *  tables may build every type. */
function buildableTypes(tribe: TribeRecord, sources: BuildingSetSources): Set<number> {
  const upgradeOf = new Map(sources.buildings.map((b) => [b.typeId, b.upgradeTarget]));
  const out = new Set(tribe.permissions?.house ?? sources.buildings.map((b) => b.typeId));
  for (const typeId of out) {
    const next = upgradeOf.get(typeId);
    if (next !== undefined) out.add(next);
  }
  return out;
}

export function parseBuildingSets(json: unknown, sources: BuildingSetSources): BuildingSetLanes {
  const fail = (why: string): never => {
    throw new Error(`${BUILDING_SETS_FILE}: ${why}`);
  };
  const parsed = BuildingSetsDocument.safeParse(json);
  if (!parsed.success) return fail(z.prettifyError(parsed.error));
  const doc = parsed.data;

  const typeBySlug = new Map(sources.buildings.map((b) => [b.id, b]));
  const slugOf = (typeId: number): string =>
    sources.buildings.find((b) => b.typeId === typeId)?.id ?? `#${typeId}`;
  const tribeBySlug = new Map(sources.tribes.map((t) => [t.id, t]));
  const tribeOf = (slug: string, where: string): TribeRecord =>
    tribeBySlug.get(slug) ?? fail(`${where} names unknown tribe "${slug}"`);
  const drawn = recordLevels(sources.buildingBobs);

  const buildingSets: BuildingSet[] = [];
  const buildingLooks: BuildingLook[] = [];
  const lookOfRecordType = new Map<string, string>();
  for (const [s, set] of doc.sets.entries()) {
    const where = `sets[${s}] "${set.id}"`;
    if (buildingSets.some((other) => other.id === set.id)) fail(`set "${set.id}" is listed twice`);
    const nation = set.nation === undefined ? undefined : tribeOf(set.nation, `${where}.nation`).typeId;
    buildingSets.push({ id: set.id, ...(nation === undefined ? {} : { nation }) });
    const pairs = new Set<string>();
    for (const [l, look] of set.looks.entries()) {
      const at = `${where} looks[${l}]`;
      const pair = `"${set.id}/${look.houseType}"`;
      const type =
        typeBySlug.get(look.houseType) ?? fail(`${at} names unknown houseType "${look.houseType}"`);
      const tribe = tribeOf(look.record.tribe, `${at}.record`);
      const record = `record "${look.record.house}" of tribe "${tribe.id}"`;
      const byType = drawn.get(key(tribe.typeId, look.record.house)) ?? fail(`${at} names unknown ${record}`);
      const stageLevels =
        byType.get(type.typeId) ?? fail(`${at}: ${record} does not draw "${look.houseType}"`);
      const variantKey = key(type.typeId, look.variant ?? '');
      if (pairs.has(variantKey)) {
        fail(
          look.variant === undefined
            ? `${at}: ${pair} has a second look without a variant`
            : `${at}: variant "${look.variant}" of ${pair} is listed twice`,
        );
      }
      pairs.add(variantKey);
      const recordType = key(tribe.typeId, look.record.house, type.typeId);
      const earlier = lookOfRecordType.get(recordType);
      if (earlier !== undefined) fail(`${at}: ${record} draws "${look.houseType}" in ${earlier} already`);
      lookOfRecordType.set(recordType, at);
      buildingLooks.push({
        set: set.id,
        typeId: type.typeId,
        ...(look.variant === undefined ? {} : { variant: look.variant }),
        record: { tribeId: tribe.typeId, editName: look.record.house },
        stageLevels,
        ...(look.mapOnly === true ? { mapOnly: true } : {}),
      });
    }
  }
  checkUpgradesStayInSet(buildingLooks, sources, slugOf, fail);
  checkUnnamedLooksDefault(buildingLooks, slugOf, fail);
  checkStagedLooksUnchained(buildingLooks, sources, slugOf, fail);
  checkSharedTypesNeedNoNation(buildingSets, buildingLooks, sources, slugOf, fail);
  const setOfTribe = assignTribes(doc.tribes, buildingSets, sources, tribeOf, fail);
  checkTribesComplete(setOfTribe, buildingSets, buildingLooks, sources, slugOf, fail);
  const valuedLooks = withLookValues(buildingLooks, sources);
  checkLookValues(valuedLooks, slugOf, fail);
  checkVariantLinesFit(valuedLooks, sources.buildings, slugOf, fail);
  return {
    buildingSets,
    buildingLooks: valuedLooks,
    tribes: sources.tribes.map((tribe) => {
      const buildingSet = setOfTribe.get(tribe.typeId);
      return buildingSet === undefined ? tribe : { ...tribe, buildingSet };
    }),
  };
}

function checkUpgradesStayInSet(
  looks: readonly BuildingLook[],
  sources: BuildingSetSources,
  slugOf: (typeId: number) => string,
  fail: (why: string) => never,
): void {
  const upgradeOf = new Map(sources.buildings.map((b) => [b.typeId, b.upgradeTarget]));
  const typesOfSet = new Set(looks.map((look) => key(look.set, look.typeId)));
  for (const look of looks) {
    const next = upgradeOf.get(look.typeId);
    if (next !== undefined && !typesOfSet.has(key(look.set, next))) {
      fail(`set "${look.set}": "${slugOf(look.typeId)}" upgrades to "${slugOf(next)}", which the set lacks`);
    }
  }
}

/** A pair's unnamed look is its default look, so a map that names no variant stands what a nation builds. */
function checkUnnamedLooksDefault(
  looks: readonly BuildingLook[],
  slugOf: (typeId: number) => string,
  fail: (why: string) => never,
): void {
  const pairs = new Map<string, BuildingLook[]>();
  for (const look of looks) {
    const pair = key(look.set, look.typeId);
    pairs.set(pair, [...(pairs.get(pair) ?? []), look]);
  }
  for (const pair of pairs.values()) {
    const unnamed = pair.find((look) => look.variant === undefined);
    if (unnamed !== undefined && unnamed !== defaultLook(pair)) {
      fail(
        `"${unnamed.set}/${slugOf(unnamed.typeId)}": the look without a variant is not the pair's ` +
          'first look outside maps',
      );
    }
  }
}

/** A staged look draws one type at several record levels, which a type on an upgrade chain spreads over
 *  the chain's types instead. */
function checkStagedLooksUnchained(
  looks: readonly BuildingLook[],
  sources: BuildingSetSources,
  slugOf: (typeId: number) => string,
  fail: (why: string) => never,
): void {
  const chained = new Set(
    sources.buildings.flatMap((b) => (b.upgradeTarget === undefined ? [] : [b.typeId, b.upgradeTarget])),
  );
  for (const look of looks) {
    if (look.stageLevels.length > 1 && chained.has(look.typeId)) {
      fail(`"${look.set}/${slugOf(look.typeId)}" has stages, but its type is on an upgrade chain`);
    }
  }
}

/** A type of a set without a nation keeps nobody and nothing, so no rule ever asks such a house for the
 *  nation its people or goods would follow. */
function checkSharedTypesNeedNoNation(
  sets: readonly BuildingSet[],
  looks: readonly BuildingLook[],
  sources: BuildingSetSources,
  slugOf: (typeId: number) => string,
  fail: (why: string) => never,
): void {
  const shared = new Set(sets.filter((set) => set.nation === undefined).map((set) => set.id));
  const typeOf = new Map(sources.buildings.map((b) => [b.typeId, b]));
  for (const look of looks) {
    const type = typeOf.get(look.typeId);
    if (!shared.has(look.set) || type === undefined) continue;
    const held = [
      type.workers.length > 0 ? 'workers' : undefined,
      type.recipes.length > 0 ? 'recipes' : undefined,
      type.stock.length > 0 ? 'stock' : undefined,
      type.shelterCapacity > 0 || type.canEnableDefenceMode ? 'shelter' : undefined,
      type.vehicleType === undefined ? undefined : 'a vehicle',
      type.collectAtomic === undefined ? undefined : 'a collect action',
    ].filter((what) => what !== undefined);
    if (held.length > 0) {
      fail(`set "${look.set}" has no nation, but "${slugOf(look.typeId)}" has ${held.join(', ')}`);
    }
  }
}

/** Each listed tribe's set, by tribe type id; every tribe that may build is listed once, with a set of
 *  its own nation. */
function assignTribes(
  rows: readonly { readonly tribe: string; readonly set: string }[],
  sets: readonly BuildingSet[],
  sources: BuildingSetSources,
  tribeOf: (slug: string, where: string) => TribeRecord,
  fail: (why: string) => never,
): Map<number, string> {
  const setOfTribe = new Map<number, string>();
  for (const [i, row] of rows.entries()) {
    const where = `tribes[${i}]`;
    const tribe = tribeOf(row.tribe, where);
    const set = sets.find((s) => s.id === row.set) ?? fail(`${where} names unknown set "${row.set}"`);
    if (setOfTribe.has(tribe.typeId)) fail(`tribe "${tribe.id}" is listed twice`);
    if (set.nation !== tribe.typeId) fail(`${where}: set "${set.id}" is not of nation "${tribe.id}"`);
    setOfTribe.set(tribe.typeId, set.id);
  }
  for (const tribe of sources.tribes) {
    if (!setOfTribe.has(tribe.typeId) && buildableTypes(tribe, sources).size > 0) {
      fail(`tribe "${tribe.id}" may build houses but tribes[] gives it no set`);
    }
  }
  return setOfTribe;
}

/**
 * Sets ship complete: a tribe builds every type it may build, and every type it has a house record
 * for, from a look of its own set or of a set without a nation, which every nation shares. A buildable
 * type needs a look that is not map-only.
 */
function checkTribesComplete(
  setOfTribe: ReadonlyMap<number, string>,
  sets: readonly BuildingSet[],
  looks: readonly BuildingLook[],
  sources: BuildingSetSources,
  slugOf: (typeId: number) => string,
  fail: (why: string) => never,
): void {
  const shared = new Set(sets.filter((set) => set.nation === undefined).map((set) => set.id));
  for (const tribe of sources.tribes) {
    const set = setOfTribe.get(tribe.typeId);
    if (set === undefined) continue;
    const usable = looks.filter((look) => look.set === set || shared.has(look.set));
    const placeable = new Set(usable.map((look) => look.typeId));
    const buildable = new Set(usable.filter((look) => look.mapOnly !== true).map((look) => look.typeId));
    const notBuildable = [...buildableTypes(tribe, sources)].filter((typeId) => !buildable.has(typeId));
    if (notBuildable.length > 0) {
      fail(
        `tribe "${tribe.id}" builds with set "${set}", which offers no look outside maps for ` +
          notBuildable.map(slugOf).join(', '),
      );
    }
    const recordTypes = new Set(
      sources.buildingBobs.filter((row) => row.tribeId === tribe.typeId).map((row) => row.typeId),
    );
    const unplaceable = [...recordTypes].filter((typeId) => !placeable.has(typeId));
    if (unplaceable.length > 0) {
      fail(
        `tribe "${tribe.id}" has house records of ${unplaceable.map(slugOf).join(', ')}, ` +
          `which neither set "${set}" nor a set without a nation has a look of`,
      );
    }
  }
}
