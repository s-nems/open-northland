import { describe, expect, it } from 'vitest';
import {
  Position,
  Rider,
  SettlerNeeds,
  STANDARD_RULE_PCT,
  setCustomRules,
  setSettlerJob,
} from '../../../src/components/index.js';
import { fx, ONE, Simulation } from '../../../src/index.js';
import {
  applyNeedUnits,
  mutNeeds,
  NEED_BAND_THRESHOLDS,
  NEED_DRAIN_UNITS_PER_TICK,
  NEED_DRIVE_THRESHOLD,
  NEED_SATED_THRESHOLD,
  needBar,
  needLevel,
  needsSystem,
} from '../../../src/systems/index.js';
import { drainReachesBand, nextBandTick } from '../../../src/systems/lifecycle/needs/levels.js';
import { testContent } from '../../fixtures/content.js';
import { fixtureTick, nextTickCtxOf } from '../../fixtures/context.js';
import { needsOf, settlerAt } from '../../fixtures/settler.js';

// Needs are stored as a level at a tick and derived on read; these cases pin the derived bar where a
// write or a drain change lands between the stored tick and the read.

const WOODCUTTER = 1;
/** A soldier trade (jobtypes.ini soldiers 31..41): hunger and fatigue drain, company does not. */
const SOLDIER = 31;
/** A stretch of passes far short of any band threshold. */
const DRAINED_TICKS = 50;
/** Far past any bar's full drain. */
const LONG_AFTER_TICKS = 100_000;
/** A meal's reserve units, the data's own sign: positive serves a bar. */
const MEAL_UNITS = 4000;

/** What one pass adds to a draining bar. */
const RISE_PER_TICK = needBar(NEED_DRAIN_UNITS_PER_TICK);
const drainedBy = (ticks: number) => fx.mul(RISE_PER_TICK, fx.fromInt(ticks));

function drain(sim: Simulation, ticks: number): void {
  for (let i = 0; i < ticks; i++) needsSystem(sim.world, nextTickCtxOf(sim));
}

describe('needs stored as level-at-tick', () => {
  it('drains on from a meal written between passes', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = settlerAt(sim, { jobType: WOODCUTTER });
    drain(sim, DRAINED_TICKS);
    const needs = mutNeeds(sim.world, e, fixtureTick(sim));
    needs.hunger = applyNeedUnits(needs.hunger, MEAL_UNITS);
    const served = needsOf(sim, e).hunger;
    drain(sim, DRAINED_TICKS);
    expect(needsOf(sim, e).hunger).toBe(fx.add(served, drainedBy(DRAINED_TICKS)));
  });

  it('holds the company bar from the tick a civilian becomes a soldier, still draining hunger', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = settlerAt(sim, { jobType: WOODCUTTER });
    drain(sim, DRAINED_TICKS);
    const before = needsOf(sim, e);
    setSettlerJob(sim.world, e, SOLDIER);
    drain(sim, DRAINED_TICKS);
    expect(needsOf(sim, e).enjoyment).toBe(before.enjoyment);
    expect(needsOf(sim, e).hunger).toBe(fx.add(before.hunger, drainedBy(DRAINED_TICKS)));
  });

  it('reads a bar unchanged before its stored tick and pinned at ONE after', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = settlerAt(sim, { jobType: WOODCUTTER, needs: { hunger: fx.sub(ONE, needBar(1)) } });
    needsSystem(sim.world, nextTickCtxOf(sim));
    const stored = sim.world.get(e, SettlerNeeds);
    expect(needLevel(stored, 'hunger', stored.asOf - 1)).toBe(stored.hunger);
    expect(needLevel(stored, 'hunger', stored.asOf + LONG_AFTER_TICKS)).toBe(ONE);
  });

  it('holds a draining settler’s bars aboard a cart and drains them again once it steps off', () => {
    const sim = new Simulation({ seed: 1, content: testContent() });
    const e = settlerAt(sim, { jobType: WOODCUTTER, position: { x: fx.fromInt(0), y: fx.fromInt(0) } });
    for (let i = 0; i < DRAINED_TICKS; i++) needsSystem(sim.world, nextTickCtxOf(sim));
    const held = needsOf(sim, e);
    // Aboard and off the map, on a vehicle that is no ship.
    sim.world.remove(e, Position);
    sim.world.add(e, Rider, { vehicle: sim.world.create(), boarding: false, leaving: null });
    for (let i = 0; i < DRAINED_TICKS; i++) needsSystem(sim.world, nextTickCtxOf(sim));
    expect(needsOf(sim, e)).toEqual(held);
    sim.world.remove(e, Rider);
    sim.world.add(e, Position, { x: fx.fromInt(0), y: fx.fromInt(0) });
    needsSystem(sim.world, nextTickCtxOf(sim));
    expect(needsOf(sim, e).hunger).toBe(fx.add(held.hunger, RISE_PER_TICK));
  });
});

