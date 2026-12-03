import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ContentNameSpace, OriginalNameSpace } from '@open-northland/data';
import { type AuthoredJoinRows, contentJoins, HumanPalettes } from '@open-northland/data';
import type { MapContentNames } from '@open-northland/map-format';
import { LEGACY_SPELLINGS } from '@open-northland/map-import';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { mapContentNamesOf } from '../../../src/content/map/content-names.js';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';

/** The lists of the names view a map document names content by, each a public name space from release
 *  0.9.0. */
type PinnedList = Exclude<keyof MapContentNames, 'equipment' | 'bodies' | 'aliases'>;
const PINNED_LISTS: readonly PinnedList[] = [
  'tribes',
  'species',
  'jobs',
  'goods',
  'vehicles',
  'buildings',
  'experienceTracks',
  'palettes',
  'buildingSets',
  'buildingLooks',
  'landscape',
  'patterns',
  'transitions',
  'materials',
];
/** The lists whose names the pack never renames: a building names its set and look by their ids. */
type UnaliasedList = 'buildingSets' | 'buildingLooks';
/** The alias space a list's old names are looked up in, where it has one: a species is a tribe. */
const SPACE_OF: Readonly<Record<PinnedList, ContentNameSpace | null>> = {
  ...(Object.fromEntries(PINNED_LISTS.map((list) => [list, list])) as Record<
    Exclude<PinnedList, UnaliasedList>,
    ContentNameSpace
  >),
  species: 'tribes',
  buildingSets: null,
  buildingLooks: null,
};

/**
 * The pinned names, a short SHA-256 of each per list (a look once per stage as
 * `set/houseType#variant @ stage`), so no decoded name enters the repository. `UPDATE_NAME_PIN=1` writes the names of the content under test.
 */
const PIN_FILE = fileURLToPath(new URL('./map-content-names.pin.json', import.meta.url));
/** Hex digits kept of each name's SHA-256: no two of a few thousand names share them. */
const PIN_DIGITS = 16;

const pinOf = (entry: string): string =>
  createHash('sha256').update(entry).digest('hex').slice(0, PIN_DIGITS);

