import { type ContentSet, MISSION_BEHAVIOUR, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Age,
  addPerson,
  Health,
  Position,
  Residence,
  Settler,
  setCustomRules,
  setMissionBehaviour,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { fx, Simulation } from '../../../src/index.js';
import {
  ADULT_AGE_TICKS,
  BABY_FEMALE,
  BABY_MALE,
  CHILD_AGE_TICKS,
  CHILD_FEMALE,
  CHILD_MALE,
  CIVILIST_JOB,
  growthSystem,
  HUMAN_HITPOINTS,
  isNonWorkingAge,
  WOMAN_JOB,
} from '../../../src/systems/index.js';
import { stageAgeTicks } from '../../../src/systems/lifecycle/ageclass.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { nextTickCtxOf } from '../../fixtures/context.js';

/**
 * GrowthSystem - a settler born young ({@link Age}-bearing) matures baby → child → adult over
 * two measured stages ({@link CHILD_AGE_TICKS}, {@link ADULT_AGE_TICKS}), sex preserved (a boy grows into a civilian, a girl into
 * the adult woman role), losing its Age component and its childhood home once grown. Adults never carry an Age, so
 * the system is a no-op for them (the goldens stay untouched).
 */

const VIKING = 1;
/** A childhood twice as long as the standard one, which the lobby offers. */
const DOUBLE_CHILDHOOD_PCT = 200;
/** A childhood three quarters as long, which the lobby offers. */
const THREE_QUARTER_CHILDHOOD_PCT = 75;
/** Ticks of play before a script rewrites a child's age. */
const SCRIPT_AGE_CHANGE_AT = 50;
function growthContent(): ContentSet {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [{ typeId: 0, id: 'none' }],
      jobs: [{ typeId: 0, id: 'idle' }],
      buildings: [{ typeId: 2, id: 'home_small', kind: 'home', homeSize: 3 }],
      // The one `jobEnables` edge keeps the tribe playable rather than wildlife (`isAnimalTribe`), which
      // decides whether its settlers live a needs life under the full schedule.
      tribes: [
        {
          typeId: VIKING,
          id: 'viking',
          jobEnables: [{ jobType: 0, kind: 'job', targetId: 0 }],
        },
      ],
    }),
  );
}

/** Add a settler in a given non-working age class WITH an Age component at `ticks`, on the pool a birth
 *  stamps. */
function bornSettler(sim: Simulation, jobType: number, ticks: number): Entity {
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
  sim.world.add(e, Age, { ticks, asOf: null });
  sim.world.add(e, Health, { hitpoints: HUMAN_HITPOINTS, max: HUMAN_HITPOINTS });
  return e;
}

function run(sim: Simulation, n: number): void {
  for (let i = 0; i < n; i++) growthSystem(sim.world, nextTickCtxOf(sim));
}

/** Drop a settler to `hitpoints` - what a sword blow or a starvation bite leaves behind. */
function wound(sim: Simulation, e: Entity, hitpoints: number): void {
  sim.world.mut(e, Health).hitpoints = hitpoints;
}

