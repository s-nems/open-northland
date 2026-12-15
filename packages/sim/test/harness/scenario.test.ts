import { describe, expect, it } from 'vitest';
import { components, fx, Simulation, scenario } from '../../src/index.js';
import { testContent } from '../fixtures/content.js';
import { grassNodeMap } from '../fixtures/terrain.js';

const WOODCUTTER = 1;
const VIKING = 1;
/** The fixture's bear - an animal tribe (it carries an `animaltypes` record). */
const BEAR = 10;
const BUILD_GUIDE = 43;

/**
 * INTEGRATION + GAME-LEVEL (e2e) examples. These run the whole deterministic sim headless via the
 * scenario harness - the layer an agent uses to self-validate game behavior without a screen.
 * These smoke tests prove the seed reaches state, invariant checking, and readable scenario failures;
 * mechanic-specific outcomes live beside their systems and in acceptance scenes. See docs/TESTING.md.
 */

describe('integration: seeded headless runs', () => {
  it('the seed reaches component state, not just the hashed RNG word', () => {
    // A settler's starting needs are rolled off the RNG (`NEED_INIT_SPREAD_UNITS`), so spawning
    // one is what makes a run consume the stream at all - a bare sim never draws, and `hashState` mixes
    // the RNG word in, so comparing seeds without a draw only ever compares the seeds themselves.
    const runWithSeed = (seed: number): Simulation => {
      const sim = new Simulation({ seed, content: testContent(), map: grassNodeMap(5, 1) });
      sim.enqueueSetup({ kind: 'spawnSettler', jobType: WOODCUTTER, x: 0, y: 0, tribe: VIKING });
      sim.run(50);
      return sim;
    };
    const a = runWithSeed(1);
    const b = runWithSeed(2);

    expect(a.rng.getState()).not.toBe(1); // the stream advanced: the sim really drew from it
    const needsOf = (sim: Simulation) => {
      const settler = sim.snapshot().entities.find((e) => e.components.Settler !== undefined);
      return settler?.components.SettlerNeeds as { hunger: number; fatigue: number } | undefined;
    };
    const [na, nb] = [needsOf(a), needsOf(b)];
    expect(na).toBeDefined();
    expect(nb).toBeDefined();
    expect([na?.hunger, na?.fatigue]).not.toEqual([nb?.hunger, nb?.fatigue]);
  });
});

