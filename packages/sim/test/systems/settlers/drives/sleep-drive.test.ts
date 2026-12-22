import { describe, expect, it } from 'vitest';
import { Carrying, CurrentAtomic } from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { type Fixed, fx, ONE, Simulation } from '../../../../src/index.js';
import { NEED_DRAIN_UNITS_PER_TICK, needBar, plannerSystem } from '../../../../src/systems/index.js';
import { testContent } from '../../../fixtures/content.js';
import { ctxOf, grassMap, justAbove, NEED_DRIVE_THRESHOLD, needsSettlerAt } from '../../../fixtures/needs.js';
import { needsOf } from '../../../fixtures/settler.js';

/**
 * Unit + integration tests for the SLEEP DRIVE - the planner choosing a `sleep` atomic (id 8, the
 * original's sleep-slot) when a settler's fatigue crosses the threshold, bedding down on open ground
 * (stepping off a workplace doorstep first) and taking SLEEP_FATIGUE_RESTORE off fatigue on completion,
 * closing the NeedsSystem's rise→sleep→relief loop.
 *
 * The viking tribe binds sleep atomic 8 → "viking_sleep" (length 6); the sleep atomic id (8) is
 * pinned to the original `setatomic <job> 8 "..._sleep"` bindings; the drive threshold and the step-aside clearance
 * are approximations; what one sleep is worth comes from the clip's own rest pulses.
 */

/** The fixture sleep clip's length, and what its two `event <at> 1 +4000` pulses are worth outdoors,
 *  where a trade that goes home rests at half strength. */
const SLEEP_CLIP_TICKS = 6;
const SLEEP: Fixed = needBar(4000);
const DRAIN: Fixed = needBar(NEED_DRAIN_UNITS_PER_TICK);
// Just over the drive threshold - a settler this tired rests before any work.
const TIRED: Fixed = justAbove(NEED_DRIVE_THRESHOLD);

function settlerAt(sim: Simulation, x: number, y: number, fatigue: Fixed, hunger = fx.fromInt(0)): Entity {
  return needsSettlerAt(sim, x, y, { hunger, fatigue });
}

describe('sleepDrive - the planner choosing to sleep', () => {
  it('eats before sleeping when both needs are over the threshold (eat has priority)', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 1) });
    // Both hungry AND tired; the settler carries food so the eat drive resolves on the spot.
    const settler = settlerAt(sim, 0, 0, TIRED, TIRED);
    sim.world.add(settler, Carrying, { goodType: 3 /* food_simple */, amount: 1 });

    plannerSystem(sim.world, ctxOf(sim));

    const atomic = sim.world.get(settler, CurrentAtomic);
    expect(atomic.atomicId).toBe(10); // EAT - eat outranks sleep
    expect(atomic.effect.kind).toBe('eat');
  });
});

describe('sleep drive - closing the rise→sleep→relief loop through the real schedule', () => {
  it('a settler gets tired, sleeps, and a sleep comes off its fatigue bar', () => {
    const sim = new Simulation({ seed: 3, content: testContent(), map: grassMap(3, 1) });
    // Start the settler already near the threshold so it crosses within a short headless run.
    const settler = settlerAt(sim, 0, 0, NEED_DRIVE_THRESHOLD);

    let peakFatigue = needsOf(sim, settler).fatigue;
    let troughFatigue = peakFatigue;
    for (let i = 0; i < 200; i++) {
      sim.step();
      const f = needsOf(sim, settler).fatigue;
      if (f > peakFatigue) peakFatigue = f;
      if (f < troughFatigue) troughFatigue = f;
    }

    // The loop closed: fatigue rose to the threshold, the settler slept, and a sleep's worth came off
    // the bar, less the drain that keeps running through the clip's own ticks.
    const clipDrain = fx.mul(DRAIN, fx.fromInt(SLEEP_CLIP_TICKS));
    const oneSleepBelowPeak = fx.sub(peakFatigue, fx.sub(SLEEP, clipDrain));
    expect(troughFatigue).toBeLessThanOrEqual(oneSleepBelowPeak);
    expect(troughFatigue).toBeGreaterThan(fx.fromInt(0)); // one sleep is a partial refill, never a reset
    expect(peakFatigue).toBeLessThanOrEqual(ONE); // never breached the fatigueInRange ceiling
    expect(sim.checkInvariants()).toEqual([]);
  });
});
