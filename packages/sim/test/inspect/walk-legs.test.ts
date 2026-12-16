import { describe, expect, it } from 'vitest';
import {
  addCurrentAtomic,
  MoveSpeed,
  MoveStepPeriod,
  PathFollow,
  PathRoute,
  Position,
  removeCurrentAtomic,
  WalkFacing,
} from '../../src/components/index.js';
import { ZERO } from '../../src/core/fixed.js';
import type { Entity } from '../../src/ecs/world.js';
import {
  entityById,
  fx,
  nodeOfPosition,
  ONE,
  positionedWithin,
  Simulation,
  type SnapshotDelta,
  SnapshotMirror,
} from '../../src/index.js';
import { TILE_BUCKET_SIZE } from '../../src/inspect/tile-buckets.js';
import { positionAt } from '../../src/inspect/walk-legs.js';
import type { HalfCellNode } from '../../src/nav/halfcell.js';
import { clearNavState } from '../../src/systems/movement/nav-state.js';
import { testContent } from '../fixtures/content.js';
import { grassNodeMap } from '../fixtures/terrain.js';
import { routeOf } from '../fixtures/waypoints.js';
import { P0, sim as separationSim, settlerAt, WOODCUTTER } from '../systems/movement/separation/support.js';
import { followerAt, routeAt } from '../systems/movement/system/support.js';

/**
 * A walker's read view announces each leg once and derives the steps between, so these runs check, after
 * every tick, that each mirrored Position stands where the sim's own does and that the legs' verifier
 * agrees; the interruptions are the ways a walk stops following the leg it announced.
 */

/** Eight node columns east along row 0, a stop every half column. */
const EAST_RUN = Array.from({ length: 9 }, (_, i) => ({ x: i / 2, y: 0 }));

interface Watched {
  readonly sim: Simulation;
  readonly mirror: SnapshotMirror;
  /** Step once, check the mirror against the sim, and return the tick's delta. */
  step(): SnapshotDelta;
}

function watched(sim: Simulation): Watched {
  const deltas = sim.snapshotDeltas();
  const mirror = new SnapshotMirror();
  mirror.apply(deltas.next() ?? missing());
  return {
    sim,
    mirror,
    step() {
      sim.step();
      const delta = deltas.next() ?? missing();
      mirror.apply(delta);
      const snapshot = mirror.snapshot();
      for (const e of sim.world.query(Position)) {
        const live = sim.world.get(e, Position);
        const derived = positionAt(entityById(snapshot, e)?.components.Position, snapshot.tick);
        const at = derived === null ? null : { x: derived.x, y: derived.y };
        expect({ tick: snapshot.tick, entity: e, at }).toEqual({
          tick: snapshot.tick,
          entity: e,
          at: { x: live.x, y: live.y },
        });
      }
      expect(sim.world.verifyCaches()).toEqual([]);
      return delta;
    },
  };
}

function missing(): never {
  throw new Error('the stream had no delta');
}

function carriesPosition(delta: SnapshotDelta, mirror: SnapshotMirror, e: Entity, before: unknown): boolean {
  return entityById(mirror.snapshot(), e)?.components.Position !== before && delta.tick > 0;
}

/** A settler walking one straight leg from node `from` to node `to`. */
function walkerOnLane(sim: Simulation, from: HalfCellNode, to: HalfCellNode): Entity {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('mapped sim expected');
  const e = settlerAt(sim, from.hx, from.hy, WOODCUTTER, P0);
  sim.world.add(
    e,
    PathRoute,
    routeOf(terrain, [terrain.nodeAt(from.hx, from.hy), terrain.nodeAt(to.hx, to.hy)]),
  );
  sim.world.add(e, PathFollow, { index: 1, legElapsed: 0, legCost: 0 });
  return e;
}

function walkingSim(): { run: Watched; walker: Entity } {
  const sim = new Simulation({ seed: 3, content: testContent(), map: grassNodeMap(10, 4) });
  const walker = followerAt(sim, 0, 0, EAST_RUN);
  return { run: watched(sim), walker };
}

