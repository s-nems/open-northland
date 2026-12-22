import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  ActionPace,
  AnimalRunning,
  addWildlife,
  Carrying,
  Engagement,
  Frightened,
  MissionBehaviour,
  MoveSpeed,
  MoveStepPeriod,
  PathFollow,
  Position,
} from '../../../../src/components/index.js';
import { ZERO } from '../../../../src/core/fixed.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { fx, ONE, Simulation } from '../../../../src/index.js';
import { HALF_COLUMN, worldDistance } from '../../../../src/nav/world-metric.js';
import { movementSystem } from '../../../../src/systems/movement/system.js';
import { testContent } from '../../../fixtures/content.js';
import { nextTickCtxOf } from '../../../fixtures/context.js';

import { followerAt, grassMap, LAND_STEP_TICKS, ticksToArrive } from './support.js';

/** The per-tick world advance recorded over a walk. */
function paceTrace(sim: Simulation, e: Entity): number[] {
  const trace: number[] = [];
  let prev = { ...sim.world.get(e, Position) };
  let guard = 0;
  while (sim.world.has(e, PathFollow)) {
    sim.step();
    const cur = sim.world.get(e, Position);
    trace.push(worldDistance(prev.x, prev.y, cur.x, cur.y));
    prev = { x: cur.x, y: cur.y };
    if (++guard > 400) throw new Error('path never completed');
  }
  return trace;
}

describe('movementSystem - constant pace: no ramp, corner loss or brake', () => {
  it('advances the same share every tick of a straight run, corner and last leg included', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 8) });
    // East two steps, then the half-row edge down (the original's SE step, a quarter column sideways
    // under the stagger): a real heading change at (1,0), and a final leg.
    const e = followerAt(sim, 0, 0, [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 0.5 },
    ]);
    const trace = paceTrace(sim, e);
    expect(trace).toHaveLength(3 * LAND_STEP_TICKS);
    const column = fx.div(HALF_COLUMN, fx.fromInt(LAND_STEP_TICKS));
    // The E/W legs: every tick within a couple of ulps of the exact eighth (the equal-share division
    // truncates each tick and the last tick lands the remainder).
    for (const d of trace.slice(0, 2 * LAND_STEP_TICKS)) expect(Math.abs(d - column)).toBeLessThanOrEqual(2);
    // The half-row leg paces likewise by its own world length (within the isqrt's per-tick rounding,
    // under one percent): no corner loss at (1,0).
    const legLength = worldDistance(fx.fromInt(1), fx.fromInt(0), fx.fromInt(1), fx.fromFloat(0.5));
    const row = fx.div(legLength, fx.fromInt(LAND_STEP_TICKS));
    for (const d of trace.slice(2 * LAND_STEP_TICKS))
      expect(Math.abs(d - row)).toBeLessThanOrEqual(row / 100);
  });

  it('fixes a leg cost when the leg starts: a good picked up mid-leg slows the NEXT step', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const e = followerAt(sim, 0, 0, [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 1, y: 0 },
    ]);
    sim.step();
    sim.world.add(e, Carrying, { goodType: 1, amount: 1 });
    expect(sim.world.get(e, PathFollow).legCost).toBe(LAND_STEP_TICKS);
    while (sim.world.get(e, PathFollow).index < 2) sim.step();
    sim.step();
    expect(sim.world.get(e, PathFollow).legCost).toBe(LAND_STEP_TICKS + 1); // the carrying tick
  });

  it('the script pace bits are exact: slow doubles a step, fast takes two ticks off, floor 3', () => {
    const walk = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
    ];
    const paced = (flags: number): number => {
      const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 1) });
      const e = followerAt(sim, 0, 0, walk);
      sim.world.add(e, MissionBehaviour, { flags });
      return ticksToArrive(sim, e);
    };
    expect(paced(MISSION_BEHAVIOUR.WALKS_SLOWLY)).toBe(2 * LAND_STEP_TICKS);
    expect(paced(MISSION_BEHAVIOUR.WALKS_FAST)).toBe(LAND_STEP_TICKS - 2);
    expect(paced(MISSION_BEHAVIOUR.WALKS_SLOWLY | MISSION_BEHAVIOUR.WALKS_FAST)).toBe(
      2 * LAND_STEP_TICKS - 2,
    );
  });
});

