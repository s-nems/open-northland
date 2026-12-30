import { describe, expect, it } from 'vitest';
import {
  buildTerrainGraph,
  findPath,
  type NodeId,
  type TerrainGraph,
  type TerrainMap,
} from '../../src/index.js';
import { findPathWithin, joinCorridor, POCKET_PROBE_MAX_EXPLORED } from '../../src/nav/pathfinding/index.js';
import { testContent } from '../fixtures/content.js';

/**
 * Unit tests for A* on the terrain HALF-CELL ADJACENCY GRAPH. The fixture's landscape table has
 * typeId 0 = grass (walkable) and 1 = water (not walkable). Grids here are authored directly at
 * NODE resolution (the `2W×2H` lattice - edges: E/W (±1,0) @ ½ and the four row-crossing edges, each a
 * quarter column sideways, @ ≈0.375). These pin route correctness
 * AND the deterministic, history-independent tie-breaking the lockstep replay invariant depends on.
 */

const GRASS = 0;
const WATER = 1;

/** Build a graph from a row-major NODE typeId grid (0=grass, 1=water). */
function grid(width: number, height: number, typeIds: number[]): TerrainGraph {
  const map: TerrainMap = { resolution: 'half-cell', width, height, typeIds };
  return buildTerrainGraph(testContent(), map);
}

/** An all-grass node grid. */
function open(width: number, height: number): TerrainGraph {
  return grid(width, height, new Array(width * height).fill(GRASS));
}

/** Map a path to (x,y) pairs for readable assertions. */
function coords(g: TerrainGraph, path: NodeId[] | null): Array<{ x: number; y: number }> | null {
  return path === null ? null : path.map((c) => g.coordsOf(c));
}

describe('findPath - endpoints and degenerate cases', () => {
  it('returns null when the goal is walkable but unreachable (walled off)', () => {
    // A 3x1 strip with a water node in the middle isolates the two grass ends (a 1-node-tall strip
    // has no diagonal or vertical edges to slip past it).
    const g = grid(3, 1, [GRASS, WATER, GRASS]);
    expect(findPath(g, g.nodeAt(0, 0), g.nodeAt(2, 0))).toBeNull();
  });
});

it('checks a blocked node only once per search and reopens it on the next query', () => {
  const g = open(7, 5);
  const start = g.nodeAt(1, 2);
  const middle = g.nodeAt(3, 2);
  const goal = g.nodeAt(5, 2);
  let checks = 0;
  let closed = true;
  const overlay = {
    size: 1,
    has(node: NodeId) {
      if (node !== middle) return false;
      checks++;
      return closed;
    },
  };
  const walk = () => findPathWithin(g, start, goal, overlay, { explored: 0 }, g.nodeCount);
  const detour = walk();
  expect(Array.isArray(detour)).toBe(true);
  expect(detour).not.toContain(middle);
  expect(checks).toBe(1);

  closed = false;
  expect(walk()).toContain(middle);
  expect(checks).toBe(2);
});

describe('findPath - shortest route on an open grid', () => {
  it('takes one row-crossing edge per half-row plus the half-columns those leave over', () => {
    const g = open(10, 8);
    const a = g.nodeAt(0, 0);
    const b = g.nodeAt(5, 3);
    const path = findPath(g, a, b);
    expect(path).not.toBeNull();
    // Eleven quarter columns east and three half-rows: three row-crossing edges cover three quarters,
    // four E steps the other eight - 7 steps, 8 nodes; no cheaper composition exists.
    expect(path?.length).toBe(8);
    expect(path?.[0]).toBe(a);
    expect(path?.[path.length - 1]).toBe(b);
  });

  it('a screen-straight diagonal target is reached along one heading (a straight line)', () => {
    // (0,0) -> (2,4) lies exactly down-right on screen: four SE edges, each a quarter column east, the
    // only walk of four row-crossing edges that ends there.
    const g = open(5, 5);
    const path = findPath(g, g.nodeAt(0, 0), g.nodeAt(2, 4));
    expect(coords(g, path)).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 2 },
      { x: 1, y: 3 },
      { x: 2, y: 4 },
    ]);
  });

  it('a straight-down-the-screen target zigzags a quarter column either side of the line', () => {
    // (2,0) -> (2,4): four row-crossing edges, alternating SW and SE; every such walk ties, and the
    // line-deviation key keeps it within a quarter column of the line.
    const g = open(5, 5);
    const path = findPath(g, g.nodeAt(2, 0), g.nodeAt(2, 4));
    expect(coords(g, path)).toEqual([
      { x: 2, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 1, y: 3 },
      { x: 2, y: 4 },
    ]);
  });

  it('slides a quarter column further to pass a blocked node at no cost, west winning the mirror tie', () => {
    // (2,0) -> (2,4) with water at (2,2): the walk takes (1,2) instead, still four row-crossing edges.
    // The mirror slide through (3,2) ties on cost and line deviation, so the cell id pins the WEST one -
    // a pinned canonical pick (a moved expectation here is a lockstep replay-compatibility event).
    const typeIds = new Array(25).fill(GRASS);
    typeIds[2 * 5 + 2] = WATER;
    const g = grid(5, 5, typeIds);
    const path = findPath(g, g.nodeAt(2, 0), g.nodeAt(2, 4));
    expect(coords(g, path)).toEqual([
      { x: 2, y: 0 },
      { x: 1, y: 1 },
      { x: 1, y: 2 },
      { x: 1, y: 3 },
      { x: 2, y: 4 },
    ]);
  });
});

