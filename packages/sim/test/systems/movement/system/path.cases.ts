import { MISSION_BEHAVIOUR } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  MissionBehaviour,
  PathFollow,
  Position,
  WALK_DIRECTION,
  WalkFacing,
} from '../../../../src/components/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { fx, Simulation } from '../../../../src/index.js';
import { worldX } from '../../../../src/nav/world-metric.js';
import { stepTowardPoint } from '../../../../src/systems/movement/stepping.js';
import { MIN_STEP_TICKS } from '../../../../src/systems/movement/walk-cost.js';
import { layRoad } from '../../../../src/systems/roads/index.js';
import { testContent } from '../../../fixtures/content.js';
import { roughNodeMap } from '../../../fixtures/terrain.js';

import { followerAt, grassMap, LAND_STEP_TICKS, pos, ticksToArrive } from './support.js';

/** A cell-long E/W walk east from node column 0: two half-column stops per cell. */
const halfSteps = (cells: number): Array<{ x: number; y: number }> =>
  Array.from({ length: cells * 2 + 1 }, (_, i) => ({ x: i / 2, y: 0 }));

/** Step `e` along its route to the end, returning the ticks each leg took. */
function ticksPerLeg(sim: Simulation, e: Entity): number[] {
  const legs: number[] = [];
  let ticks = 0;
  let index = 1;
  while (sim.world.has(e, PathFollow)) {
    sim.step();
    ticks++;
    const pf = sim.world.tryGet(e, PathFollow);
    if (pf === undefined || pf.index !== index) {
      legs.push(ticks);
      ticks = 0;
      index++;
    }
  }
  return legs;
}

describe('movementSystem - path following', () => {
  it('keeps a world-space line straight when a redirected leg crosses a stagger cusp', () => {
    const point = { x: fx.fromInt(2), y: fx.fromInt(0) };
    const target = { x: fx.fromInt(2), y: fx.fromInt(2) };
    for (let i = 0; i < 32; i++) {
      const arrived = stepTowardPoint(point, target, fx.fromFloat(0.05));
      expect(Math.abs(worldX(point.x, point.y) - fx.fromInt(2))).toBeLessThanOrEqual(2);
      if (arrived) return;
    }
    throw new Error('redirected leg did not arrive');
  });

  it('crosses a cell (two steps) in 16 ticks bare on land, every cell the same', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(8, 1) });
    const e = followerAt(sim, 0, 0, halfSteps(3));
    expect(ticksToArrive(sim, e)).toBe(3 * 2 * LAND_STEP_TICKS);
    expect(pos(sim, e).x).toBeCloseTo(3, 6);
  });

  it('paces every step by the roughness of the node it LEAVES', () => {
    // Nodes 0..3 along row 0 carry roughness 1, 3, 5, 0: the step off each costs 2r + 4 ticks.
    const roughness = [1, 3, 5, 0];
    const map = roughNodeMap(8, 1, (hx) => roughness[hx] ?? 2);
    const sim = new Simulation({ seed: 1, content: testContent(), map });
    const e = followerAt(sim, 0, 0, halfSteps(1.5));
    expect(ticksPerLeg(sim, e)).toEqual([6, 10, 14]); // roads (1) are the fast lane, snow (5) the slow one
  });

  it('paces the step off a road node as resistance 1, whatever ground lies under it', () => {
    const SNOW = 5;
    const sim = new Simulation({ seed: 1, content: testContent(), map: roughNodeMap(8, 1, () => SNOW) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim has no terrain');
    layRoad(sim.world, terrain, [terrain.nodeAt(1, 0)]);
    const e = followerAt(sim, 0, 0, halfSteps(1.5));
    expect(ticksPerLeg(sim, e)).toEqual([14, 6, 14]); // off snow, off the road, off snow again: 2r + 4 each
  });

  it('adds heading changes to the same per-step cost on a bent route', () => {
    // The E/W half column (34 px), the half-row edge (an original 25.5 px step under the stagger) and a
    // column step all cost one step of ticks, like the original's accumulator.
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(6, 6) });
    const e = followerAt(sim, 1, 1, [
      { x: 1, y: 1 },
      { x: 1.5, y: 1 }, // E half column
      { x: 1.5, y: 1.5 }, // SW under the stagger
      { x: 1.5, y: 2.5 }, // S: a column step, world X constant
    ]);
    expect(ticksToArrive(sim, e)).toBe(3 * LAND_STEP_TICKS + 2); // E → SW: three sectors, two held ticks
  });

  it('walks a column step dead straight on screen in one step cost, the floor cost included', () => {
    // Node (4,0) to node (4,2): two rows straight down, one leg (routing.ts merges the SE+SW pair).
    // Grid x drops the next row's stagger.
    const column = [
      { x: 2, y: 0 },
      { x: 1.5, y: 1 },
    ];
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassMap(5, 5) });
    const e = followerAt(sim, 2, 0, column);
    sim.world.mut(e, WalkFacing).direction = WALK_DIRECTION.S;
    let ticks = 0;
    while (sim.world.has(e, PathFollow)) {
      sim.step();
      ticks++;
      const p = sim.world.get(e, Position);
      expect(worldX(p.x, p.y)).toBe(fx.fromInt(2)); // the column's world x, through the skipped row
      expect(sim.world.get(e, WalkFacing).direction).toBe(WALK_DIRECTION.S);
      if (ticks > LAND_STEP_TICKS) throw new Error('leg overran its step cost');
    }
    expect(ticks).toBe(LAND_STEP_TICKS);
    expect(pos(sim, e)).toEqual({ x: 1.5, y: 1 });
    // The per-tick cap still lets the longest step land in the engine's floor cost.
    const fast = new Simulation({ seed: 1, content: testContent(), map: roughNodeMap(5, 5, () => 0) });
    const runner = followerAt(fast, 2, 0, column);
    fast.world.mut(runner, WalkFacing).direction = WALK_DIRECTION.S;
    fast.world.add(runner, MissionBehaviour, { flags: MISSION_BEHAVIOUR.WALKS_FAST });
    expect(ticksToArrive(fast, runner)).toBe(MIN_STEP_TICKS);
  });
});