describe.runIf(hasRealIr())('the map-facing names of the content under test', () => {
  const ir = rawIrUnderTest() as ContentIr;
  const joinRows = ir as AuthoredJoinRows;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the IR under test has no ground rows');
  const joins = contentJoins(joinRows);

  const entriesOf = (list: PinnedList): readonly string[] =>
    list === 'buildingLooks'
      ? names.buildingLooks.flatMap(({ set, houseType, variant, stages }) =>
          Array.from(
            { length: stages },
            (_, stage) => `${set}/${houseType}${variant === undefined ? '' : `#${variant}`} @ ${stage}`,
          ),
        )
      : names[list];
  if (process.env.UPDATE_NAME_PIN === '1') {
    const pins = Object.fromEntries(PINNED_LISTS.map((list) => [list, entriesOf(list).map(pinOf).sort()]));
    writeFileSync(PIN_FILE, `${JSON.stringify(pins, null, 2)}\n`);
  }
  const pinned = JSON.parse(readFileSync(PIN_FILE, 'utf8')) as Readonly<
    Record<PinnedList, readonly string[]>
  >;

  it.each(PINNED_LISTS)('keeps every pinned %s name, or an alias for it', (list) => {
    const space = SPACE_OF[list];
    const now = new Set(entriesOf(list).map(pinOf));
    const aliased = new Set(space === null ? [] : Object.keys(names.aliases[space] ?? {}).map(pinOf));
    const gone = pinned[list].filter((pin) => !now.has(pin) && !aliased.has(pin));
    expect(
      gone,
      `${list}: the pack no longer has ${gone.length} pinned name(s), which a stored map may hold. ` +
        `Restore each in the pack, ${space === null ? '' : `or add it to CONTENT_NAME_ALIASES.${space} with the name it has now, `}` +
        'or drop it in a MAP_FORMAT_VERSION step; then re-pin with UPDATE_NAME_PIN=1',
    ).toEqual([]);
    const unpinned = [...now].filter((pin) => !pinned[list].includes(pin));
    expect(
      unpinned,
      `${list}: ${unpinned.length} name(s) the pin lacks; pin them with UPDATE_NAME_PIN=1`,
    ).toEqual([]);
  });

  it('renames only names the pack no longer has, each to one it has', () => {
    const misaliased: string[] = [];
    for (const space of Object.keys(names.aliases) as ContentNameSpace[]) {
      const listed = new Set(names[space]);
      for (const [old, target] of Object.entries(names.aliases[space] ?? {})) {
        if (listed.has(old)) misaliased.push(`${space}: ${old} is still in the pack`);
        if (!listed.has(target)) misaliased.push(`${space}: ${target} is not in the pack`);
      }
    }
    expect(misaliased).toEqual([]);
  });

  it('joins every slug and edit name to its own record, so no two fold together', () => {
    const misjoined: string[] = [];
    const check = (
      kind: string,
      name: string | undefined,
      record: number | undefined,
      joined: number | undefined,
    ) => {
      if (name !== undefined && record !== undefined && joined !== record) misjoined.push(`${kind} ${name}`);
    };
    for (const { id, typeId } of ir.tribes ?? [])
      check('tribe', id, typeId, id === undefined ? undefined : joins.tribe(id));
    for (const { tribeType } of ir.animals ?? []) {
      const tribe = (ir.tribes ?? []).find((row) => row.typeId === tribeType);
      const id = tribe?.id;
      if (id !== undefined) check('species', id, tribeType, joins.species(id) ?? joins.ambientSpecies(id));
    }
    for (const { id, typeId } of ir.jobs ?? [])
      check('job', id, typeId, id === undefined ? undefined : joins.job(id));
    for (const { id, typeId } of ir.goods ?? [])
      check('good', id, typeId, id === undefined ? undefined : joins.good(id));
    for (const { id, typeId } of ir.vehicles ?? [])
      check('vehicle', id, typeId, id === undefined ? undefined : joins.vehicleType(id));
    for (const { id, typeId } of ir.buildings ?? [])
      check('house type', id, typeId, id === undefined ? undefined : joins.buildingType(id));
    for (const { editName, level, typeId } of joinRows.buildingBobs ?? [])
      check(
        'house',
        editName,
        typeId,
        editName === undefined ? undefined : joins.buildingBob(editName, level ?? 0)?.typeId,
      );
    for (const { editName, index } of joinRows.landscapeGfx ?? [])
      check('landscape', editName, index, editName === undefined ? undefined : joins.landscape(editName));
    expect(misjoined).toEqual([]);
  });

  it('names each experience track, palette, pattern and transition record once', () => {
    const repeated = (rows: readonly (string | undefined)[]) =>
      rows.filter((name, at) => name !== undefined && rows.indexOf(name) !== at);
    expect(repeated((ir.jobExperience ?? []).map((row) => row.id))).toEqual([]);
    const recipes = HumanPalettes.safeParse(ir.humanPalettes);
    expect(repeated(recipes.success ? recipes.data.recipes.map((recipe) => recipe.name) : [])).toEqual([]);
    expect(repeated((ir.gfxPatterns ?? []).map((row) => row.editName))).toEqual([]);
    expect(repeated((ir.gfxPatternTransitions ?? []).map((row) => row.editName))).toEqual([]);
  });

  it("joins each of the original's old spellings as the record the pack names now, in a conversion only", () => {
    const listed: Readonly<Record<OriginalNameSpace, readonly string[]>> = {
      ...names,
      houses: (joinRows.buildingBobs ?? []).flatMap(({ editName }) =>
        editName === undefined ? [] : [editName],
      ),
    };
    for (const [space, table] of Object.entries(LEGACY_SPELLINGS) as [
      OriginalNameSpace,
      Record<string, string>,
    ][]) {
      for (const [old, now] of Object.entries(table)) {
        expect(listed[space], `${space} ${now}`).toContain(now);
        expect(listed[space], `${space} ${old}`).not.toContain(old);
      }
    }
    const converting = contentJoins(joinRows, LEGACY_SPELLINGS);
    const {
      goods = {},
      jobs = {},
      tribes = {},
      buildings = {},
      houses = {},
      landscape = {},
    } = LEGACY_SPELLINGS;
    for (const [old, now] of Object.entries(goods)) {
      expect(converting.good(old), old).toBe(joins.good(now));
      expect(joins.good(old), old).toBeUndefined();
    }
    for (const [old, now] of Object.entries(jobs)) {
      expect(converting.job(old), old).toBe(joins.job(now));
      expect(joins.job(old), old).toBeUndefined();
    }
    for (const [old, now] of Object.entries(tribes)) {
      expect(converting.tribe(old), old).toBe(joins.tribe(now));
      expect(joins.tribe(old), old).toBeUndefined();
    }
    for (const [old, now] of Object.entries(landscape)) {
      expect(converting.landscape(old), old).toBe(joins.landscape(now));
      expect(joins.landscape(old), old).toBeUndefined();
    }
    for (const [old, now] of Object.entries(buildings)) {
      expect(converting.buildingType(old), old).toBe(joins.buildingType(now));
      expect(joins.buildingType(old), old).toBeUndefined();
    }
    for (const [old, now] of Object.entries(houses)) {
      expect(converting.buildingBob(old, 0), old).toEqual(joins.buildingBob(now, 0));
      expect(joins.buildingBob(old, 0), old).toBeUndefined();
    }
  });
});
