import { LEGACY_HOUSE_NAMES } from './catalog/legacy-house-names.js';
import { LEGACY_JOBS, LEGACY_UNITS } from './catalog/legacy-unit-names.js';

/** The pack's name spaces a map names content in, as the names view lists them; a species is a tribe. */
export type ContentNameSpace =
  | 'tribes'
  | 'jobs'
  | 'goods'
  | 'vehicles'
  | 'buildings'
  | 'experienceTracks'
  | 'palettes'
  | 'landscape'
  | 'patterns'
  | 'transitions'
  | 'materials';

/** Names a map may hold that the pack spells otherwise now, by name space, each to its spelling now. */
export type ContentNameAliases = { readonly [Space in ContentNameSpace]?: Readonly<Record<string, string>> };

/** The spaces an original map spells content in: a map's own, and the `[GfxHouse]` EditNames, which
 *  only an original's script names a house by. */
export type OriginalNameSpace = ContentNameSpace | 'houses';

/** Names an original map spells that the pack spells otherwise, by space, each to the pack's spelling. */
export type OriginalSpellings = { readonly [Space in OriginalNameSpace]?: Readonly<Record<string, string>> };

/** `name` of `space` as the pack spells it now. */
export function currentName<Space extends string>(
  aliases: { readonly [Key in Space]?: Readonly<Record<string, string>> },
  space: Space,
  name: string,
): string {
  return aliases[space]?.[name] ?? name;
}

/** The decoded body choices of one authored house, in palette order. */
export interface AuthoredBuildingGraphics {
  readonly editName: string;
  readonly level: number;
  readonly bmd: string;
  readonly paletteName: string;
  readonly bobId: number;
  readonly flagPoint?: { readonly x: number; readonly y: number };
}

interface AuthoredBuildingMatch {
  /** The house's name as the content spells it; a legacy name joins as the house it maps to. */
  readonly editName: string;
  readonly typeId: number;
  readonly tribeId: number;
  readonly graphics?: readonly AuthoredBuildingGraphics[];
}

/**
 * The narrow `ir.json` row views the authored-entity joins read: structural picks over the raw fetched
 * IR, so an entry can join by name without the full zod `parseContentSet` over the multi-MB file.
 */
export interface AuthoredJoinRows {
  readonly buildingBobs?: readonly {
    editName?: string;
    level?: number;
    typeId?: number;
    tribeId?: number;
    bmd?: string;
    paletteName?: string;
    bobId?: number;
  }[];
  readonly buildingFlagPoints?: readonly {
    readonly editName?: string;
    readonly tribeId: number;
    readonly typeId: number;
    readonly level: number;
    readonly x: number;
    readonly y: number;
  }[];
  readonly buildings?: readonly { typeId?: number; id?: string; kind?: string }[];
  readonly jobs?: readonly { typeId?: number; id?: string; name?: string }[];
  readonly tribes?: readonly { typeId?: number; id?: string; name?: string }[];
  readonly goods?: readonly { typeId?: number; name?: string; id?: string }[];
  readonly landscapeGfx?: readonly { index: number; editName?: string }[];
  readonly vehicles?: readonly { typeId?: number; id?: string; name?: string }[];
  /** The `animaltypes` rows. A species places only when its tribe has a living record
   *  (`hitpointsAdult` > 0); without one the sim would drop the spawn and leave the count dishonest. */
  readonly animals?: readonly { tribeType?: number; hitpointsAdult?: number }[];
}

/**
 * Canonicalize an authored role or species name to its `.ini` slug: lowercase, punctuation and space
 * runs to `_`, edge underscores trimmed. Maps author freehand variants (`coin maker`, `herb & mush
 * guy`, `SOLDIER_UNARMED`) that an exact-string join drops (observed across `content/maps/*.json`).
 */
function normalizeRoleKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const HOUSE_KEY_SEPARATOR = '\u0000';

/**
 * A house `EditName` and level as a join key. The name folds ASCII case and nothing else: the original
 * compares house names ASCII-case-insensitively, whole (a trailing space or `Ä` against `ä` still
 * misses). NUL-separated, since a plain space would let `"foo 1" L0` collide with `"foo" L10`.
 */
function houseKey(editName: string, level: number): string {
  return `${editName.replace(/[A-Z]/g, (c) => c.toLowerCase())}${HOUSE_KEY_SEPARATOR}${level}`;
}