/** Step until `walker` is `ticks` into a leg it walks, past its first stop. */
function midLeg(run: Watched, walker: Entity, ticks: number): void {
  const started = run.sim.world.get(walker, PathFollow).index;
  while (run.sim.world.get(walker, PathFollow).index === started) run.step();
  for (let i = 0; i < ticks; i++) run.step();
}

describe('walk legs', () => {
  it('carry a walker once per leg and derive the ticks between', () => {
    const { run, walker } = walkingSim();
    let carried = 0;
    let ticks = 0;
    while (run.sim.world.has(walker, PathFollow)) {
      const before = entityById(run.mirror.snapshot(), walker)?.components.Position;
      if (carriesPosition(run.step(), run.mirror, walker, before)) carried++;
      ticks++;
    }
    expect(carried).toBe(EAST_RUN.length - 1);
    expect(ticks).toBeGreaterThan(4 * carried);
    // Standing at the end of its route, it carries its own position again, as a reader placing it by
    // the carried value reads it.
    run.step();
    const live = run.sim.world.get(walker, Position);
    expect(entityById(run.mirror.snapshot(), walker)?.components.Position).toEqual({ x: live.x, y: live.y });
  });

  it('leave a walker findable where it stands after it crossed a bucket edge', () => {
    const sim = new Simulation({ seed: 3, content: testContent(), map: grassNodeMap(6, 20) });
    // One column step, whose leg crosses the edge between its two stops.
    const edge = nodeOfPosition(ZERO, fx.fromInt(TILE_BUCKET_SIZE)).hy;
    const walker = walkerOnLane(sim, { hx: 2, hy: edge + 1 }, { hx: 2, hy: edge - 1 });
    const run = watched(sim);
    let carriedAcross = 0;
    while (sim.world.has(walker, PathFollow)) {
      run.step();
      const snapshot = run.mirror.snapshot();
      const carried = entityById(snapshot, walker)?.components.Position as { readonly y: number };
      const x = sim.world.get(walker, Position).x / ONE;
      const y = sim.world.get(walker, Position).y / ONE;
      if (Math.floor(carried.y / ONE / TILE_BUCKET_SIZE) !== Math.floor(y / TILE_BUCKET_SIZE))
        carriedAcross++;
      const found = positionedWithin(snapshot, { minX: x, maxX: x, minY: y, maxY: y });
      expect({ y, found: found.map((entity) => entity.id) }).toEqual({ y, found: [walker] });
    }
    expect(carriedAcross).toBeGreaterThan(0);
  });

  it('send a stunned walker where it stopped, and announce the leg it resumes', () => {
    const { run, walker } = walkingSim();
    midLeg(run, walker, 3);
    addCurrentAtomic(run.sim.world, walker, {
      atomicId: 0,
      duration: 60,
      effect: { kind: 'stunned' },
      targetEntity: null,
      targetTile: null,
    });
    for (let i = 0; i < 4; i++) run.step();
    removeCurrentAtomic(run.sim.world, walker);
    for (let i = 0; i < 12; i++) run.step();
  });

  it('send a walker held at a stop where it stands, for a reader of the carried value', () => {
    const { run, walker } = walkingSim();
    midLeg(run, walker, 0);
    const stop = { ...run.sim.world.get(walker, Position) };
    expect(stop).toEqual({ x: fx.fromFloat(EAST_RUN[1]?.x ?? 0), y: 0 });
    addCurrentAtomic(run.sim.world, walker, {
      atomicId: 0,
      duration: 60,
      effect: { kind: 'stunned' },
      targetEntity: null,
      targetTile: null,
    });
    run.step();
    expect(entityById(run.mirror.snapshot(), walker)?.components.Position).toEqual(stop);
  });

  it('send a walker whose route is dropped mid-leg where it stands', () => {
    const { run, walker } = walkingSim();
    midLeg(run, walker, 2);
    clearNavState(run.sim.world, walker);
    for (let i = 0; i < 5; i++) run.step();
  });

  it('re-anchor a walker moved by another hand mid-leg', () => {
    const { run, walker } = walkingSim();
    midLeg(run, walker, 2);
    const at = run.sim.world.mut(walker, Position);
    at.y = fx.add(at.y, fx.fromFloat(0.25));
    for (let i = 0; i < 12; i++) run.step();
  });

  it('re-anchor a walker re-routed mid-leg', () => {
    const { run, walker } = walkingSim();
    midLeg(run, walker, 2);
    const here = run.sim.world.get(walker, Position);
    // From the stop it left, as routing keeps a departed leg's start ahead of a new route.
    expect(fx.toFloat(here.x)).toBeGreaterThan(0.5);
    run.sim.world.add(
      walker,
      PathRoute,
      routeAt(run.sim, [
        { x: 0.5, y: 0 },
        { x: 1, y: 1 },
      ]),
    );
    run.sim.world.add(walker, PathFollow, { index: 1, legElapsed: 0, legCost: 0 });
    while (run.sim.world.has(walker, PathFollow)) run.step();
  });

  it('hold a walker whose turn begins mid-leg', () => {
    const { run, walker } = walkingSim();
    midLeg(run, walker, 2);
    run.sim.world.mut(walker, WalkFacing).target = 3;
    for (let i = 0; i < 12; i++) run.step();
  });

  it('lose the leg of a walker that leaves the map and comes back', () => {
    const { run, walker } = walkingSim();
    midLeg(run, walker, 2);
    const here = { ...run.sim.world.get(walker, Position) };
    run.sim.world.remove(walker, Position);
    run.step();
    expect(entityById(run.mirror.snapshot(), walker)?.components.Position).toBeUndefined();
    run.sim.world.add(walker, Position, here);
    for (let i = 0; i < 12; i++) run.step();
  });

  it('send a walker pushed aside by passing traffic, and its leg again from there', () => {
    const sim = separationSim();
    // Neighbouring parallel lanes through the lattice, closer than a body's width and walked in opposite
    // directions, so the passing bodies overlap and split sideways.
    const west = walkerOnLane(sim, { hx: 2, hy: 2 }, { hx: 14, hy: 10 });
    walkerOnLane(sim, { hx: 15, hy: 10 }, { hx: 3, hy: 2 });
    const run = watched(sim);
    let carried = 0;
    while (sim.world.has(west, PathFollow)) {
      const view = entityById(run.mirror.snapshot(), west)?.components.Position;
      const delta = run.step();
      const live = sim.world.get(west, Position);
      const derived = positionAt(view, delta.tick);
      const kept = derived?.x === live.x && derived.y === live.y;
      // Carried exactly when the view it had stops deriving where it stands.
      const sent = carriesPosition(delta, run.mirror, west, view);
      expect({ tick: delta.tick, sent }).toEqual({ tick: delta.tick, sent: !kept });
      if (sent) carried++;
    }
    // Setting out, the one push, and the step after it, which announces the leg from where the push left it.
    expect(carried).toBe(3);
  });

  it('derive a fractional tick as the whole tick before it, and the next whole tick unharmed', () => {
    const { run, walker } = walkingSim();
    midLeg(run, walker, 1);
    const view = entityById(run.mirror.snapshot(), walker)?.components.Position;
    const tick = run.mirror.snapshot().tick;
    const fresh = (at: number) => positionAt(structuredClone(view), at);
    expect(positionAt(view, tick + 1.5)).toEqual(fresh(tick + 1));
    expect(positionAt(view, tick + 2)).toEqual(fresh(tick + 2));
  });

  it('derive a creature walking a step period or a constant pace past its stops', () => {
    const sim = new Simulation({ seed: 3, content: testContent(), map: grassNodeMap(10, 4) });
    const periodic = followerAt(
      sim,
      0,
      1,
      EAST_RUN.map((s) => ({ x: s.x, y: 1 })),
    );
    sim.world.add(periodic, MoveStepPeriod, { ticks: 7 });
    const paced = followerAt(
      sim,
      0,
      2,
      EAST_RUN.map((s) => ({ x: s.x, y: 2 })),
    );
    // Over a third of a stop's spacing a tick, so most ticks carry what is left past a stop.
    sim.world.add(paced, MoveSpeed, { perTick: fx.fromFloat(0.2) });
    const run = watched(sim);
    while (sim.world.has(periodic, PathFollow) || sim.world.has(paced, PathFollow)) run.step();
  });
});
