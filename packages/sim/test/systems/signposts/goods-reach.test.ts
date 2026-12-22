import { describe, expect, it } from 'vitest';
import { Owner, Position, ResourceFootprint, Signpost, Stockpile } from '../../../src/components/index.js';
import { positionOfNode } from '../../../src/nav/halfcell.js';
import { floodReach, reachContains } from '../../../src/nav/range-search.js';
import { buildTerrainGraph } from '../../../src/nav/terrain/map.js';
import { Simulation } from '../../../src/simulation.js';
import { collectTargets, nearestStoreHolding } from '../../../src/systems/settlers/targets/index.js';
import { GroupCoverage } from '../../../src/systems/signposts/group-coverage.js';
import { signpostLinksSystem } from '../../../src/systems/signposts/links.js';
import { createSignpost } from '../../../src/systems/signposts/placement.js';
import { goodsSearchLimitAt } from '../../../src/systems/signposts/reach.js';
import { GOODS_SEARCH_SPAN } from '../../../src/systems/signposts/terrain-reach.js';
import { collectSupplyTally } from '../../../src/systems/stores/index.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap, roughNodeMap } from '../../fixtures/terrain.js';

const empty = { size: 0, has: () => false };

describe('terrain-aware goods reach', () => {
  it('answers coverage as a fresh one does after a block lands beside its posts', () => {
    // Resistance 5 spends the 80-point budget within 16 steps, so each post reads about 17 nodes around it.
    const sim = new Simulation({ seed: 1, content: testContent(), map: roughNodeMap(300, 100, () => 5) });
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('terrain');
    const posts = [40, 70, 100, 130].map((hx) => {
      const entity = sim.world.create();
      sim.world.add(entity, Owner, { player: 0 });
      sim.world.add(entity, Position, positionOfNode(hx, 30));
      sim.world.add(entity, Signpost, { links: [] });
      return { entity, hx, hy: 30, group: 0 };
    });
    const coverage = new GroupCoverage(sim.world, sim.content, terrain, posts, GOODS_SEARCH_SPAN);
    expect(coverage.covers(100, 30, 0)).toBe(true);
    const block = sim.world.create();
    sim.world.add(block, Position, positionOfNode(145, 30));
    sim.world.add(block, ResourceFootprint, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
    expect(coverage.covers(100, 30, 1)).toBe(true);
    const fresh = new GroupCoverage(sim.world, sim.content, terrain, posts, GOODS_SEARCH_SPAN);
    for (let hx = 90; hx < 160; hx++) expect(coverage.covers(hx, 30, 1)).toBe(fresh.covers(hx, 30, 1));
    expect(coverage.covers(145, 30, 1)).toBe(false);
  });
  it('uses the strict 40-node boundary on plain land and a smaller reach on resistant ground', () => {
    const grass = buildTerrainGraph(testContent(), grassNodeMap(120, 100));
    const area = floodReach(grass, empty, 50, 50, 40).area;
    expect(reachContains(area, 89, 50)).toBe(true);
    expect(reachContains(area, 90, 50)).toBe(false);
    const rough = buildTerrainGraph(
      testContent(),
      roughNodeMap(120, 100, () => 5),
    );
    const short = floodReach(rough, empty, 50, 50, 40).area;
    expect(reachContains(short, 66, 50)).toBe(true);
    expect(reachContains(short, 67, 50)).toBe(false);
    rough.syncRoads(
      1,
      Array.from({ length: 40 }, (_, i) => rough.nodeAt(50 + i, 50)),
    );
    expect(reachContains(floodReach(rough, empty, 50, 50, 40).area, 89, 50)).toBe(true);
  });

  it('rejects nearby goods behind an obstacle whose only detour exceeds the search budget', () => {
    const terrain = buildTerrainGraph(testContent(), grassNodeMap(100, 110));
    const wall = new Set(Array.from({ length: 95 }, (_, y) => terrain.nodeAt(40, y)));
    const area = floodReach(terrain, wall, 30, 20, 40).area;
    expect(reachContains(area, 35, 20)).toBe(true);
    expect(reachContains(area, 45, 20)).toBe(false);
    wall.delete(terrain.nodeAt(40, 20));
    expect(reachContains(floodReach(terrain, wall, 30, 20, 40).area, 45, 20)).toBe(true);
  });

  it('updates existing links and goods reach when an obstacle appears and disappears, without owner-churn invalidation', () => {
    const sim = new Simulation({ seed: 1, content: testContent(), map: grassNodeMap(130, 100) });
    sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
    sim.step();
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('terrain');
    const a = createSignpost(sim.world, terrain, terrain.nodeAt(35, 30), 0, sim.content);
    const b = createSignpost(sim.world, terrain, terrain.nodeAt(65, 30), 0, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(a, Signpost).links).toEqual([b]);
    const first = sim.signpostReach(0);
    const unrelated = sim.world.create();
    sim.world.add(unrelated, Owner, { player: 0 });
    signpostLinksSystem(sim.world, ctxOf(sim));
    expect(sim.signpostReach(0)).toBe(first);
    const limit = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    expect(limit?.allowsNode(terrain.nodeAt(95, 30))).toBe(true);
    const barrier = sim.world.create();
    sim.world.add(barrier, Position, positionOfNode(50, 0));
    sim.world.add(barrier, ResourceFootprint, {
      walk: Array.from({ length: 100 }, (_, dy) => ({ dx: 0, dy })),
      build: [],
      work: [],
    });
    signpostLinksSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(a, Signpost).links).toEqual([]);
    expect(sim.world.get(b, Signpost).links).toEqual([]);
    expect(
      goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30)?.allowsNode(terrain.nodeAt(95, 30)),
    ).toBe(false);
    const goods = sim.world.create();
    sim.world.add(goods, Position, positionOfNode(65, 30));
    sim.world.add(goods, Stockpile, { amounts: new Map([[1, 5]]) });
    const targets = collectTargets(sim.world, ctxOf(sim), terrain);
    expect(
      nearestStoreHolding(
        targets.bands,
        sim.world,
        terrain.nodeAt(35, 30),
        terrain.nodeAt(35, 30),
        1,
        0,
        collectSupplyTally(sim.world),
      ),
    ).toBeNull();
    const cut = sim.signpostReach(0);
    expect(cut?.posts.every((p) => !reachContains(p.area, 50, 30))).toBe(true);
    sim.world.destroy(barrier);
    signpostLinksSystem(sim.world, ctxOf(sim));
    expect(sim.world.get(a, Signpost).links).toEqual([b]);
    expect(
      nearestStoreHolding(
        collectTargets(sim.world, ctxOf(sim), terrain).bands,
        sim.world,
        terrain.nodeAt(35, 30),
        terrain.nodeAt(35, 30),
        1,
        0,
        collectSupplyTally(sim.world),
      ),
    ).toBe(goods);
    expect(sim.world.verifyCaches()).toEqual([]);
  });
});
