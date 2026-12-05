import { describe, expect, it } from 'vitest';
import { Hero, Monster } from '../../../../src/components/index.js';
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

  it('names a monster by the species it holds, and makes it a fighter and a soldier when the species fights', () => {
    const content = testContent();
    const world = new World();
    const species = content.species[0];
    if (species === undefined) throw new Error('the fixture names no species');
    const monster = personOf(world, null, species.tribe);
    world.add(monster, Monster, { species: species.typeId });
    expect(isMonster(world, monster)).toBe(true);
    expect(isMonster(world, personOf(world, SOLDIER))).toBe(false);
    expect(isMonster(world, beastOf(world))).toBe(false);
    expect([isFighter(world, content, monster), isSoldier(world, content, monster)]).toEqual([true, true]);
    const harmless = { ...content, species: [{ ...species, fights: false }] };
    expect([isFighter(world, harmless, monster), isSoldier(world, harmless, monster)]).toEqual([
      false,
      false,
    ]);
  });
});