/** Each old spelling of `space` in `spellings`, with the spelling the pack gives it now: a later table
 *  renames what an earlier one leads to, so an original's spelling follows a later rename too. */
function renamings(
  spellings: readonly OriginalSpellings[],
  space: OriginalNameSpace,
): [old: string, now: string][] {
  return spellings.flatMap((table, at) =>
    Object.entries(table[space] ?? {}).map(([old, next]): [string, string] => [
      old,
      spellings.slice(at + 1).reduce((name, later) => currentName(later, space, name), next),
    ]),
  );
}

/** Adds each old spelling of `space` under `key` as the record its spelling now keys, wherever no
 *  record claims the old key itself. */
function addRenamings(
  table: Map<string, number>,
  renamed: readonly [old: string, now: string][],
  key: (name: string) => string,
): void {
  for (const [old, now] of renamed) {
    const typeId = table.get(key(now));
    if (typeId !== undefined && !table.has(key(old))) table.set(key(old), typeId);
  }
}

/**
 * Adds each {@link LEGACY_HOUSE_NAMES} alias and each old spelling of a house, at every level its
 * defined house has, wherever no house table defines that name and level itself; and to the
 * level-less name table the same way.
 */
function addLegacyHouseNames(
  bobByNameLevel: Map<string, AuthoredBuildingMatch>,
  buildingByName: Map<string, number>,
  renamed: readonly [old: string, now: string][],
): void {
  const legacyByTarget = new Map<string, string[]>();
  for (const [legacy, target] of [...LEGACY_HOUSE_NAMES, ...renamed]) {
    legacyByTarget.set(target, [...(legacyByTarget.get(target) ?? []), legacy]);
    const typeId = buildingByName.get(normalizeRoleKey(target));
    const slug = normalizeRoleKey(legacy);
    if (typeId !== undefined && !buildingByName.has(slug)) buildingByName.set(slug, typeId);
  }
  for (const [key, match] of [...bobByNameLevel]) {
    const [name = '', level = ''] = key.split(HOUSE_KEY_SEPARATOR);
    for (const legacy of legacyByTarget.get(name) ?? []) {
      const legacyKey = houseKey(legacy, Number(level));
      if (!bobByNameLevel.has(legacyKey)) bobByNameLevel.set(legacyKey, match);
    }
  }
}

/**
 * A catalog identifier as a join key: case-folded and nothing else, because a tribe or a good is
 * named by its `.ini` id and maps only vary its case (`Byzantine`, `Leather`, `TOOL_WOODEN`). A name
 * the catalog does not carry stays unresolved, including the typographic-quote shapes one map
 * authors (`„gold”`), which the original's own lookup misses too.
 */
function catalogKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * The name-to-typeId tables a map's authored placements and its mission script both join through.
 * Role, species and building names go through {@link normalizeRoleKey} because they are freehand
 * editor fields; tribe and good names go through {@link catalogKey}. Each table keeps the first row
 * a key resolves to, because the shipped catalog repeats display names (two `oxcart` vehicle records)
 * and one edit name across a building's levels; the vehicle table is the exception, keyed in type-id
 * order the way the original resolves a name. An old spelling the caller passes resolves as the record
 * it names now.
 */
export interface ContentJoins {
  /** A `sethouse` name and level, the only join that is level-specific. A legacy name no house table
   *  defines joins as its mapped house at the same level. */
  buildingBob(name: string, level: number): AuthoredBuildingMatch | undefined;
  /** A building's `kind`, which routes an `attachtohouse` to a home or a workplace. */
  buildingKind(typeId: number): string | undefined;
  /** A house type named without a level, the way a mission script writes it. */
  buildingType(name: string): number | undefined;
  /** A trade by name; a retired trade's name the content lacks ({@link LEGACY_JOBS}) as its replacement. */
  job(name: string): number | undefined;
  /** A trade id as a map authors it; a retired trade's id the content lacks as its replacement. */
  jobId(id: number): number;
  /** The tribe and trade a placed or spawned settler takes: a {@link LEGACY_UNITS} pair as the tribe the
   *  content plays it as, anything else, or a pair whose target the content lacks, unchanged. */
  unit(tribe: number, job: number): AuthoredUnit;
  tribe(name: string): number | undefined;
  /** An animal tribe, keyed by slug and by display name: `setanimal` authors either. */
  species(name: string): number | undefined;
  /** An animal tribe whose record has no living adult (`hitpointsAdult` 0), such as the butterflies:
   *  the sim never admits one, so an authored placement is presentation only. */
  ambientSpecies(name: string): number | undefined;
  vehicleType(name: string): number | undefined;
  landscape(name: string): number | undefined;
  /** A good by name, or by the bare `goodtype` id maps rarely author (`addgoods 49 1000`). */
  good(name: string): number | undefined;
}

