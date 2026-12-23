import { describe, expect, it } from 'vitest';
import { fx, Simulation } from '../../../src/index.js';
import { NodeMask } from '../../../src/nav/block-overlay.js';
import { findPath } from '../../../src/nav/pathfinding/index.js';
import { latticeDistanceTo, type NodeId, StepBuffer } from '../../../src/nav/terrain/index.js';
import { GroupLanes } from '../../../src/systems/movement/group-lanes.js';
import { GroupRoutes } from '../../../src/systems/movement/group-routes.js';
import { testContent } from '../../fixtures/content.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

function roadOf(path: readonly NodeId[]): ReadonlySet<NodeId> {
  return new Set(path);
}

function fixture() {
  const sim = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(200, 70) });
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('missing terrain');
  return {
    terrain,
    blocked: new NodeMask(terrain.nodeCount),
    routes: new GroupRoutes(terrain),
    lanes: new GroupLanes(terrain),
  };
}

describe('army route lanes', () => {
  it.each([
    ['odd', 35],
    ['even', 36],
  ])('matches the distance-oracle lane in every quadrant from an %s row', (_parity, sy) => {
    const { terrain, blocked, lanes } = fixture();
    const sx = 90,
      start = terrain.nodeAt(sx, sy);
    const steps = new StepBuffer();
    for (let dx = -12; dx <= 12; dx++) {
      for (let dy = -15; dy <= 15; dy++) {
        const gx = sx + dx,
          gy = sy + dy,
          goal = terrain.nodeAt(gx, gy);
        const route = lanes.direct(blocked, start, goal, fx.fromInt(2));
        if (route === null) throw new Error(`missing clear lane for ${dx},${dy}`);
        expect(route.at(-1)).toBe(goal);
        for (let i = 1; i < route.length; i++) {
          const at = route[i - 1];
          if (at === undefined) throw new Error('missing route node');
          terrain.stepsInto(at, blocked, steps);
          const remaining = latticeDistanceTo(terrain, gx, gy, at);
          const candidates = Array.from({ length: steps.length }, (_, index) => index)
            .filter(
              (index) =>
                steps.costAt(index) + latticeDistanceTo(terrain, gx, gy, steps.nodeAt(index)) === remaining,
            )
            .map((index) => steps.nodeAt(index));
          const deviation = (node: NodeId): number =>
            Math.abs((terrain.xOf(node) - sx) * dy - (terrain.yOf(node) - sy) * dx);
          candidates.sort((a, b) => deviation(a) - deviation(b) || a - b);
          expect(route[i]).toBe(candidates[0]);
        }
      }
    }
  });
  it('keeps parallel members on their own clear lane instead of converging onto the first path', () => {
    const { terrain, blocked, routes } = fixture();
    const lead = findPath(terrain, terrain.nodeAt(10, 10), terrain.nodeAt(180, 10), blocked);
    if (lead === null) throw new Error('missing lead route');
    routes.offer(blocked, lead);
    for (const row of [12, 20, 48]) {
      const route = routes.borrow(blocked, terrain.nodeAt(10, row), terrain.nodeAt(180, row), {
        explored: 0,
      });
      expect(route).not.toBeNull();
      expect(route?.every((node) => terrain.yOf(node) === row)).toBe(true);
      expect(route).toHaveLength(171);
    }
  });

  it('validates separate detour lanes and leaves the corridor once each member can reach its slot', () => {
    const { terrain, blocked, routes } = fixture();
    for (let y = 0; y <= 30; y++) blocked.set(terrain.nodeAt(80, y), true);
    const lead = findPath(terrain, terrain.nodeAt(10, 20), terrain.nodeAt(180, 20), blocked);
    if (lead === null) throw new Error('missing lead route');
    routes.offer(blocked, lead);
    const goal = terrain.nodeAt(180, 24);
    const route = routes.borrow(blocked, terrain.nodeAt(10, 24), goal, { explored: 0 });
    if (route === null) throw new Error('missing follower route');
    expect(route[0]).toBe(terrain.nodeAt(10, 24));
    expect(route.at(-1)).toBe(goal);
    expect(route.filter((node) => terrain.xOf(node) === 80).every((node) => terrain.yOf(node) >= 34)).toBe(
      true,
    );
    const steps = new StepBuffer();
    for (let i = 1; i < route.length; i++) {
      const previous = route[i - 1],
        node = route[i];
      if (previous === undefined || node === undefined) throw new Error('missing step');
      terrain.stepsInto(previous, blocked, steps);
      expect(Array.from({ length: steps.length }, (_, j) => steps.nodeAt(j))).toContain(node);
    }
  });

  it('keeps a cheap-road reference from sending followers straight across slower ground', () => {
    const { terrain, blocked, lanes } = fixture();
    expect(lanes.direct(blocked, terrain.nodeAt(10, 10), terrain.nodeAt(180, 10), fx.fromInt(1))).toBeNull();
    expect(
      lanes.direct(blocked, terrain.nodeAt(10, 10), terrain.nodeAt(180, 10), fx.fromInt(2)),
    ).toHaveLength(171);
  });
  it("ends a member's search on the route of its own order, not another order's road passing nearer", () => {
    const width = 400;
    const height = 160;
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(width, height) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('missing terrain');
    const blocked = new NodeMask(terrain.nodeCount);
    // A wall between the two orders' roads, open only at the far end of the map.
    const wallY = 60;
    for (let x = 0; x < width - 10; x++) blocked.set(terrain.nodeAt(x, wallY), true);
    // A spur below it that B's road rounds at its foot, so no straight lane runs to B's slots.
    const spurX = 200;
    const spurFoot = 149;
    for (let y = wallY + 1; y <= spurFoot; y++) blocked.set(terrain.nodeAt(spurX, y), true);
    const routes = new GroupRoutes(terrain);
    // Order A marches above the wall, order B below it, both searched in one drain under one view.
    const orderA = findPath(terrain, terrain.nodeAt(4, 4), terrain.nodeAt(340, 8), blocked);
    const orderB = findPath(terrain, terrain.nodeAt(4, 150), terrain.nodeAt(340, 140), blocked);
    if (orderA === null || orderB === null) throw new Error('missing order routes');
    routes.offer(blocked, orderA);
    routes.offer(blocked, orderB);
    // A member of B just below the wall: A's road lies nearer it, beyond the wall, and nowhere near its slot.
    const goal = terrain.nodeAt(344, 140);
    const start = terrain.nodeAt(4, 66);
    const stops = routes.meetingStops(blocked, goal, undefined);
    if (stops === null) throw new Error('no route passes by the slot');
    const onto = findPath(terrain, start, goal, blocked, undefined, 'land', undefined, false, stops);
    if (onto === null) throw new Error('the member found no way onto a route');
    expect(roadOf(orderB).has(onto.at(-1) as NodeId)).toBe(true);
    const route = routes.followMeeting(blocked, onto, goal, { explored: 0 }, undefined);
    if (route === null) throw new Error('the member found no route to ride');
    expect(route.at(-1)).toBe(goal);
    expect(route.every((node) => terrain.yOf(node) > wallY)).toBe(true);
    // It rounds the spur on B's own road, and may leave it toward its slot only past the spur.
    const roadB = new Set(orderB);
    const atSpur = route.filter((node) => terrain.xOf(node) === spurX);
    expect(atSpur.length).toBeGreaterThan(0);
    expect(atSpur.every((node) => roadB.has(node))).toBe(true);
    // Its own search ran only as far as B's road.
    expect(route.slice(0, onto.length)).toEqual(onto);
  });
});
