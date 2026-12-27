import { hexDistanceBetween } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { GOODS_SEARCH_RANGE_NODES, Position, ResourceFootprint } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition, positionOfNode } from '../../../src/nav/halfcell.js';
import { floodReach, reachContains } from '../../../src/nav/range-search.js';
import type { NodeId, TerrainGraph } from '../../../src/nav/terrain/index.js';
import { Simulation } from '../../../src/simulation.js';
import { walkBlockMask } from '../../../src/systems/footprint/walk-block-mask.js';
import { layRoad, liftRoad } from '../../../src/systems/roads/index.js';
import { signpostLinksSystem } from '../../../src/systems/signposts/links.js';
import { signpostNetwork } from '../../../src/systems/signposts/network.js';
import { createSignpost, razeSignpost } from '../../../src/systems/signposts/placement.js';
import { goodsSearchLimitAt } from '../../../src/systems/signposts/reach.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap, roughNodeMap } from '../../fixtures/terrain.js';

const RANGE = GOODS_SEARCH_RANGE_NODES;
/** Every how many nodes a whole-map comparison samples, on both axes. */
const SAMPLE_STEP = 3;

function navigableSim(width: number, height: number, roughness?: (hx: number, hy: number) => number) {
  const sim = new Simulation({
    seed: 1,
    content: testContent(),
    map: roughness === undefined ? grassNodeMap(width, height) : roughNodeMap(width, height, roughness),
  });
  sim.enqueueSetup({ kind: 'setSignpostNavigation', enabled: true });
  sim.step();
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('terrain');
  return { sim, terrain };
}

function blockNodes(sim: Simulation, hx: number, hy: number, cells: { dx: number; dy: number }[]): Entity {
  const id = sim.world.create();
  sim.world.add(id, Position, positionOfNode(hx, hy));
  sim.world.add(id, ResourceFootprint, { walk: cells, build: [], work: [] });
  return id;
}

/** The goods search rule spelled out eagerly from fresh floods: the local reach, plus every group of the
 *  player with a post inside it. */
function eagerAllows(sim: Simulation, terrain: TerrainGraph, player: number, hx: number, hy: number) {
  const blocked = walkBlockMask(sim.world, { content: sim.content }, terrain).levelled();
  const local = floodReach(terrain, blocked, hx, hy, RANGE).area;
  const posts = signpostNetwork(sim.world).get(player) ?? [];
  const caught = new Set(posts.filter((p) => reachContains(local, p.hx, p.hy)).map((p) => p.group));
  const coverage = posts
    .filter((p) => caught.has(p.group))
    .map((p) => floodReach(terrain, blocked, p.hx, p.hy, RANGE).area);
  return (x: number, y: number) =>
    reachContains(local, x, y) || coverage.some((area) => reachContains(area, x, y));
}

function expectLimitMatchesRule(
  sim: Simulation,
  terrain: TerrainGraph,
  player: number,
  hx: number,
  hy: number,
) {
  const limit = goodsSearchLimitAt(sim.world, sim.content, terrain, player, hx, hy);
  if (limit === null) throw new Error('signpost navigation is on');
  const rule = eagerAllows(sim, terrain, player, hx, hy);
  let allowed = 0;
  for (let y = 0; y < terrain.height; y += SAMPLE_STEP)
    for (let x = 0; x < terrain.width; x += SAMPLE_STEP) {
      const expected = rule(x, y);
      expect(limit.allowsNode(terrain.nodeAt(x, y)), `(${x}, ${y}) from (${hx}, ${hy})`).toBe(expected);
      if (expected) allowed++;
    }
  return allowed;
}

describe('goods search limit', () => {
  it('answers every node as the eager rule does over posts, groups, blockers and roads', () => {
    const { sim, terrain } = navigableSim(300, 160, (hx, hy) => 1 + ((hx * 7 + hy * 3) % 4));
    for (const [hx, hy] of [
      [40, 40],
      [70, 40],
      [100, 45],
      [200, 120],
      [230, 120],
    ] as const)
      createSignpost(sim.world, terrain, terrain.nodeAt(hx, hy), 0, sim.content);
    createSignpost(sim.world, terrain, terrain.nodeAt(60, 70), 1, sim.content);
    blockNodes(
      sim,
      85,
      0,
      Array.from({ length: 60 }, (_, dy) => ({ dx: 0, dy })),
    );
    layRoad(
      sim.world,
      terrain,
      Array.from({ length: 50 }, (_, i) => terrain.nodeAt(110 + i, 50)),
    );
    signpostLinksSystem(sim.world, ctxOf(sim));
    let allowed = 0;
    for (const [hx, hy] of [
      [30, 40],
      [75, 60],
      [120, 50],
      [210, 110],
      [150, 140],
    ] as const)
      allowed += expectLimitMatchesRule(sim, terrain, 0, hx, hy);
    expect(allowed).toBeGreaterThan(0);
  });

  it("never opens another player's group, even with its post inside the range", () => {
    const { sim, terrain } = navigableSim(240, 100);
    createSignpost(sim.world, terrain, terrain.nodeAt(40, 30), 1, sim.content);
    createSignpost(sim.world, terrain, terrain.nodeAt(70, 30), 1, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const far = terrain.nodeAt(100, 30);
    expect(goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30)?.allowsNode(far)).toBe(false);
    expect(goodsSearchLimitAt(sim.world, sim.content, terrain, 1, 20, 30)?.allowsNode(far)).toBe(true);
  });
});

