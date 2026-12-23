import { describe, expect, it } from 'vitest';
import { Monster } from '../../../../src/components/index.js';
import { World } from '../../../../src/ecs/world.js';
import { isFighter, isMonster, isSoldier } from '../../../../src/systems/readviews/index.js';
import { testContent } from '../../../fixtures/content.js';
import { beastOf, personOf } from './support.js';

const SOLDIER = 31;

describe('settler roles', () => {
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
