import { readFileSync } from 'node:fs';
import { parseGeneratedContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { ContentIr } from '../../src/ir/rows.js';
import { resolveMapBalance } from '../../src/map-balance/resolve.js';

const ir = JSON.parse(readFileSync('content/ir.json', 'utf8')) as ContentIr;
const content = parseGeneratedContentSet(ir);
if (content === null) throw new Error('content/ir.json is not a content set');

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
