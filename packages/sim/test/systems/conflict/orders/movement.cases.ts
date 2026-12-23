import { describe, expect, it } from 'vitest';
import {
  Carrying,
  DeferredOrder,
  Fleeing,
  MoveGoal,
  PathFollow,
  PathRequest,
  PathRoute,
  PickupClaim,
  PlayerOrder,
  Position,
  pathLegTicks,
  SupplyRun,
} from '../../../../src/components/index.js';
import { fx } from '../../../../src/index.js';
import { worldDistance } from '../../../../src/nav/world-metric.js';
import { collectSupplyTally } from '../../../../src/systems/stores/index.js';
import { orderMove, ownedWoodcutter, sim, WOOD, woodAt } from './support.js';

describe('moveUnit order', () => {
  it('walks an owned settler to the target cell and releases it the tick it arrives (zero dwell)', () => {
    const s = sim();
    const e = ownedWoodcutter(s, 0, 0);
    orderMove(s, e, 5, 0);
    s.run(105); // 5 tiles at 16 ticks/tile, with room to spare; the civilian hold is zero

    const p = s.world.get(e, Position);
    expect([p.x, p.y]).toEqual([fx.fromInt(5), fx.fromInt(0)]); // arrived at the ordered spot
    // A civilian is handed back to the economy the moment it gets there - the order never parks it
    // (with nothing to do on this empty map it simply stands, but as a FREE unit).
    expect(s.world.has(e, PlayerOrder)).toBe(false);
  });

  it('a walk re-ordered mid-step finishes that step along its edge before it turns', () => {
    const s = sim();
    const e = ownedWoodcutter(s, 0, 1);
    orderMove(s, e, 8, 1); // east along row 1
    s.run(4); // partway through the first half-column step
    const row = s.world.get(e, Position).y;
    const startX = s.world.get(e, Position).x;
    expect(startX).toBeGreaterThan(0);
    expect(startX).toBeLessThan(fx.fromFloat(0.5));

    orderMove(s, e, 2, 3); // a sharp turn south
    let lastX = startX;
    for (let t = 0; t < 16; t++) {
      s.step();
      const p = s.world.get(e, Position);
      if (p.x === fx.fromFloat(0.5) && p.y === row) return; // the step ended on its node
      // Still on the step's edge, moving on along it: never cutting south from the middle of the edge.
      expect(p.y).toBe(row);
      expect(p.x).toBeGreaterThanOrEqual(lastX);
      lastX = p.x;
    }
    throw new Error('the step never reached its node');
  });

  it("releases a construction run's source and destination promises when the player interrupts it", () => {
    const s = sim();
    const e = ownedWoodcutter(s, 0, 0);
    const source = s.world.create();
    const site = s.world.create();
    s.world.add(e, SupplyRun, { site, goodType: WOOD, amount: 2 });
    s.world.add(e, PickupClaim, { source, goodType: WOOD, amount: 2 });
    const before = collectSupplyTally(s.world);
    expect(before.reservedAt(source, WOOD)).toBe(2);
    expect(before.inboundOf(site, WOOD)).toBe(2);

    orderMove(s, e, 5, 0);
    s.step();

    expect(s.world.has(e, SupplyRun)).toBe(false);
    expect(s.world.has(e, PickupClaim)).toBe(false);
    const after = collectSupplyTally(s.world);
    expect(after.reservedAt(source, WOOD)).toBe(0);
    expect(after.inboundOf(site, WOOD)).toBe(0);
  });

  it('repeated clicks on the current destination preserve the active step', () => {
    const s = sim();
    const e = ownedWoodcutter(s, 0, 0);
    orderMove(s, e, 6, 0);
    s.run(5);
    const before = { ...s.world.get(e, PathFollow) };
    const position = s.world.get(e, Position).x;

    orderMove(s, e, 6, 0);
    s.step();
    const after = s.world.get(e, PathFollow);
    expect(after.index).toBe(before.index);
    expect(after.legCost).toBe(before.legCost);
    expect(pathLegTicks(after, s.tick)).toBe(pathLegTicks(before, s.tick - 1) + 1);
    expect(s.world.get(e, Position).x).toBeGreaterThan(position);
  });

  it('retries a failed mid-walk route when the player clicks the same destination again', () => {
    const s = sim();
    const e = ownedWoodcutter(s, 0, 0);
    orderMove(s, e, 6, 0);
    s.run(5);
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('mapped sim expected');
    const goal = terrain.nodeAt(16, 0);
    // A failed redirect retains the previous live path while waiting for the next player-order pass.
    s.world.add(e, MoveGoal, { cell: goal });
    s.world.add(e, PathRequest, { start: terrain.nodeAt(0, 0), goal, failed: true });
    const before = s.world.get(e, Position).x;

    orderMove(s, e, 8, 0);
    s.step();

    expect(s.world.has(e, PlayerOrder)).toBe(true);
    expect(s.world.has(e, PathRequest)).toBe(false);
    expect(s.world.get(e, PathRoute).nodes.at(-1)).toBe(goal);
    expect(s.world.get(e, Position).x).toBeGreaterThan(before);
  });

  it('a repeated click still cancels a competing flee and parked order', () => {
    const s = sim();
    const e = ownedWoodcutter(s, 0, 0);
    orderMove(s, e, 6, 0);
    s.run(5);
    s.world.add(e, Fleeing, {});
    s.world.add(e, DeferredOrder, { command: { kind: 'moveUnit', entity: e, x: 0, y: 0 } });
    orderMove(s, e, 6, 0);
    s.step();
    expect(s.world.has(e, Fleeing)).toBe(false);
    expect(s.world.has(e, DeferredOrder)).toBe(false);
    expect(s.world.get(e, PlayerOrder).pendingGoal).toBeUndefined();
  });

  it('rapid diagonal redirects use the local step pace rather than the splice distance', () => {
    const s = sim();
    const e = ownedWoodcutter(s, 5, 5);
    let previous = { ...s.world.get(e, Position) };
    let movingTicks = 0;
    for (let tick = 0; tick < 80; tick++) {
      if (tick % 3 === 0) orderMove(s, e, tick % 2 === 0 ? 1 : 9, tick % 2 === 0 ? 1 : 9);
      s.step();
      const current = s.world.get(e, Position);
      const distance = worldDistance(previous.x, previous.y, current.x, current.y);
      // The flat map's longest ordinary step is half a column over eight ticks. Turns can hold a
      // tick, but a route splice must never turn an arbitrary first-leg length into a sprint.
      expect(distance).toBeLessThanOrEqual(fx.div(fx.fromFloat(0.5), fx.fromInt(8)) + 2);
      if (distance > 0) movingTicks++;
      previous = { ...current };
    }
    expect(movingTicks).toBeGreaterThan(10);
  });

  it('the economy AI leaves an ordered worker alone en route, then reclaims it ON arrival', () => {
    const s = sim();
    const worker = ownedWoodcutter(s, 0, 0);
    woodAt(s, 2, 0); // without an order the woodcutter would walk here to harvest

    // Order it AWAY from the resource. While the order stands (the walk) it must obey, not harvest.
    orderMove(s, worker, 9, 0);
    s.run(60); // mid-walk (9 tiles ≈ 110 ticks with the gait ramp)
    expect(s.world.has(worker, PlayerOrder)).toBe(true); // still obeying the order
    expect(s.world.has(worker, Carrying)).toBe(false); // NOT working - it walks where it was sent

    // The tick it arrives the zero civilian dwell releases it and the economy re-tasks it at once:
    // it turns around and heads back to the wood - a detour, never a parking order.
    s.run(300);
    expect(s.world.has(worker, PlayerOrder)).toBe(false); // released on arrival
    expect(s.world.get(worker, Position).x).not.toBe(fx.fromInt(9)); // went straight back to work
  });
});
