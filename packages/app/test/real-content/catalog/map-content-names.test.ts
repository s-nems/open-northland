import { createHash } from 'node:crypto';
import { type AuthoredJoinRows, contentJoins } from '@open-northland/data';
import type { ContentNameSpace, MapContentNames } from '@open-northland/data/map-format';
import { LEGACY_SPELLINGS } from '@open-northland/map-import';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../../src/content/ir/rows.js';
import { mapContentNamesOf } from '../../../src/content/map/loader.js';
import { hasRealIr, rawIrUnderTest } from '../helpers.js';

/** The lists of the names view a map document names content by, each a public name space from release
 *  0.9.0; the ground materials are editor state. */
type PinnedList = Exclude<keyof MapContentNames, 'materials' | 'equipment' | 'bodies'>;

/**
 * The count and the SHA-256 of the sorted names of each list, a house once per level as `name @ level`:
 * a digest, so no decoded name enters the repository. A map-facing name is never renamed or removed;
 * a rename adds an alias (`CONTENT_NAME_ALIASES`) before the pin moves, an addition only moves the pin.
 */
const PINNED: Readonly<Record<PinnedList, { readonly count: number; readonly sha256: string }>> = {
  tribes: { count: 42, sha256: 'a6120f380c68fa0b6c5c0158b3374482e4e8bcafa01e2b7199eb5fae5e2c35a9' },
  species: { count: 34, sha256: '60a2abd6c20c1c640906e38a1ef5a080555457137aae109ecae1eeec75d3e931' },
  jobs: { count: 50, sha256: 'c2374a1e4350555edea63a292539515083f4d71707c7564b341add09ce589e29' },
  goods: { count: 65, sha256: '7073bc4ede6a8396bda02a10e02989e6a254ad551c20a9f038bf752191d336ca' },
  vehicles: { count: 6, sha256: '423d39063ef98d9dd586d7446d68d3d7adffd982037d459e2d3da1bb46ec9e93' },
  buildings: { count: 56, sha256: '6ecc900128dd72ba341a01536f7ad3697df63cb374a0722d37f4d59ae7b1eac6' },
  experienceTracks: { count: 69, sha256: '9310124882d4b7b53142e561d8d2a22c8339fe7917b6b5fe4571048455476417' },
  palettes: { count: 327, sha256: '626309b2ca604c0176bcfc75adeb43bfa0c738f04ad7c87127cc48fe895a669d' },
  houses: { count: 274, sha256: '5bbaa7edbbfe78101cbc7b7aaf016800990d168b41f9b9aabd742ce6b7a616db' },
  landscape: { count: 866, sha256: '438f33a4452b7eb45a587519ff4fec3c372b4416624ad51aec6fcf1531c99364' },
  patterns: { count: 927, sha256: '62af6712308e6d4db28cfffffae53151139fe4948ba86070b96d997d598950f4' },
  transitions: { count: 38, sha256: 'fce6f60ac0de86b54f1e6f10aabcc9112184a84aa9c530c0593e72b597ce5f56' },
};

const CHANGED = 'a map-facing name changed: add an alias or update the pin deliberately';

function pinOf(names: readonly string[]): { count: number; sha256: string } {
  const sorted = [...names].sort();
  return { count: sorted.length, sha256: createHash('sha256').update(sorted.join('\n')).digest('hex') };
}

describe.runIf(hasRealIr())('the map-facing names of the content under test', () => {
  const ir = rawIrUnderTest() as ContentIr;
  const joinRows = ir as AuthoredJoinRows;
  const names = mapContentNamesOf(ir);
  if (names === null) throw new Error('the IR under test has no ground rows');
  const joins = contentJoins(joinRows);

  it.each(Object.keys(PINNED) as PinnedList[])('keeps every %s name', (list) => {
    const listed =
      list === 'houses'
        ? names.houses.flatMap((house) => house.levels.map((level) => `${house.name} @ ${level}`))
        : names[list];
    expect(pinOf(listed), CHANGED).toEqual(PINNED[list]);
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
    expect(repeated(names.palettes)).toEqual([]);
    expect(repeated((ir.gfxPatterns ?? []).map((row) => row.editName))).toEqual([]);
    expect(repeated((ir.gfxPatternTransitions ?? []).map((row) => row.editName))).toEqual([]);
  });

  it("joins each of the original's old spellings as the record the pack names now, in a conversion only", () => {
    const listed: Readonly<Record<ContentNameSpace, readonly string[]>> = {
      ...names,
      houses: names.houses.map((house) => house.name),
    };
    for (const [space, table] of Object.entries(LEGACY_SPELLINGS) as [
      ContentNameSpace,
      Record<string, string>,
    ][]) {
      for (const [old, now] of Object.entries(table)) {
        expect(listed[space], `${space} ${now}`).toContain(now);
        expect(listed[space], `${space} ${old}`).not.toContain(old);
      }
    }
    const converting = contentJoins(joinRows, LEGACY_SPELLINGS);
    const { goods = {}, jobs = {}, tribes = {}, houses = {}, landscape = {} } = LEGACY_SPELLINGS;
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
    for (const [old, now] of Object.entries(houses)) {
      expect(converting.buildingBob(old, 0), old).toEqual(joins.buildingBob(now, 0));
      expect(joins.buildingBob(old, 0), old).toBeUndefined();
    }
  });
});