/** A seeded linear congruential generator, so the property test replays exactly. */
function seededRandom(seed: number): (bound: number) => number {
  const MULTIPLIER = 1103515245;
  const INCREMENT = 12345;
  const MODULUS = 2 ** 31;
  let state = seed;
  return (bound) => {
    state = (state * MULTIPLIER + INCREMENT) % MODULUS;
    return Math.floor((state / MODULUS) * bound);
  };
}

describe('goods search limit under random world changes', () => {
  it('answers every asked node as fresh floods do while blockers, roads and posts come and go', () => {
    const WIDTH = 260;
    const HEIGHT = 140;
    const ROUNDS = 40;
    const SPOTS_PER_ROUND = 3;
    const NODES_PER_SPOT = 60;
    const BLOCKER_CELLS = 6;
    const ROAD_LENGTH = 12;
    const MARGIN = 10;
    const random = seededRandom(20261016);
    const { sim, terrain } = navigableSim(WIDTH, HEIGHT, (hx, hy) => 1 + ((hx * 5 + hy * 11) % 3));
    const node = () => [MARGIN + random(WIDTH - 2 * MARGIN), MARGIN + random(HEIGHT - 2 * MARGIN)] as const;
    const posts: Entity[] = [];
    const blockers: Entity[] = [];
    const roads: NodeId[][] = [];
    for (let i = 0; i < 10; i++) {
      const [hx, hy] = node();
      posts.push(
        createSignpost(sim.world, terrain, terrain.nodeAt(hx, hy), i % 3 === 0 ? 1 : 0, sim.content),
      );
    }
    signpostLinksSystem(sim.world, ctxOf(sim));
    let openedByGroups = 0;
    for (let round = 0; round < ROUNDS; round++) {
      const change = random(6);
      if (change <= 2 || blockers.length === 0) {
        const [hx, hy] = node();
        blockers.push(
          blockNodes(
            sim,
            hx,
            hy,
            Array.from({ length: BLOCKER_CELLS }, () => ({ dx: random(5) - 2, dy: random(5) - 2 })),
          ),
        );
      } else if (change === 3) {
        sim.world.destroy(blockers.splice(random(blockers.length), 1)[0] as Entity);
      } else if (change === 4) {
        const [hx, hy] = node();
        const road = Array.from({ length: ROAD_LENGTH }, (_, i) =>
          terrain.nodeAt(hx, Math.min(HEIGHT - 1, hy + i)),
        );
        if (roads.length > 0 && random(2) === 0) liftRoad(sim.world, terrain, roads.pop() ?? []);
        else {
          layRoad(sim.world, terrain, road);
          roads.push(road);
        }
      } else if (posts.length > 4 && random(2) === 0) {
        razeSignpost(sim.world, posts.splice(random(posts.length), 1)[0] as Entity);
      } else {
        const [hx, hy] = node();
        posts.push(createSignpost(sim.world, terrain, terrain.nodeAt(hx, hy), random(2), sim.content));
      }
      if (random(2) === 0) signpostLinksSystem(sim.world, ctxOf(sim));
      for (let s = 0; s < SPOTS_PER_ROUND; s++) {
        const [hx, hy] = node();
        const player = random(2);
        const limit = goodsSearchLimitAt(sim.world, sim.content, terrain, player, hx, hy);
        if (limit === null) throw new Error('signpost navigation is on');
        const rule = eagerAllows(sim, terrain, player, hx, hy);
        for (let n = 0; n < NODES_PER_SPOT; n++) {
          // Half the nodes around a post, where group coverage decides.
          const post = posts[random(posts.length)] as Entity;
          const at = sim.world.get(post, Position);
          const x =
            n % 2 === 0
              ? random(WIDTH)
              : Math.max(0, Math.min(WIDTH - 1, nodeHxOfPosition(at.x, at.y) + random(2 * RANGE) - RANGE));
          const y =
            n % 2 === 0
              ? random(HEIGHT)
              : Math.max(0, Math.min(HEIGHT - 1, nodeHyOfPosition(at.x, at.y) + random(2 * RANGE) - RANGE));
          const expected = rule(x, y);
          expect(
            limit.allowsNode(terrain.nodeAt(x, y)),
            `round ${round}: (${x}, ${y}) from (${hx}, ${hy})`,
          ).toBe(expected);
          if (expected && hexDistanceBetween(hx, hy, x, y) >= RANGE) openedByGroups++;
        }
      }
    }
    expect(openedByGroups).toBeGreaterThan(0);
  });
});
