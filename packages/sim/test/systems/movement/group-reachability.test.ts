import { describe, expect, it } from 'vitest';
import { Position } from '../../../src/components/index.js';
import { exportSaveGame, positionOfNode, restoreSimulation, Simulation } from '../../../src/index.js';
import type { BlockOverlay } from '../../../src/nav/block-overlay.js';
import type { NodeId, TerrainGraph } from '../../../src/nav/terrain/index.js';
import {
  stampResourceFootprintData,
  unstampResourceFootprint,
} from '../../../src/systems/footprint/index.js';
import { walkBlockMask } from '../../../src/systems/footprint/walk-block-mask.js';
import { GroupReachability } from '../../../src/systems/movement/group-reachability.js';
import {
  structureRouteSealed,
  structureSameRegion,
  structureStandable,
} from '../../../src/systems/movement/structure-route.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { LayeredBlocks } from '../../fixtures/layered-blocks.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

function fixture() {
  const sim = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(100, 40) });
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('missing terrain');
  const wall = sim.world.create();
  sim.world.add(wall, Position, positionOfNode(50, 0));
  stampResourceFootprintData(sim.world, wall, {
    walk: Array.from({ length: 40 }, (_, dy) => ({ dx: 0, dy })),
    build: [],
    work: [],
  });
  return {
    sim,
    terrain,
    wall,
    mask: walkBlockMask(sim.world, ctxOf(sim), terrain),
    reachability: new GroupReachability(terrain),
  };
}

/** Every standable node's region label under `blocked` by a full flood, 0 off every region. */
function floodRegions(terrain: TerrainGraph, blocked: BlockOverlay): Int32Array {
  const flood = new Int32Array(terrain.nodeCount);
  let label = 0;
  for (let seedNode = 0; seedNode < terrain.nodeCount; seedNode++) {
    const node = seedNode as NodeId;
    if (flood[node] !== 0 || !terrain.isWalkable(node) || blocked.has(node)) continue;
    label++;
    flood[node] = label;
    const queue = [node];
    for (let cursor = 0; cursor < queue.length; cursor++) {
      for (const step of terrain.steps(queue[cursor] as NodeId, blocked)) {
        if (flood[step.node] !== 0) continue;
        flood[step.node] = label;
        queue.push(step.node);
      }
    }
  }
  return flood;
}

describe('structural chase refusals', () => {
  it('reads the block lanes once per two-sided search and resets them for the next overlay', () => {
    const { terrain, mask, reachability } = fixture();
    const left = terrain.nodeAt(8, 8);
    const right = terrain.nodeAt(80, 8);
    const wall = mask.levelled();
    let reads = 0;
    const counted: BlockOverlay = {
      size: wall.size,
      has: (node) => wall.has(node),
      blockLanes: () => {
        reads++;
        return wall.blockLanes?.();
      },
    };
    expect(reachability.sameRegion(mask, counted, left, right)).toBe(false);
    expect(reads).toBe(1);
    expect(reachability.sameRegion(mask, new Set<NodeId>(), left, right)).toBe(true);
  });

  it('shares complete queue regions, joins them after a gap opens, and rebuilds them after closing', () => {
    const { sim, terrain, wall, mask, reachability } = fixture();
    const ctx = ctxOf(sim);
    const left = terrain.nodeAt(8, 8);
    const right = terrain.nodeAt(80, 8);
    reachability.rememberFailure(mask, mask.levelled(), left, right);
    expect(reachability.sameRegion(mask, mask.levelled(), left, right)).toBe(false);
    const same = (a: NodeId, b: NodeId) => structureSameRegion(sim.world, ctx, terrain, a, b);
    expect(same(left, right)).toBe(false);
    for (let y = 1; y < 35; y++) {
      expect(same(terrain.nodeAt(85, y), right)).toBe(true);
      expect(same(terrain.nodeAt(6, y), right)).toBe(false);
    }
    for (let y = 1; y < 35; y++) expect(same(terrain.nodeAt(6, y), left)).toBe(true);
    unstampResourceFootprint(sim.world, wall);
    expect(same(left, right)).toBe(true);
    stampResourceFootprintData(sim.world, wall, {
      walk: Array.from({ length: 40 }, (_, dy) => ({ dx: 0, dy })),
      build: [],
      work: [],
    });
    expect(same(left, right)).toBe(false);
    expect(structureStandable(sim.world, ctx, terrain, terrain.nodeAt(50, 8))).toBe(false);
    expect(same(terrain.nodeAt(50, 8), right)).toBe(false);
    const restored = restoreSimulation(exportSaveGame(sim), {
      content: sim.content,
      map: grassNodeMap(100, 40),
    });
    const coldTerrain = restored.terrain;
    if (coldTerrain === undefined) throw new Error('missing restored terrain');
    expect(structureSameRegion(restored.world, ctxOf(restored), coldTerrain, left, right)).toBe(false);
  });

  it('shares the sealed region across the army and retries after a breach', () => {
    const { sim, terrain, wall } = fixture();
    const ctx = ctxOf(sim);
    expect(structureRouteSealed(sim.world, ctx, terrain, terrain.nodeAt(4, 4), terrain.nodeAt(70, 4))).toBe(
      true,
    );
    for (let y = 5; y < 35; y++)
      expect(structureRouteSealed(sim.world, ctx, terrain, terrain.nodeAt(8, y), terrain.nodeAt(80, y))).toBe(
        true,
      );
    unstampResourceFootprint(sim.world, wall);
    expect(structureRouteSealed(sim.world, ctx, terrain, terrain.nodeAt(8, 8), terrain.nodeAt(80, 8))).toBe(
      false,
    );
    stampResourceFootprintData(sim.world, wall, {
      walk: Array.from({ length: 40 }, (_, dy) => ({ dx: 0, dy })),
      build: [],
      work: [],
    });
    expect(structureRouteSealed(sim.world, ctx, terrain, terrain.nodeAt(8, 8), terrain.nodeAt(80, 8))).toBe(
      true,
    );
    expect(structureRouteSealed(sim.world, ctx, terrain, terrain.nodeAt(50, 8), terrain.nodeAt(80, 8))).toBe(
      false,
    );
  });
});