/** A settler's resolved tribe and trade. */
export interface AuthoredUnit {
  readonly tribe: number;
  readonly job: number;
}

/** The joins of `rows`; a name of `spellings` resolves as the record its spelling now names, which only
 *  a conversion of an original asks for: a map of the format holds the pack's spellings. */
export function contentJoins(
  rows: AuthoredJoinRows,
  ...spellings: readonly OriginalSpellings[]
): ContentJoins {
  const renamed = (space: OriginalNameSpace) => renamings(spellings, space);
  const bobByNameLevel = new Map<string, AuthoredBuildingMatch>();
  const buildingByName = new Map<string, number>();
  const flagPoints = new Map(
    (rows.buildingFlagPoints ?? []).map((row) => [
      `${houseKey(row.editName ?? '', row.level)}\u0000${row.tribeId}`,
      { x: row.x, y: row.y },
    ]),
  );
  for (const b of rows.buildingBobs ?? []) {
    if (b.editName === undefined || b.typeId === undefined) continue;
    const key = houseKey(b.editName, b.level ?? 0);
    const current = bobByNameLevel.get(key);
    const tribeId = b.tribeId ?? 0;
    if (current === undefined || (current.typeId === b.typeId && current.tribeId === tribeId)) {
      const graphics = [...(current?.graphics ?? [])];
      if (b.bmd !== undefined && b.paletteName !== undefined && b.bobId !== undefined) {
        const flagPoint = flagPoints.get(`${key}\u0000${tribeId}`);
        graphics.push({
          editName: b.editName,
          level: b.level ?? 0,
          bmd: b.bmd,
          paletteName: b.paletteName,
          bobId: b.bobId,
          ...(flagPoint !== undefined ? { flagPoint } : {}),
        });
      }
      bobByNameLevel.set(key, {
        editName: current?.editName ?? b.editName,
        typeId: b.typeId,
        tribeId,
        ...(graphics.length > 0 ? { graphics } : {}),
      });
    }
    const slug = normalizeRoleKey(b.editName);
    if (!buildingByName.has(slug)) buildingByName.set(slug, b.typeId);
  }
  const kindByType = new Map<number, string>();
  for (const b of rows.buildings ?? []) {
    if (b.typeId === undefined) continue;
    if (b.kind !== undefined) kindByType.set(b.typeId, b.kind);
    const slug = b.id === undefined ? undefined : normalizeRoleKey(b.id);
    if (slug !== undefined && !buildingByName.has(slug)) buildingByName.set(slug, b.typeId);
  }
  addLegacyHouseNames(bobByNameLevel, buildingByName, renamed('houses'));
  addRenamings(buildingByName, renamed('buildings'), normalizeRoleKey);
  const jobByName = byNormalizedName(rows.jobs ?? []);
  addRenamings(jobByName, renamed('jobs'), normalizeRoleKey);
  const jobIds = new Set((rows.jobs ?? []).flatMap((j) => (j.typeId === undefined ? [] : [j.typeId])));
  const legacyJobById = new Map<number, number>();
  for (const legacy of LEGACY_JOBS) {
    const target = jobByName.get(normalizeRoleKey(legacy.target));
    const slug = normalizeRoleKey(legacy.name);
    if (target === undefined) continue;
    if (!jobByName.has(slug)) jobByName.set(slug, target);
    if (!jobIds.has(legacy.typeId)) legacyJobById.set(legacy.typeId, target);
  }
  // Two records share the `oxcart` name; the original's name lookup walks the type ids in order, so
  // the ox cart (2) wins over the ox-less cart (6), whatever order the table lists them in.
  const vehicleByName = byNormalizedName(
    [...(rows.vehicles ?? [])].sort((a, b) => (a.typeId ?? 0) - (b.typeId ?? 0)),
  );
  addRenamings(vehicleByName, renamed('vehicles'), normalizeRoleKey);
  const tribeByName = new Map<string, number>();
  for (const t of rows.tribes ?? []) {
    if (t.id === undefined || t.typeId === undefined) continue;
    const key = catalogKey(t.id);
    if (!tribeByName.has(key)) tribeByName.set(key, t.typeId);
  }
  addRenamings(tribeByName, renamed('tribes'), catalogKey);
  const unitByPair = new Map<string, AuthoredUnit>();
  for (const { from, to } of LEGACY_UNITS) {
    const fromTribe = tribeByName.get(catalogKey(from.tribe));
    const fromJob = jobByName.get(normalizeRoleKey(from.job));
    const tribe = tribeByName.get(catalogKey(to.tribe));
    const job = jobByName.get(normalizeRoleKey(to.job));
    if (fromTribe === undefined || fromJob === undefined || tribe === undefined || job === undefined)
      continue;
    unitByPair.set(unitKey(fromTribe, fromJob), { tribe, job });
  }
  const animalTribes = new Set<number>();
  const ambientTribes = new Set<number>();
  for (const a of rows.animals ?? []) {
    if (a.tribeType === undefined) continue;
    ((a.hitpointsAdult ?? 0) > 0 ? animalTribes : ambientTribes).add(a.tribeType);
  }
  const tribesIn = (ids: ReadonlySet<number>) =>
    (rows.tribes ?? []).filter((t) => t.typeId !== undefined && ids.has(t.typeId));
  const speciesByKey = byNormalizedName(tribesIn(animalTribes));
  addRenamings(speciesByKey, renamed('tribes'), normalizeRoleKey);
  const ambientSpeciesByKey = byNormalizedName(tribesIn(ambientTribes));
  addRenamings(ambientSpeciesByKey, renamed('tribes'), normalizeRoleKey);
  const landscapeByName = new Map<string, number>();
  for (const row of rows.landscapeGfx ?? []) {
    if (row.editName === undefined) continue;
    const key = catalogKey(row.editName);
    if (!landscapeByName.has(key)) landscapeByName.set(key, row.index);
  }
  addRenamings(landscapeByName, renamed('landscape'), catalogKey);
  const goodByName = new Map<string, number>();
  const goodTypeIds = new Set<number>();
  for (const g of rows.goods ?? []) {
    const name = g.name ?? g.id;
    if (name !== undefined && g.typeId !== undefined) {
      const key = catalogKey(name);
      if (!goodByName.has(key)) goodByName.set(key, g.typeId);
    }
    if (g.typeId !== undefined) goodTypeIds.add(g.typeId);
  }
  addRenamings(goodByName, renamed('goods'), catalogKey);
  return {
    buildingBob: (name, level) => bobByNameLevel.get(houseKey(name, level)),
    buildingKind: (typeId) => kindByType.get(typeId),
    buildingType: (name) => buildingByName.get(normalizeRoleKey(name)),
    job: (name) => jobByName.get(normalizeRoleKey(name)),
    jobId: (id) => legacyJobById.get(id) ?? id,
    unit: (tribe, job) => unitByPair.get(unitKey(tribe, job)) ?? { tribe, job },
    tribe: (name) => tribeByName.get(catalogKey(name)),
    species: (name) => speciesByKey.get(normalizeRoleKey(name)),
    ambientSpecies: (name) => ambientSpeciesByKey.get(normalizeRoleKey(name)),
    vehicleType: (name) => vehicleByName.get(normalizeRoleKey(name)),
    landscape: (name) => landscapeByName.get(catalogKey(name)),
    good: (name) => {
      const byName = goodByName.get(catalogKey(name));
      if (byName !== undefined) return byName;
      const asId = /^\d+$/.test(name) ? Number.parseInt(name, 10) : Number.NaN;
      return goodTypeIds.has(asId) ? asId : undefined;
    },
  };
}

function unitKey(tribe: number, job: number): string {
  return `${tribe}:${job}`;
}

/** Both the slug and the display name key one record, since maps author either. */
function byNormalizedName(
  records: readonly { typeId?: number; id?: string; name?: string }[],
): Map<string, number> {
  const out = new Map<string, number>();
  for (const record of records) {
    if (record.typeId === undefined) continue;
    for (const name of [record.id, record.name]) {
      if (name === undefined) continue;
      const key = normalizeRoleKey(name);
      if (!out.has(key)) out.set(key, record.typeId);
    }
  }
  return out;
}