describe('movementSystem - per-entity movement timing', () => {
  it('an animal step period counts every half-cell step, including a shorter row step', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 4) });
    const e = followerAt(sim, 0, 0, [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 0, y: 0.5 },
    ]);
    sim.world.add(e, MoveStepPeriod, { ticks: 8 });
    for (let i = 0; i < 7; i++) sim.step();
    expect(sim.world.get(e, PathFollow).index).toBe(1);
    sim.step();
    expect(sim.world.get(e, PathFollow).index).toBe(2);
    expect(ticksToArrive(sim, e)).toBe(8);
  });

  it('paces a step period by the walker’s own pace, read as each leg starts', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 1) });
    const e = followerAt(sim, 0, 0, [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 1, y: 0 },
    ]);
    sim.world.add(e, MoveStepPeriod, { ticks: 8 });
    sim.world.add(e, ActionPace, { walk: 200 });
    sim.step();
    // The pace falls mid-leg: the leg under way keeps its four ticks, the next one takes sixteen.
    sim.world.add(e, ActionPace, { walk: 50 });
    sim.run(3);
    expect(sim.world.get(e, PathFollow).index).toBe(2);
    expect(ticksToArrive(sim, e)).toBe(16);
  });

  it('uses the authored run gait for pursuit and flight, then resumes walking at a waypoint', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const e = followerAt(sim, 0, 0, [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 1, y: 0 },
      { x: 1.5, y: 0 },
    ]);
    addWildlife(sim.world, e, 10); // fixture bear: walk 8, run 4
    sim.world.add(e, Engagement, { target: e, repathAt: 0 });
    movementSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.get(e, MoveStepPeriod).ticks).toBe(4);
    expect(sim.world.has(e, AnimalRunning)).toBe(true);
    sim.world.remove(e, Engagement);
    // A leg already underway keeps its captured cost.
    for (let i = 0; i < 3; i++) movementSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.get(e, PathFollow).index).toBe(2);
    movementSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.get(e, MoveStepPeriod).ticks).toBe(8);
    expect(sim.world.has(e, AnimalRunning)).toBe(false);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped fixture expected');
    sim.world.add(e, Frightened, { from: terrain.nodeAt(0, 0), dest: null });
    for (let i = 0; i < 7; i++) movementSystem(sim.world, nextTickCtxOf(sim));
    movementSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.get(e, MoveStepPeriod).ticks).toBe(4);
    expect(sim.world.has(e, AnimalRunning)).toBe(true);
    for (let i = 0; i < 4; i++) movementSystem(sim.world, nextTickCtxOf(sim));
    expect(sim.world.has(e, PathFollow)).toBe(false);
    expect(sim.world.has(e, AnimalRunning)).toBe(false);
  });

  it('a degenerate few-ulp gait still completes (the ULP floor prevents a permanent stall)', () => {
    // An explicit `ONE/duration` pace can truncate to 2 ulps (duration 30000) or even 0
    // (duration > 65536); an unguarded 0-ulp gait would make no progress, ever - the walker never moves and the
    // path never completes. The one-ULP gait floor keeps such a walker absurdly slow but the sim total.
    // Short legs so the crawl fits a bounded test: each walker stands a 131-ulp crawl short of its stop,
    // west of it or north-west.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(4, 2) });
    const crawl = fx.fromFloat(0.002);
    const crawlerTo = (stop: { x: number; y: number }, diagonal: boolean): Entity => {
      const e = followerAt(sim, 0, 0, [stop]);
      const at = sim.world.mut(e, Position);
      at.x = fx.sub(fx.fromFloat(stop.x), crawl);
      at.y = fx.sub(fx.fromFloat(stop.y), diagonal ? crawl : ZERO);
      return e;
    };
    const twoUlpWalker = crawlerTo({ x: 0.5, y: 0 }, false);
    sim.world.add(twoUlpWalker, MoveSpeed, { perTick: fx.div(ONE, fx.fromInt(30000)) });
    expect(ticksToArrive(sim, twoUlpWalker, 500)).toBeGreaterThan(0);
    expect(sim.world.get(twoUlpWalker, Position).x).toBe(fx.fromFloat(0.5)); // the arrival snap, bit-exact

    const zeroGaitWalker = crawlerTo({ x: 0.5, y: 0 }, false);
    sim.world.add(zeroGaitWalker, MoveSpeed, { perTick: fx.div(ONE, fx.fromInt(70000)) });
    expect(sim.world.get(zeroGaitWalker, MoveSpeed).perTick).toBe(0); // the truncated-to-zero mint
    expect(ticksToArrive(sim, zeroGaitWalker, 500)).toBeGreaterThan(0); // floored to 1 ulp/tick

    // The NON-AXIS killer: the world metric inflates a diagonal leg past BOTH grid components, so a
    // 1-ulp step truncates to (0,0) - without stepTowardPoint's dominant-component ulp guard this
    // walker stalled forever (the arrival snap needs dist <= speed, which a stationary walker never
    // reaches). The guard advances one grid ulp per tick, so the crawl still terminates.
    const diagonalWalker = crawlerTo({ x: 0.5, y: 0.5 }, true);
    sim.world.add(diagonalWalker, MoveSpeed, { perTick: fx.div(ONE, fx.fromInt(70000)) });
    expect(ticksToArrive(sim, diagonalWalker, 1000)).toBeGreaterThan(0);
    const arrived = sim.world.get(diagonalWalker, Position);
    expect(arrived.x).toBe(fx.fromFloat(0.5)); // the arrival snap, bit-exact
    expect(arrived.y).toBe(fx.fromFloat(0.5));
  });
});