describe('findPath - routes around obstacles', () => {
  it('detours under a water wall through its gap and never enters water', () => {
    // 6×6 nodes; a water wall fills column hx=3 for hy 0..3, open below (hy 4..5). A route
    // (0,2) -> (5,2) must drop below the wall and climb back.
    const typeIds = new Array(36).fill(GRASS);
    for (let hy = 0; hy <= 3; hy++) typeIds[hy * 6 + 3] = WATER;
    const g = grid(6, 6, typeIds);
    const path = findPath(g, g.nodeAt(0, 2), g.nodeAt(5, 2));
    expect(path).not.toBeNull();
    const cells = coords(g, path) ?? [];
    for (const c of cells) {
      expect(g.isWalkable(g.nodeAt(c.x, c.y))).toBe(true);
      // The wall column is only ever crossed below the wall.
      if (c.x === 3) expect(c.y).toBeGreaterThanOrEqual(4);
    }
    expect(cells[0]).toEqual({ x: 0, y: 2 });
    expect(cells[cells.length - 1]).toEqual({ x: 5, y: 2 });
  });
});

describe('findPath - deterministic tie-breaking', () => {
  it('keeps the blocked-START step-off exemption with an overlay in play', () => {
    const g = open(10, 10);
    const start = g.nodeAt(5, 5);
    const blocked = new Set<NodeId>([start]);
    expect(findPath(g, start, g.nodeAt(8, 5), blocked)).not.toBeNull();
  });

  it('reaches a goal whose only way in is the edge from the blocked start, at pocket cost', () => {
    // The goal's five other edges are blocked; the one left leads to the walker's own blocked node, which
    // the step-off exemption lets it leave. The goal side re-admits that start and proves the route at
    // the pocket's size, so no forward flood of the grid runs first.
    const g = open(80, 80);
    const start = g.nodeAt(41, 41);
    const goal = g.nodeAt(41, 40); // the start's NW neighbour, straight up from an odd row
    const blocked = new Set<NodeId>([start]);
    for (const [x, y] of [
      [42, 40],
      [40, 40],
      [41, 39],
      [40, 39],
      [40, 41],
    ] as const) {
      blocked.add(g.nodeAt(x, y));
    }
    const stats = { explored: 0 };
    expect(findPath(g, start, goal, blocked, stats)).toEqual([start, goal]);
    expect(stats.explored).toBeLessThanOrEqual(POCKET_PROBE_MAX_EXPLORED);
  });

  it('answers as one unguarded forward search under random overlays with a blocked start', () => {
    const size = 24;
    const g = open(size, size);
    let seed = 12345;
    const next = (bound: number): number => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % bound;
    };
    const trials = 400;
    const blockedPercent = 40;
    for (let trial = 0; trial < trials; trial++) {
      const blocked = new Set<NodeId>();
      for (let node = 0; node < g.nodeCount; node++) {
        if (next(100) < blockedPercent) blocked.add(node as NodeId);
      }
      const start = g.nodeAt(next(size), next(size));
      const goal = g.nodeAt(next(size), next(size));
      blocked.add(start);
      blocked.delete(goal);
      const forward = findPathWithin(g, start, goal, blocked, { explored: 0 }, Number.POSITIVE_INFINITY);
      expect(findPath(g, start, goal, blocked)).toEqual(typeof forward === 'string' ? null : forward);
    }
  });

  it('breaks a cost-tie between equal lattice routes canonically (a pinned pick)', () => {
    // Open 6×6, (1,1) -> (3,3): two row-crossing edges and one half-column, reachable by equal-cost
    // step orders. The canonical (f, h, dev, cell-id) tie-break picks ONE of them history-independently -
    // the h key settles it (the half-column first leaves the smaller remaining heuristic). This pins that
    // pick - a moved expectation here means the lockstep path choice changed, which is a
    // replay-compatibility event, not a style nit.
    const g = open(6, 6);
    const path = findPath(g, g.nodeAt(1, 1), g.nodeAt(3, 3));
    expect(coords(g, path)).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 2 },
      { x: 3, y: 3 },
    ]);
  });
});

describe('joinCorridor - a group member borrowing a routed corridor', () => {
  const LEAD_ROW = 10;
  const FOLLOWER_ROW = 30;
  /** Far enough for a hop across the twenty half-rows between the lead's row and the follower's. */
  const NEAR = 24;

  /** Every consecutive pair of `path` is a pathfinder edge under `blocked`. */
  function isWalkablePath(g: TerrainGraph, path: readonly NodeId[], blocked: ReadonlySet<NodeId>): boolean {
    return path.every((node, i) => {
      const previous = path[i - 1];
      return previous === undefined || g.steps(previous, blocked).some((step) => step.node === node);
    });
  }

  function lead(g: TerrainGraph): NodeId[] {
    const corridor = findPath(g, g.nodeAt(10, LEAD_ROW), g.nodeAt(150, LEAD_ROW));
    if (corridor === null) throw new Error('the lead routes');
    return corridor;
  }

  it('joins an open corridor with a walkable route from its own start to its own goal', () => {
    const g = open(160, 60);
    const start = g.nodeAt(12, FOLLOWER_ROW);
    const goal = g.nodeAt(148, FOLLOWER_ROW);
    const joined = joinCorridor(g, lead(g), start, goal, new Set<NodeId>(), { explored: 0 }, NEAR);
    expect(joined?.[0]).toBe(start);
    expect(joined?.at(-1)).toBe(goal);
    expect(isWalkablePath(g, joined ?? [], new Set())).toBe(true);
  });
});