describe('e2e game-level: scenario harness', () => {
  it('core invariants hold every tick of a 1000-tick run', () => {
    const result = scenario(testContent(), { seed: 42 }).run(1000, { checkInvariantsEachTick: true });
    expect(result.invariantViolations).toEqual([]);
    result.assertOk();
  });

  it('the personhood invariant names a settler minted without deciding person-or-wildlife', () => {
    // Both directions of the mismatch the two constructors exist to prevent: a viking with no `Person`
    // (which would silently drop out of every human system) and a bear carrying one.
    const sim = new Simulation({ seed: 1, content: testContent() });
    const stray = sim.world.create();
    components.addSettler(sim.world, stray, {
      tribe: VIKING,
      jobType: null,
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
    });
    sim.world.add(stray, components.SettlerProgress, { experience: new Map() });
    const bear = sim.world.create();
    components.addPerson(sim.world, bear, {
      tribe: BEAR,
      jobType: null,
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
    });

    expect(sim.checkInvariants()).toEqual([
      `entity ${stray}: tribe ${VIKING} lacks Person`,
      `entity ${bear}: tribe ${BEAR} has Person`,
    ]);
  });

  it('the hero invariant names a hero profession without its hero and a hero of another profession', () => {
    const HERO_PROFESSION = 42;
    const HATSCHI = 4;
    const UNKNOWN_HERO = 9;
    const sim = new Simulation({ seed: 1, content: testContent() });
    const person = (jobType: number) => {
      const e = sim.world.create();
      components.addPerson(sim.world, e, {
        tribe: VIKING,
        jobType,
        hunger: fx.fromInt(0),
        fatigue: fx.fromInt(0),
        piety: fx.fromInt(0),
        enjoyment: fx.fromInt(0),
      });
      return e;
    };
    const bare = person(HERO_PROFESSION);
    const woodcutter = person(WOODCUTTER);
    sim.world.add(woodcutter, components.Hero, { hero: HATSCHI });
    const stranger = person(HERO_PROFESSION);
    sim.world.add(stranger, components.Hero, { hero: UNKNOWN_HERO });
    sim.world.add(person(HERO_PROFESSION), components.Hero, { hero: HATSCHI });

    expect(sim.checkInvariants()).toEqual([
      `entity ${bare}: job ${HERO_PROFESSION} lacks a Hero`,
      `entity ${woodcutter}: job ${WOODCUTTER} holds a Hero`,
      `entity ${stranger}: hero ${UNKNOWN_HERO} names no hero the content plays`,
    ]);
  });

  it('the monster invariant names a monster tribe without a species, a monster with a job and a species not its own', () => {
    const MONSTER_TRIBE = 16;
    const SPECIES = 1;
    const UNKNOWN_SPECIES = 9;
    const SOLDIER = 31;
    const sim = new Simulation({ seed: 1, content: testContent() });
    const person = (tribe: number, jobType: number | null, species?: number) => {
      const e = sim.world.create();
      components.addPerson(sim.world, e, {
        tribe,
        jobType,
        hunger: fx.fromInt(0),
        fatigue: fx.fromInt(0),
        piety: fx.fromInt(0),
        enjoyment: fx.fromInt(0),
      });
      if (species !== undefined) sim.world.add(e, components.Monster, { species });
      return e;
    };
    const bare = person(MONSTER_TRIBE, null);
    const viking = person(VIKING, null, SPECIES);
    const soldier = person(MONSTER_TRIBE, SOLDIER, SPECIES);
    const stranger = person(MONSTER_TRIBE, null, UNKNOWN_SPECIES);
    person(MONSTER_TRIBE, null, SPECIES);

    expect(sim.checkInvariants()).toEqual([
      `entity ${bare}: tribe ${MONSTER_TRIBE} lacks a Monster`,
      `entity ${viking}: tribe ${VIKING} holds a Monster`,
      `entity ${soldier}: monster of species ${SPECIES} holds job ${SOLDIER}`,
      `entity ${stranger}: species ${UNKNOWN_SPECIES} is no species of tribe ${MONSTER_TRIBE}`,
    ]);
  });

  it('the stage and sex invariant names them beside a profession that does not fold them', () => {
    const HERO_PROFESSION = 42;
    const HATSCHI = 4;
    const sim = new Simulation({ seed: 1, content: testContent() });
    const person = (jobType: number | null) => {
      const e = sim.world.create();
      components.addPerson(sim.world, e, {
        tribe: VIKING,
        jobType,
        hunger: fx.fromInt(0),
        fatigue: fx.fromInt(0),
        piety: fx.fromInt(0),
        enjoyment: fx.fromInt(0),
      });
      return e;
    };
    const child = person(WOODCUTTER);
    sim.world.add(child, components.Age, { ticks: 0, asOf: null, stage: 'child' });
    const woman = person(null);
    sim.world.add(woman, components.Female, { female: true });
    const hero = person(HERO_PROFESSION);
    sim.world.add(hero, components.Hero, { hero: HATSCHI });
    sim.world.add(hero, components.Female, { female: true });

    expect(sim.checkInvariants()).toEqual([
      `entity ${child}: job ${WOODCUTTER} holds a stage`,
      `entity ${woman}: job null holds the female sex`,
      `entity ${hero}: job ${HERO_PROFESSION} holds the female sex`,
    ]);
  });

  it('the membership invariant names a hero, a monster and an animal of a seat', () => {
    const HERO_PROFESSION = 42;
    const HATSCHI = 4;
    const MONSTER_TRIBE = 16;
    const SPECIES = 1;
    const sim = new Simulation({ seed: 1, content: testContent() });
    const seated = (tribe: number, jobType: number | null) => {
      const e = sim.world.create();
      const state = {
        tribe,
        jobType,
        membership: 'seat' as const,
        hunger: fx.fromInt(0),
        fatigue: fx.fromInt(0),
        piety: fx.fromInt(0),
        enjoyment: fx.fromInt(0),
      };
      if (tribe === BEAR) {
        components.addSettler(sim.world, e, state);
        sim.world.add(e, components.SettlerProgress, { experience: new Map() });
      } else components.addPerson(sim.world, e, state);
      return e;
    };
    const hero = seated(VIKING, HERO_PROFESSION);
    sim.world.add(hero, components.Hero, { hero: HATSCHI });
    const monster = seated(MONSTER_TRIBE, null);
    sim.world.add(monster, components.Monster, { species: SPECIES });
    const animal = seated(BEAR, null);
    seated(VIKING, WOODCUTTER);

    expect(sim.checkInvariants()).toEqual([
      `entity ${hero}: a hero of its seat's people`,
      `entity ${monster}: a monster of its seat's people`,
      `entity ${animal}: an animal of its seat's people`,
    ]);
  });

  it('the split-halves invariant names a half left without its partner', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const walker = sim.world.create();
    sim.world.add(walker, components.PathFollow, { index: 0, legElapsed: 0, legCost: 0 });
    const clock = sim.world.create();
    sim.world.add(clock, components.AtomicClock, { pendingElapsed: 0 });

    expect(sim.checkInvariants()).toEqual([
      `entity ${walker}: PathFollow without a PathRoute`,
      `entity ${clock}: AtomicClock without a CurrentAtomic`,
    ]);
  });

  it('the standing-atomic invariant names an action played along a walk', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const walker = sim.world.create();
    sim.world.add(walker, components.PathRoute, { width: 0, nodes: [] });
    sim.world.add(walker, components.PathFollow, { index: 0, legElapsed: 0, legCost: 0 });
    components.addCurrentAtomic(sim.world, walker, {
      atomicId: BUILD_GUIDE,
      duration: 1,
      effect: { kind: 'idle' },
      targetEntity: null,
      targetTile: null,
    });

    expect(sim.checkInvariants()).toEqual([
      `entity ${walker}: atomic ${BUILD_GUIDE} runs while following a path`,
    ]);
  });

  it('scenario.expect reports a readable failure', () => {
    const result = scenario(testContent())
      .run(10)
      .expect('impossible: 5 < 0', () => 5 < 0);
    expect(result.failures).toContain('expectation failed: impossible: 5 < 0');
  });

  it('scenario.expect works when destructured off the result (closes over the run, not `this`)', () => {
    const result = scenario(testContent()).run(2);
    const { expect: expectOn } = result;
    expectOn('sim reached tick 2', (sim) => sim.tick === 2);
    result.assertOk();
  });
});