describe('GrowthSystem - non-working settlers mature into workers', () => {
  it('a baby becomes a child of the same sex at CHILD_AGE_TICKS', () => {
    const sim = new Simulation({ seed: 1, content: growthContent() });
    const she = bornSettler(sim, BABY_FEMALE, 0);
    const he = bornSettler(sim, BABY_MALE, 0);

    run(sim, CHILD_AGE_TICKS - 1); // one short of the boundary: still babies
    expect(sim.world.get(she, Settler).jobType).toBe(BABY_FEMALE);
    expect(sim.world.get(he, Settler).jobType).toBe(BABY_MALE);

    run(sim, 1); // crosses CHILD_AGE_TICKS: baby → child, sex preserved
    expect(sim.world.get(she, Settler).jobType).toBe(CHILD_FEMALE);
    expect(sim.world.get(he, Settler).jobType).toBe(CHILD_MALE);
    expect(sim.world.has(she, Age)).toBe(true); // a child is still a non-working age
    expect(isNonWorkingAge(sim.world.get(she, Settler).jobType)).toBe(true);
  });

  it('a child grows up at ADULT_AGE_TICKS, losing Age and its home - a boy a civilian, a girl a woman', () => {
    const sim = new Simulation({ seed: 1, content: growthContent() });
    const she = bornSettler(sim, BABY_FEMALE, 0);
    const he = bornSettler(sim, BABY_MALE, 0);
    const home = 999 as Entity; // any id - graduation must drop the binding regardless
    sim.world.add(she, Residence, { home, since: 0 });
    sim.world.add(he, Residence, { home, since: 0 });

    run(sim, ADULT_AGE_TICKS - 1); // one short of adulthood: children
    expect(sim.world.get(she, Settler).jobType).toBe(CHILD_FEMALE);
    expect(sim.world.has(she, Age)).toBe(true);
    expect(sim.world.has(she, Residence)).toBe(true); // a minor lives with its parents

    run(sim, 1); // crosses ADULT_AGE_TICKS: child → adult
    expect(sim.world.get(he, Settler).jobType).toBe(CIVILIST_JOB); // a grown boy is a civilian
    expect(sim.world.get(she, Settler).jobType).toBe(WOMAN_JOB); // the adult woman role
    expect(sim.world.has(she, Age)).toBe(false); // grown - no age bookkeeping
    expect(sim.world.has(he, Age)).toBe(false);
    expect(sim.world.has(she, Residence)).toBe(false); // moved out - its family slot frees
    expect(sim.world.has(he, Residence)).toBe(false);
  });

  it.each([
    [THREE_QUARTER_CHILDHOOD_PCT, stageAgeTicks(CHILD_AGE_TICKS, THREE_QUARTER_CHILDHOOD_PCT)],
    [DOUBLE_CHILDHOOD_PCT, 2 * CHILD_AGE_TICKS],
  ])('moves both stage lines by the growing-up rule at %i percent', (pct, childLine) => {
    const adultLine = stageAgeTicks(ADULT_AGE_TICKS, pct);
    const sim = new Simulation({ seed: 1, content: growthContent() });
    setCustomRules(sim.world, { childGrowthPct: pct });
    const he = bornSettler(sim, BABY_MALE, 0);

    run(sim, childLine - 1);
    expect(sim.world.get(he, Settler).jobType).toBe(BABY_MALE);
    run(sim, 1);
    expect(sim.world.get(he, Settler).jobType).toBe(CHILD_MALE);
    run(sim, adultLine - childLine - 1);
    expect(sim.world.get(he, Settler).jobType).toBe(CHILD_MALE);
    run(sim, 1);
    expect(sim.world.get(he, Settler).jobType).toBe(CIVILIST_JOB);
  });

  it('rounds a stage line the growing-up rule moves to the nearest whole tick', () => {
    // 1441 and 2881 ticks at three quarters are 1080.75 and 2160.75.
    expect(stageAgeTicks(CHILD_AGE_TICKS, THREE_QUARTER_CHILDHOOD_PCT)).toBe(1081);
    expect(stageAgeTicks(ADULT_AGE_TICKS, THREE_QUARTER_CHILDHOOD_PCT)).toBe(2161);
    expect(stageAgeTicks(ADULT_AGE_TICKS, DOUBLE_CHILDHOOD_PCT)).toBe(2 * ADULT_AGE_TICKS);
  });

  it('announces each graduation once, so the HUD can note a child reaching adulthood', () => {
    const sim = new Simulation({ seed: 1, content: growthContent() });
    const she = bornSettler(sim, BABY_FEMALE, 0);
    const he = bornSettler(sim, BABY_MALE, 0);

    run(sim, ADULT_AGE_TICKS - 1);
    expect(sim.events.current().filter((ev) => ev.kind === 'settlerGrewUp')).toEqual([]);

    run(sim, 1);
    expect(sim.events.current().filter((ev) => ev.kind === 'settlerGrewUp')).toEqual([
      { kind: 'settlerGrewUp', entity: she },
      { kind: 'settlerGrewUp', entity: he },
    ]);

    run(sim, 1); // grown settlers carry no Age, so nothing repeats
    expect(sim.events.current().filter((ev) => ev.kind === 'settlerGrewUp')).toHaveLength(2);
  });

  it('keeps its health across growing up: every person carries the same pool', () => {
    const sim = new Simulation({ seed: 1, content: growthContent() });
    const he = bornSettler(sim, BABY_MALE, 0);
    wound(sim, he, HUMAN_HITPOINTS / 2);

    run(sim, ADULT_AGE_TICKS);
    expect(sim.world.get(he, Settler).jobType).toBe(CIVILIST_JOB);
    expect(sim.world.get(he, Health)).toEqual({ hitpoints: HUMAN_HITPOINTS / 2, max: HUMAN_HITPOINTS });
  });

  it('does not touch an adult settler (no Age component)', () => {
    const sim = new Simulation({ seed: 1, content: growthContent() });
    const adult = sim.world.create();
    sim.world.add(adult, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
    addPerson(sim.world, adult, {
      tribe: VIKING,
      jobType: 6, // an adult trade (civilian)
      hunger: fx.fromInt(0),
      fatigue: fx.fromInt(0),
      piety: fx.fromInt(0),
      enjoyment: fx.fromInt(0),
    });

    run(sim, ADULT_AGE_TICKS * 2);
    expect(sim.world.get(adult, Settler).jobType).toBe(6); // unchanged
    expect(sim.world.has(adult, Age)).toBe(false);
  });

  it('holds an ageless child at its age, and resumes from there once the bit clears', () => {
    const sim = new Simulation({ seed: 1, content: growthContent() });
    const boy = bornSettler(sim, CHILD_MALE, CHILD_AGE_TICKS);
    setMissionBehaviour(sim.world, boy, MISSION_BEHAVIOUR.AGELESS, true);
    sim.run(ADULT_AGE_TICKS);
    expect(sim.world.get(boy, Settler).jobType).toBe(CHILD_MALE);
    expect(sim.world.get(boy, Age)).toEqual({ ticks: CHILD_AGE_TICKS, asOf: null });

    run(sim, 10);
    setMissionBehaviour(sim.world, boy, MISSION_BEHAVIOUR.AGELESS, false);
    sim.run(ADULT_AGE_TICKS - CHILD_AGE_TICKS - 1);
    expect(sim.world.get(boy, Settler).jobType).toBe(CHILD_MALE);
    sim.run(1);
    expect(sim.world.get(boy, Settler).jobType).toBe(CIVILIST_JOB);
  });

  it('counts on from an age a script writes mid-childhood', () => {
    const sim = new Simulation({ seed: 1, content: growthContent() });
    const girl = bornSettler(sim, CHILD_FEMALE, CHILD_AGE_TICKS);
    run(sim, SCRIPT_AGE_CHANGE_AT);
    sim.world.add(girl, Age, { ticks: ADULT_AGE_TICKS - 2, asOf: null });
    run(sim, 1);
    expect(sim.world.get(girl, Settler).jobType).toBe(CHILD_FEMALE);
    run(sim, 1);
    expect(sim.world.get(girl, Settler).jobType).toBe(WOMAN_JOB);
  });

  it('stops an anchored age where the ageless bit finds it', () => {
    const sim = new Simulation({ seed: 1, content: growthContent() });
    const girl = bornSettler(sim, CHILD_FEMALE, CHILD_AGE_TICKS);
    sim.run(100);
    setMissionBehaviour(sim.world, girl, MISSION_BEHAVIOUR.AGELESS, true);
    sim.run(ADULT_AGE_TICKS);
    expect(sim.world.get(girl, Settler).jobType).toBe(CHILD_FEMALE);
    expect(sim.world.get(girl, Age)).toEqual({ ticks: CHILD_AGE_TICKS + 100, asOf: null });
  });
});