describe('structural region predicate', () => {
  it('agrees with a full flood under scattered posts', () => {
    const { terrain, mask } = fixture();
    let seed = 7;
    // mulberry32: the same posts and pairs on every run.
    const next = (bound: number): number => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) % bound;
    };
    const posts = new Set<NodeId>();
    for (let i = 0; i < 1200; i++) posts.add(terrain.nodeAt(next(terrain.width), next(terrain.height)));
    for (let y = 0; y < terrain.height; y++) if (y !== 20) posts.add(terrain.nodeAt(25, y));
    const blocked = new LayeredBlocks([mask.levelled(), posts]);
    const flood = floodRegions(terrain, blocked);
    const reachability = new GroupReachability(terrain);
    let connected = 0;
    for (let i = 0; i < 400; i++) {
      const a = terrain.nodeAt(next(terrain.width), next(terrain.height));
      const b = terrain.nodeAt(next(terrain.width), next(terrain.height));
      const expected = flood[a] !== 0 && flood[a] === flood[b];
      if (expected) connected++;
      expect(reachability.sameRegion(mask, blocked, a, b)).toBe(expected);
    }
    // The sample must exercise both answers.
    expect(connected).toBeGreaterThan(50);
    expect(connected).toBeLessThan(350);
  });

  it('answers like a full flood when one held overlay cycles through three', () => {
    const { terrain, mask } = fixture();
    const column = (x: number, gapY?: number): NodeId[] =>
      Array.from({ length: terrain.height }, (_, y) => y)
        .filter((y) => y !== gapY)
        .map((y) => terrain.nodeAt(x, y));
    const gapY = 20;
    // A sealed left bank, an open field with a gap and a sealed right bank: a stale complete group from
    // one would refuse a crossing another allows.
    const overlays = [
      new LayeredBlocks([mask.levelled(), new Set(column(25))]),
      new LayeredBlocks([mask.levelled(), new Set(column(25, gapY))]),
      new LayeredBlocks([mask.levelled(), new Set(column(75))]),
    ];
    const floods = overlays.map((blocked) => floodRegions(terrain, blocked));
    const reachability = new GroupReachability(terrain, 1);
    const xs = [4, 20, 40, 60, 90];
    const rounds = 3;
    const answers = { connected: 0, apart: 0 };
    for (let round = 0; round < rounds; round++) {
      overlays.forEach((blocked, i) => {
        const flood = floods[i];
        if (flood === undefined) throw new Error('missing flood');
        for (const ax of xs) {
          for (const bx of xs) {
            const a = terrain.nodeAt(ax, 4 + round);
            const b = terrain.nodeAt(bx, 30 - round);
            const expected = flood[a] !== 0 && flood[a] === flood[b];
            answers[expected ? 'connected' : 'apart']++;
            expect(reachability.sameRegion(mask, blocked, a, b)).toBe(expected);
          }
        }
      });
    }
    expect(answers.connected).toBeGreaterThan(0);
    expect(answers.apart).toBeGreaterThan(0);
  });
});
