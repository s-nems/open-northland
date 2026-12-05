import type { Membership } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Female, Settler } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { Simulation } from '../../../src/index.js';
import { spawnSettler } from '../../../src/systems/spawn/index.js';
import { spawnNewborn } from '../../../src/systems/spawn/newborn.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

/** A person is of his seat's people or pinned to the people he was made as: the spawn writes it, a hero
 *  and a monster are pinned whatever it says, and a newborn is of his mother's. */

const VIKING = 1;
const P0 = 0;
const IDLE = 0;
const JOB_CIVILIAN = 6;
/** The fixture's hero profession and Hatchie, the hero a spawn names beside it. */
const JOB_HERO = 42;
const HATSCHI = 4;
/** The fixture's monster tribe and its one species. */
const MONSTER_TRIBE = 16;
const MONSTER_SPECIES = 1;

const sim = () => new Simulation({ seed: 3, content: testContent(), map: grassNodeMap(8, 8) });

function spawn(
  s: Simulation,
  fields: { jobType: number; tribe: number; membership?: Membership; hero?: number; species?: number },
): Entity {
  const e = spawnSettler(s.world, ctxOf(s), { kind: 'spawnSettler', x: 2, y: 2, owner: P0, ...fields });
  if (e === null) throw new Error('the spawn was refused');
  return e;
}

const membership = (s: Simulation, e: Entity) => s.world.get(e, Settler).membership;

describe("a person's membership", () => {
  it('holds what the spawn says, pinned when it says nothing, and pins a hero and a monster', () => {
    const s = sim();
    expect(membership(s, spawn(s, { jobType: JOB_CIVILIAN, tribe: VIKING, membership: 'seat' }))).toBe(
      'seat',
    );
    expect(
      membership(s, spawn(s, { jobType: JOB_CIVILIAN, tribe: VIKING, membership: 'pinned' })),
    ).toBeUndefined();
    expect(membership(s, spawn(s, { jobType: JOB_CIVILIAN, tribe: VIKING }))).toBeUndefined();
    const hero = spawn(s, { jobType: JOB_HERO, hero: HATSCHI, tribe: VIKING, membership: 'seat' });
    const monster = spawn(s, {
      jobType: IDLE,
      species: MONSTER_SPECIES,
      tribe: MONSTER_TRIBE,
      membership: 'seat',
    });
    expect([membership(s, hero), membership(s, monster)]).toEqual([undefined, undefined]);
  });

  it("gives a newborn his mother's", () => {
    const s = sim();
    for (const [made, born] of [
      ['seat', 'seat'],
      ['pinned', undefined],
    ] as const) {
      const mother = spawn(s, { jobType: JOB_CIVILIAN, tribe: VIKING, membership: made });
      s.world.add(mother, Female, { female: true });
      const baby = spawnNewborn(s.world, s.content, mother, s.world.create(), 'male', s.names, s.tick);
      expect(membership(s, baby)).toBe(born);
    }
  });
});
