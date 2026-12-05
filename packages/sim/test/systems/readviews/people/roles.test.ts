import { describe, expect, it } from 'vitest';
import { Hero } from '../../../../src/components/index.js';
import { World } from '../../../../src/ecs/world.js';
import { isFighter, isHero, isMonster, isSoldier } from '../../../../src/systems/readviews/index.js';
import { testContent } from '../../../fixtures/content.js';
import { beastOf, personOf } from './support.js';

const CIVILIAN = 6;
const SOLDIER = 31;
const HERO_PROFESSION = 42;
/** The fixture's Hatchie. */
const HATSCHI = 4;

describe('settler roles', () => {
  it('reads soldier and fighter off the stored profession and hero off the Hero a hero holds', () => {
    const content = testContent();
    const world = new World();
    const civilian = personOf(world, CIVILIAN);
    const soldier = personOf(world, SOLDIER);
    const hero = personOf(world, HERO_PROFESSION);
    world.add(hero, Hero, { hero: HATSCHI });
    expect([civilian, soldier, hero].map((e) => isFighter(world, content, e))).toEqual([false, true, true]);
    expect([civilian, soldier, hero].map((e) => isSoldier(world, content, e))).toEqual([false, true, false]);
    expect([civilian, soldier, hero].map((e) => isHero(world, e))).toEqual([false, false, true]);
    expect(isFighter(world, content, world.create())).toBe(false);
  });

  it("names a person of a tribe without trades a monster, never a civilization's person or a beast", () => {
    const content = testContent();
    const monsterTribe = {
      typeId: 99,
      id: 'monster',
      atomicBindings: [],
      jobEnables: [],
      jobRequirements: [],
    };
    const withMonsters = { ...content, tribes: [...content.tribes, monsterTribe] };
    const world = new World();
    const monster = personOf(world, SOLDIER, monsterTribe.typeId);
    expect(isMonster(world, withMonsters, monster)).toBe(true);
    expect(isMonster(world, withMonsters, personOf(world, SOLDIER))).toBe(false);
    expect(isMonster(world, withMonsters, beastOf(world))).toBe(false);
  });
});
