import { ContentSet, IR_VERSION } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { resolveMapBalance } from '../../src/map-balance/resolve.js';

/** A small hand-built content set for the map-balance resolver; no generated content. */
function fixture(): ContentSet {
  return ContentSet.parse({
    manifest: { version: IR_VERSION, generatedFrom: { data: 'synthetic-test-fixture' }, locale: 'eng' },
    goods: [
      { typeId: 5, id: 'wood' },
      { typeId: 30, id: 'mead' },
    ],
    jobs: [{ typeId: 31, id: 'soldier_unarmed' }],
    buildings: [
      {
        typeId: 11,
        id: 'home_level_00',
        kind: 'home',
        construction: [{ goodType: 5, amount: 5 }],
      },
    ],
    weapons: [
      {
        typeId: 2,
        id: 'fist',
        tribeType: 1,
        jobType: 31,
        damage: { '0': 100, '1': 80, '3': 30 },
      },
    ],
    buildingSets: [
      { id: 'viking', nation: 1 },
      { id: 'frank', nation: 2 },
    ],
    buildingLooks: [
      {
        set: 'viking',
        typeId: 11,
        record: { tribeId: 1, editName: 'viking home' },
        stageLevels: [0],
        hitpoints: 30000,
      },
      {
        set: 'frank',
        typeId: 11,
        record: { tribeId: 2, editName: 'frank home' },
        stageLevels: [0],
        hitpoints: 31000,
      },
    ],
    tribes: [
      {
        typeId: 1,
        id: 'viking',
        kind: 'civilization',
        buildingSet: 'viking',
        permissions: { job: [31], house: [11], good: [5] },
      },
      { typeId: 20, id: 'wolves', kind: 'animal' },
    ],
  });
}

const content = fixture();

const vikingTribe = content.tribes.find((tribe) => tribe.id === 'viking');
if (vikingTribe === undefined) throw new Error('content has no viking tribe');
const fist = content.weapons.find(
  (weapon) => weapon.tribeType === vikingTribe.typeId && weapon.id === 'fist',
);
if (fist === undefined) throw new Error('content has no viking fist');
const home = content.buildings.find((building) => building.id === 'home_level_00');
if (home === undefined) throw new Error('content has no home_level_00');
const wood = content.goods.find((good) => good.id === 'wood');
if (wood === undefined) throw new Error('content has no wood good');

describe('map balance resolver', () => {
  it('returns the content unchanged when the map sets nothing', () => {
    const resolved = resolveMapBalance(content, undefined);
    expect(resolved.content).toBe(content);
    expect(resolved.problems).toEqual([]);
  });

  it('sets the person pool on every civilization people and leaves other kinds alone', () => {
    const resolved = resolveMapBalance(content, { personHitpoints: 7000 });
    expect(resolved.problems).toEqual([]);
    for (const tribe of resolved.content.tribes) {
      if (tribe.kind === 'civilization') expect(tribe.hitpoints).toBe(7000);
      else expect(tribe.hitpoints).toBeUndefined();
    }
    expect(content.tribes.some((tribe) => tribe.hitpoints !== undefined)).toBe(false);
  });

  it('replaces only the named weapon damage columns', () => {
    const resolved = resolveMapBalance(content, {
      weapons: [
        {
          tribe: 'viking',
          weapon: 'fist',
          damage: [
            { armor: 0, value: 1234 },
            { armor: 3, value: 55 },
          ],
        },
      ],
    });
    expect(resolved.problems).toEqual([]);
    const changed = resolved.content.weapons.find(
      (weapon) => weapon.tribeType === vikingTribe.typeId && weapon.id === 'fist',
    );
    expect(changed?.damage['0']).toBe(1234);
    expect(changed?.damage['3']).toBe(55);
    expect(changed?.damage['1']).toBe(fist.damage['1']);
    expect(
      content.weapons.find((weapon) => weapon.tribeType === vikingTribe.typeId && weapon.id === 'fist')
        ?.damage['0'],
    ).toBe(fist.damage['0']);
  });

  it('replaces building hit points on every look and the whole construction bill', () => {
    const resolved = resolveMapBalance(content, {
      buildings: [
        {
          house: 'home_level_00',
          hitpoints: 12345,
          construction: [{ good: 'wood', amount: 3 }],
        },
      ],
    });
    expect(resolved.problems).toEqual([]);
    const looks = resolved.content.buildingLooks.filter((look) => look.typeId === home.typeId);
    expect(looks.length).toBeGreaterThan(1);
    expect(looks.every((look) => look.hitpoints === 12345)).toBe(true);
    const building = resolved.content.buildings.find((row) => row.id === 'home_level_00');
    expect(building?.construction).toEqual([{ goodType: wood.typeId, amount: 3 }]);

    const free = resolveMapBalance(content, {
      buildings: [{ house: 'home_level_00', construction: [] }],
    });
    expect(free.content.buildings.find((row) => row.id === 'home_level_00')?.construction).toEqual([]);
  });

  it('names unknown entries in problems and leaves the content alone when none applied', () => {
    const resolved = resolveMapBalance(content, {
      weapons: [{ tribe: 'martian', weapon: 'fist' }],
      buildings: [
        { house: 'castle', construction: [{ good: 'silk', amount: 1 }] },
        { house: 'home_level_00', construction: [{ good: 'silk', amount: 1 }] },
      ],
    });
    expect(resolved.content).toBe(content);
    expect(resolved.problems.map((problem) => problem.code)).toEqual([
      'unknownTribe',
      'unknownBuilding',
      'unknownGood',
    ]);
  });

  it('is idempotent over its own output', () => {
    const balance = {
      personHitpoints: 6500,
      weapons: [{ tribe: 'viking', weapon: 'fist', damage: [{ armor: 0, value: 999 }] }],
      buildings: [{ house: 'home_level_00', hitpoints: 40000, construction: [{ good: 'wood', amount: 2 }] }],
    };
    const once = resolveMapBalance(content, balance);
    const twice = resolveMapBalance(once.content, balance);
    expect(twice.content).toEqual(once.content);
  });
});