/** Needs rates off the standard, in percent: the lowest, one between and the highest. */
const OFF_STANDARD_RATES = [10, 150, 300] as const;
/** A span long enough that the rise's truncation is a small share of it. */
const RATE_SPAN_TICKS = 1200;
/** The pass a mid-run rebase lands on: odd, so a slow rate holds a fraction of a pass there. */
const REBASE_AFTER_TICKS = 37;
/** Reserve units a bar starts short of its band: more than the fastest rate's first pass. */
const BAND_GAP_UNITS = 5;
/** Enough passes at the slowest rate to carry both bars below across their next band. */
const BAND_SPAN_TICKS = 400;

function simAtRate(pct: number): Simulation {
  const sim = new Simulation({ seed: 1, content: testContent() });
  setCustomRules(sim.world, { needsRatePct: pct });
  return sim;
}

describe('needs rate rule', () => {
  it('leaves the stored bars as the standard game writes them at the standard rate', () => {
    const sim = simAtRate(STANDARD_RULE_PCT);
    const e = settlerAt(sim, { jobType: WOODCUTTER });
    drain(sim, DRAINED_TICKS);
    expect(sim.world.get(e, SettlerNeeds).drainPct).toBeUndefined();
    expect(needsOf(sim, e).hunger).toBe(drainedBy(DRAINED_TICKS));
  });

  it.each(OFF_STANDARD_RATES)('drains the bars at %i percent of the standard rise', (pct) => {
    const sim = simAtRate(pct);
    const e = settlerAt(sim, { jobType: WOODCUTTER });
    drain(sim, RATE_SPAN_TICKS);
    const exact = (drainedBy(RATE_SPAN_TICKS) * pct) / STANDARD_RULE_PCT;
    expect(Math.abs(needsOf(sim, e).hunger - exact)).toBeLessThanOrEqual(1);
    expect(needsOf(sim, e).enjoyment).toBe(needsOf(sim, e).hunger);
  });

  it.each(OFF_STANDARD_RATES)(
    'at %i percent crosses each band on the tick the wake names, through a rebase',
    (pct) => {
      const sim = simAtRate(pct);
      const e = settlerAt(sim, {
        jobType: WOODCUTTER,
        needs: {
          hunger: fx.sub(NEED_SATED_THRESHOLD, needBar(BAND_GAP_UNITS)),
          fatigue: fx.sub(NEED_DRIVE_THRESHOLD, needBar(3 * BAND_GAP_UNITS)),
        },
      });
      needsSystem(sim.world, nextTickCtxOf(sim));
      const unrebased = structuredClone(sim.world.get(e, SettlerNeeds));
      let crossings = 0;
      for (let i = 0; i < BAND_SPAN_TICKS; i++) {
        const tick = fixtureTick(sim) + 1;
        if (i === REBASE_AFTER_TICKS) mutNeeds(sim.world, e, tick - 1);
        const stored = sim.world.get(e, SettlerNeeds);
        const crosses = ['hunger', 'fatigue'].some((need) =>
          NEED_BAND_THRESHOLDS.some(
            (band) =>
              needLevel(unrebased, need as 'hunger', tick - 1) < band &&
              needLevel(unrebased, need as 'hunger', tick) >= band,
          ),
        );
        expect(drainReachesBand(stored, tick)).toBe(crosses);
        expect(nextBandTick(stored, tick) === tick).toBe(crosses);
        if (crosses) crossings++;
        needsSystem(sim.world, nextTickCtxOf(sim));
        expect(needLevel(sim.world.get(e, SettlerNeeds), 'hunger', tick)).toBe(
          needLevel(unrebased, 'hunger', tick),
        );
        expect(sim.world.verifyCaches()).toEqual([]);
      }
      expect(crossings).toBeGreaterThanOrEqual(2);
    },
  );
});
