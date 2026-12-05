import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  addPerson,
  Building,
  Hero,
  JobAssignment,
  Owner,
  Position,
  Residence,
  Settler,
} from '../../../../src/components/index.js';
import { fx, ONE } from '../../../../src/core/fixed.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation } from '../../../../src/index.js';
import {
  assignHouse,
  assignWorker,
  assignWorkerGroup,
  setJob,
} from '../../../../src/systems/orders/index.js';
import { standingHouse } from '../../../fixtures/buildings.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../../fixtures/content.js';
import { ctxOf } from '../../../fixtures/context.js';

/** A hero keeps his class for life: no player order posts him, re-trades him, mints one or houses him. */

const VIKING = 1;
const PLAYER = 0;
const CIVILIST = 6;
const CARPENTER = 2;
const HERO = 45; // `jobtypes.ini` hero_saber_HATSCHI, the job Hatchie is played as
const HERO_PROFESSION = 42; // `hero_unarmed`, the profession every hero holds
const HATSCHI = 4;
const UNARMED_HERO = 1;
const SAWMILL = 2;
const HOME = 3;

function content(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [{ typeId: 0, id: 'none' }],
      jobs: [
        { typeId: 0, id: 'idle' },
        { typeId: CARPENTER, id: 'carpenter' },
        { typeId: CIVILIST, id: 'civilian' },
        {
          typeId: HERO_PROFESSION,
          id: 'hero_unarmed',
          plays: { profession: HERO_PROFESSION, hero: UNARMED_HERO },
        },
        { typeId: HERO, id: 'hero_saber_hatschi', plays: { profession: HERO_PROFESSION, hero: HATSCHI } },
      ],
      heroes: [
        { typeId: UNARMED_HERO, id: 'unarmed', playedJob: HERO_PROFESSION },
        { typeId: HATSCHI, id: 'hatschi', playedJob: HERO },
      ],
      buildings: [
        { typeId: SAWMILL, id: 'sawmill', kind: 'workplace', workers: [{ jobType: CARPENTER, count: 1 }] },
        { typeId: HOME, id: 'home_level_00', kind: 'home', homeSize: 1 },
      ],
    }),
  );
}

function buildingAt(sim: Simulation, buildingType: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(5), y: fx.fromInt(0) });
  sim.world.add(e, Building, { ...standingHouse(sim.content, buildingType, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Owner, { player: PLAYER });
  return e;
}

function manAt(sim: Simulation, jobType: number): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player: PLAYER });
  return e;
}

/** Hatchie, as a spawn of him stands: the hero profession with his hero beside it. */
function heroAt(sim: Simulation): Entity {
  const e = manAt(sim, HERO_PROFESSION);
  sim.world.add(e, Hero, { hero: HATSCHI });
  return e;
}

describe('a hero takes no building', () => {
  it('refuses to post a hero to a workplace, alone or in a group', () => {
    const sim = new Simulation({ seed: 1, content: content() });
    const mill = buildingAt(sim, SAWMILL);
    const hero = heroAt(sim);

    assignWorker(sim.world, ctxOf(sim), {
      kind: 'assignWorker',
      entity: hero,
      building: mill,
      jobPriority: [CARPENTER],
    });
    assignWorkerGroup(sim.world, ctxOf(sim), {
      kind: 'assignWorkerGroup',
      building: mill,
      members: [{ entity: hero, jobPriority: [CARPENTER] }],
    });

    expect(sim.world.get(hero, Settler).jobType).toBe(HERO_PROFESSION);
    expect(sim.world.has(hero, JobAssignment)).toBe(false);
  });

  it('still posts an ordinary man the same order reaches', () => {
    const sim = new Simulation({ seed: 1, content: content() });
    const mill = buildingAt(sim, SAWMILL);
    const man = manAt(sim, CIVILIST);

    assignWorker(sim.world, ctxOf(sim), {
      kind: 'assignWorker',
      entity: man,
      building: mill,
      jobPriority: [CARPENTER],
    });

    expect(sim.world.get(man, JobAssignment).workplace).toBe(mill);
  });

  it('keeps a hero out of a profession change', () => {
    const sim = new Simulation({ seed: 1, content: content() });
    const hero = heroAt(sim);

    setJob(sim.world, ctxOf(sim), { kind: 'setJob', entity: hero, jobType: CARPENTER });

    expect(sim.world.get(hero, Settler).jobType).toBe(HERO_PROFESSION);
  });

  it('never makes a hero out of an ordinary man', () => {
    const sim = new Simulation({ seed: 1, content: content() });
    const man = manAt(sim, CIVILIST);

    setJob(sim.world, ctxOf(sim), { kind: 'setJob', entity: man, jobType: HERO });
    setJob(sim.world, ctxOf(sim), { kind: 'setJob', entity: man, jobType: HERO_PROFESSION });

    expect(sim.world.get(man, Settler).jobType).toBe(CIVILIST);
  });

  it('refuses to house a hero', () => {
    const sim = new Simulation({ seed: 1, content: content() });
    const home = buildingAt(sim, HOME);
    const hero = heroAt(sim);
    const man = manAt(sim, CIVILIST);

    assignHouse(sim.world, ctxOf(sim), { kind: 'assignHouse', entity: hero, house: home });
    assignHouse(sim.world, ctxOf(sim), { kind: 'assignHouse', entity: man, house: home });

    expect(sim.world.has(hero, Residence)).toBe(false);
    expect(sim.world.get(man, Residence).home).toBe(home);
  });
});
