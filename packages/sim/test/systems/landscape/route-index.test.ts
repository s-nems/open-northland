import { expect, it } from 'vitest';
import { PathFollow, PathRoute, Position, type Waypoint } from '../../../src/components/index.js';
import { type Entity, positionOfNode, Simulation } from '../../../src/index.js';
import type { TerrainGraph } from '../../../src/nav/terrain/index.js';
import { walkersWhoseRoutesMeet } from '../../../src/systems/landscape/route-index.js';
import { nodeBoundsOf, routeBoundsOf } from '../../../src/systems/movement/route-bounds.js';
import { testContent } from '../../fixtures/content.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

/** Wider than one block of the index, so routes land in several. */
const MAP_NODES = 200;

function routeOf(terrain: TerrainGraph, nodes: readonly (readonly [number, number])[]): Waypoint[] {
  return nodes.map(([hx, hy]) => ({ ...positionOfNode(hx, hy), node: terrain.nodeAt(hx, hy) }));
}

it('answers the walkers whose route bounds meet a box in query order, scanned or indexed, as routes change', () => {
  const sim = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(MAP_NODES, MAP_NODES) });
  const { world } = sim;
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('expected a mapped world');
  const walk = (nodes: readonly (readonly [number, number])[]): Entity => {
    const e = world.create();
    const [first] = nodes;
    world.add(e, Position, positionOfNode(first?.[0] ?? 0, first?.[1] ?? 0));
    world.add(e, PathFollow, { index: 0, legElapsed: 0, legCost: 0 });
    world.add(e, PathRoute, { waypoints: routeOf(terrain, nodes) });
    return e;
  };
  const near = walk([
    [10, 10],
    [12, 12],
  ]);
  const far = walk([
    [150, 150],
    [152, 152],
  ]);
  // Across the whole map: past what one walker's buckets hold.
  walk([
    [5, 5],
    [190, 190],
  ]);
  walk([
    [70, 10],
    [70, 80],
  ]);
  const scan = (nodes: readonly (readonly [number, number])[]): Entity[] => {
    const closed = nodeBoundsOf(
      terrain,
      nodes.map(([hx, hy]) => terrain.nodeAt(hx, hy)),
    );
    const met: Entity[] = [];
    for (const e of world.query(PathFollow, PathRoute, Position)) {
      const box = routeBoundsOf(terrain, world.get(e, PathRoute).waypoints);
      if (
        box.minX <= closed.maxX &&
        closed.minX <= box.maxX &&
        box.minY <= closed.maxY &&
        closed.minY <= box.maxY
      )
        met.push(e);
    }
    // The first lookup after a route change scans; the next, over the same routes, reads the index.
    expect(walkersWhoseRoutesMeet(world, terrain, closed)).toEqual(met);
    expect(walkersWhoseRoutesMeet(world, terrain, closed)).toEqual(met);
    return met;
  };
  const boxes = [
    [[11, 11]],
    [[151, 151]],
    [[70, 40]],
    [[100, 3]],
    [
      [0, 0],
      [199, 199],
    ],
  ] as const;
  for (const box of boxes) scan(box);
  expect(scan([[11, 11]])).toContain(near);
  // Set: a fresh route replaces the stored one.
  world.add(far, PathRoute, {
    waypoints: routeOf(terrain, [
      [151, 10],
      [153, 12],
    ]),
  });
  expect(scan([[152, 11]])).toContain(far);
  // Cut: the stored route's stops are replaced in place.
  world.mut(far, PathRoute).waypoints = routeOf(terrain, [
    [10, 11],
    [12, 13],
  ]);
  expect(scan([[11, 11]])).toContain(far);
  world.remove(near, PathFollow);
  expect(scan([[11, 11]])).not.toContain(near);
  world.add(near, PathFollow, { index: 0, legElapsed: 0, legCost: 0 });
  expect(scan([[11, 11]])).toContain(near);
  world.remove(far, Position);
  expect(scan([[11, 11]])).not.toContain(far);
  world.destroy(near);
  expect(scan([[11, 11]])).not.toContain(near);
  for (const box of boxes) scan(box);
});
