import { hexDistanceBetween } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { GOODS_SEARCH_RANGE_NODES, Position, ResourceFootprint } from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { nodeHxOfPosition, nodeHyOfPosition, positionOfNode } from '../../../src/nav/halfcell.js';
import { intersectReach, reachBox, reachContains, searchReach } from '../../../src/nav/range-search.js';
import type { NodeId, TerrainGraph } from '../../../src/nav/terrain/index.js';
import { Simulation } from '../../../src/simulation.js';
import { walkBlockMask } from '../../../src/systems/footprint/walk-block-mask.js';
import { layRoad, liftRoad } from '../../../src/systems/roads/index.js';
import { signpostLinksSystem } from '../../../src/systems/signposts/links.js';
import { networkLimitAt, signpostNetwork } from '../../../src/systems/signposts/network.js';
import { createSignpost, razeSignpost } from '../../../src/systems/signposts/placement.js';
import { GenerationalCache, goodsReachAt, goodsSearchLimitAt } from '../../../src/systems/signposts/reach.js';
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
  const local = searchReach(terrain, blocked, hx, hy, RANGE);
  const posts = signpostNetwork(sim.world).get(player) ?? [];
  const caught = new Set(posts.filter((p) => reachContains(local, p.hx, p.hy)).map((p) => p.group));
  const coverage = posts
    .filter((p) => caught.has(p.group))
    .map((p) => searchReach(terrain, blocked, p.hx, p.hy, RANGE));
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

  it('follows a group gaining and losing posts, and changing members at an unchanged count', () => {
    const { sim, terrain } = navigableSim(320, 100);
    const post = (hx: number) => createSignpost(sim.world, terrain, terrain.nodeAt(hx, 30), 0, sim.content);
    const allows = (hx: number) => {
      signpostLinksSystem(sim.world, ctxOf(sim));
      return goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30)?.allowsNode(
        terrain.nodeAt(hx, 30),
      );
    };
    post(35);
    const b = post(65);
    post(135);
    expect(allows(170)).toBe(false);
    const bridge = post(100);
    expect(allows(170)).toBe(true);
    razeSignpost(sim.world, bridge);
    expect(allows(170)).toBe(false);
    post(100);
    razeSignpost(sim.world, b);
    // Three posts again, but the start's group is now the lone post at 35.
    expect(allows(80)).toBe(false);
    expect(allows(170)).toBe(false);
  });

  it('throws when asked after a world write moved the reach key', () => {
    const { sim, terrain } = navigableSim(200, 100);
    createSignpost(sim.world, terrain, terrain.nodeAt(40, 30), 0, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const limit = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    if (limit === null) throw new Error('signpost navigation is on');
    sim.world.create(); // a write that leaves the key alone
    expect(limit.allowsNode(terrain.nodeAt(25, 30))).toBe(true);
    blockNodes(sim, 150, 80, [{ dx: 0, dy: 0 }]);
    expect(() => limit.allowsNode(terrain.nodeAt(25, 30))).toThrow(/reach key moved/);
    expect(() => limit.mayAllowNear?.(25, 30, 1)).toThrow(/reach key moved/);
  });

  it('answers a spot asked again after a mask change as a fresh limit does', () => {
    const { sim, terrain } = navigableSim(200, 100);
    createSignpost(sim.world, terrain, terrain.nodeAt(40, 30), 0, sim.content);
    createSignpost(sim.world, terrain, terrain.nodeAt(70, 30), 0, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const before = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    expect(expectLimitMatchesRule(sim, terrain, 0, 20, 30)).toBeGreaterThan(0);
    // A wall between the spot and the first post: the network stands, the catch moves.
    const wall = Array.from({ length: 2 * RANGE }, (_, i) => ({ dx: 0, dy: i - RANGE }));
    blockNodes(sim, 30, 30, wall);
    const after = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    expect(after).not.toBe(before);
    expectLimitMatchesRule(sim, terrain, 0, 20, 30);
  });

  it("answers as a fresh limit after another player's post moved the network", () => {
    const { sim, terrain } = navigableSim(240, 100);
    createSignpost(sim.world, terrain, terrain.nodeAt(40, 30), 0, sim.content);
    createSignpost(sim.world, terrain, terrain.nodeAt(70, 30), 0, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const before = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    const ownPosts = signpostNetwork(sim.world).get(0);
    createSignpost(sim.world, terrain, terrain.nodeAt(50, 60), 1, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    expect(signpostNetwork(sim.world).get(0)).toBe(ownPosts);
    const after = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    expect(after).not.toBe(before);
    expect(expectLimitMatchesRule(sim, terrain, 0, 20, 30)).toBeGreaterThan(0);
  });

  it("rebases a held limit across another player's post, then builds anew once an own post moves", () => {
    const { sim, terrain } = navigableSim(240, 100);
    createSignpost(sim.world, terrain, terrain.nodeAt(40, 30), 0, sim.content);
    const moving = createSignpost(sim.world, terrain, terrain.nodeAt(70, 30), 0, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const first = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    createSignpost(sim.world, terrain, terrain.nodeAt(50, 60), 1, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const rebased = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    expect(rebased).not.toBe(first);
    expect(rebased?.sites).toBe(first?.sites);
    expect(expectLimitMatchesRule(sim, terrain, 0, 20, 30)).toBeGreaterThan(0);

    razeSignpost(sim.world, moving);
    createSignpost(sim.world, terrain, terrain.nodeAt(60, 36), 0, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const moved = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    expect(moved?.sites).not.toBe(first?.sites);
    expect(expectLimitMatchesRule(sim, terrain, 0, 20, 30)).toBeGreaterThan(0);
  });

  it('rules a neighbourhood out by hex distance and group bounds alone, off the map edge too', () => {
    const { sim, terrain } = navigableSim(240, 100);
    const [px, py] = [30, 3];
    createSignpost(sim.world, terrain, terrain.nodeAt(px, py), 0, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const [hx, hy] = [4, 2];
    const limit = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, hx, hy);
    if (limit?.mayAllowNear === undefined) throw new Error('a goods search limit answers neighbourhoods');
    const group = reachBox(terrain, px, py, RANGE);
    const RADIUS = 3;
    const MARGIN = RANGE + 2 * RADIUS;
    for (let y = -MARGIN; y < MARGIN; y++)
      for (let x = -MARGIN; x < group.maxX + MARGIN; x++) {
        const expected =
          hexDistanceBetween(hx, hy, x, y) < RANGE + RADIUS ||
          (x >= group.minX - RADIUS &&
            x <= group.maxX + RADIUS &&
            y >= group.minY - RADIUS &&
            y <= group.maxY + RADIUS);
        expect(limit.mayAllowNear(x, y, RADIUS), `(${x}, ${y})`).toBe(expected);
      }
  });

  it('keeps a signpost confinement and a goods search sound when one gate rules a neighbourhood out', () => {
    const { sim, terrain } = navigableSim(240, 100);
    createSignpost(sim.world, terrain, terrain.nodeAt(40, 30), 0, sim.content);
    createSignpost(sim.world, terrain, terrain.nodeAt(70, 30), 0, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const confinement = networkLimitAt(sim.world, terrain, 0, 150, 30);
    const goods = goodsSearchLimitAt(sim.world, sim.content, terrain, 0, 20, 30);
    if (confinement === null || goods === null) throw new Error('signpost navigation is on');
    expect(confinement.mayAllowNear).toBeDefined();
    const both = intersectReach(confinement, goods);
    const near = both?.mayAllowNear;
    if (both === undefined || near === undefined) throw new Error('the intersection answers neighbourhoods');
    const RADIUS = 2;
    const STEP = 4;
    let ruledOut = 0;
    for (let y = 0; y < terrain.height; y += STEP)
      for (let x = 0; x < terrain.width; x += STEP) {
        if (near(x, y, RADIUS)) continue;
        ruledOut++;
        for (let dy = -RADIUS; dy <= RADIUS; dy++)
          for (let dx = Math.abs(dy) - RADIUS; dx <= RADIUS - Math.abs(dy); dx++) {
            if (terrain.inBounds(x + dx, y + dy))
              expect(both.allowsNode(terrain.nodeAt(x + dx, y + dy))).toBe(false);
          }
      }
    expect(ruledOut).toBeGreaterThan(0);
    // Each side alone would admit a node the other rules out.
    expect(near(130, 30, RADIUS)).toBe(false);
    expect(near(10, 30, RADIUS)).toBe(false);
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

describe('goods search limit on zero-resistance ground', () => {
  it('catches a group only through a post its own search can mark, from a spot any flood can start on', () => {
    // A flood starts on walkable ground of zero resistance but never enters or marks it.
    const zero = new Set(['40,30', '20,100']);
    const { sim, terrain } = navigableSim(240, 130, (hx, hy) => (zero.has(`${hx},${hy}`) ? 0 : 1));
    for (const [hx, hy] of [
      [40, 30],
      [70, 30],
      [40, 100],
      [70, 100],
    ] as const)
      createSignpost(sim.world, terrain, terrain.nodeAt(hx, hy), 0, sim.content);
    signpostLinksSystem(sim.world, ctxOf(sim));
    const groupOf = (hx: number, hy: number) =>
      signpostNetwork(sim.world)
        .get(0)
        ?.find((p) => p.hx === hx && p.hy === hy)?.group;
    expect(groupOf(40, 30)).toBe(groupOf(70, 30));
    expect(groupOf(40, 100)).toBe(groupOf(70, 100));
    expect(groupOf(40, 30)).not.toBe(groupOf(40, 100));
    const allows = (hx: number, hy: number, x: number) =>
      goodsSearchLimitAt(sim.world, sim.content, terrain, 0, hx, hy)?.allowsNode(terrain.nodeAt(x, hy));
    // The post at (40, 30) marks the spot, but the spot's search cannot mark that post.
    expect(allows(20, 30, 100)).toBe(false);
    // The spot at (20, 100) marks the post at (40, 100), whose search cannot mark the spot.
    expect(allows(20, 100, 100)).toBe(true);
    expectLimitMatchesRule(sim, terrain, 0, 20, 30);
    expectLimitMatchesRule(sim, terrain, 0, 20, 100);
  });
});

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

describe('held goods reach', () => {
  it('answers anew when a blocked start opens', () => {
    const { sim, terrain } = navigableSim(200, 100);
    const read = () => goodsReachAt(sim.world, sim.content, terrain, 60, 40);
    const stone = blockNodes(sim, 60, 40, [{ dx: 0, dy: 0 }]);
    const shut = read();
    expect(reachContains(shut, 60, 40)).toBe(false);
    expect(reachContains(shut, 61, 40)).toBe(false);
    sim.world.destroy(stone);
    expect(reachContains(read(), 61, 40)).toBe(true);
  });

  it('matches a fresh flood after blocks and roads change on the ring just outside its entered nodes', () => {
    const { sim, terrain } = navigableSim(200, 120, () => 4);
    const [hx, hy] = [80, 60];
    const fresh = () =>
      searchReach(
        terrain,
        walkBlockMask(sim.world, { content: sim.content }, terrain).levelled(),
        hx,
        hy,
        RANGE,
      );
    const held = goodsReachAt(sim.world, sim.content, terrain, hx, hy);
    // Resistance 4 spends the budget within 19 steps, so the ring 20 nodes out is inspected, not entered.
    const ring: NodeId[] = [
      terrain.nodeAt(hx + 20, hy),
      terrain.nodeAt(hx - 20, hy),
      terrain.nodeAt(hx, hy + 20),
    ];
    expect(reachContains(held, hx + 20, hy)).toBe(true);
    blockNodes(sim, hx + 20, hy, [{ dx: 0, dy: 0 }]);
    const blocked = goodsReachAt(sim.world, sim.content, terrain, hx, hy);
    expect(blocked.cells).toEqual(fresh().cells);
    expect(reachContains(blocked, hx + 20, hy)).toBe(false);
    layRoad(sim.world, terrain, ring.slice(1));
    expect(goodsReachAt(sim.world, sim.content, terrain, hx, hy).cells).toEqual(fresh().cells);
    layRoad(
      sim.world,
      terrain,
      Array.from({ length: 31 }, (_, i) => terrain.nodeAt(hx - i, hy)),
    );
    const roadOut = goodsReachAt(sim.world, sim.content, terrain, hx, hy);
    expect(roadOut.cells).toEqual(fresh().cells);
    expect(reachContains(roadOut, hx - 30, hy)).toBe(true);
  });
});

describe('generational cache', () => {
  const CAP = 2;

  it('retires the old generation whole once the young one fills, keeping what a read promoted', () => {
    const cache = new GenerationalCache<string>(CAP);
    cache.set(1, 'a');
    cache.set(2, 'b');
    cache.set(3, 'c'); // young full: {1, 2} turns old, {3} is young
    expect(cache.get(1)).toBe('a'); // promoted into the young generation, which is now full
    cache.set(4, 'd'); // retires {1, 2}; the promoted 1 lives on in the new old generation
    expect(cache.get(2)).toBeUndefined();
    expect(cache.get(1)).toBe('a');
    expect(cache.get(3)).toBe('c');
    expect(cache.get(4)).toBe('d');
  });

  it('answers a rewritten key with the young value over a stale old copy', () => {
    const cache = new GenerationalCache<string>(CAP);
    cache.set(1, 'old');
    cache.set(2, 'b');
    cache.set(3, 'c'); // {1, 2} turns old
    cache.set(1, 'new');
    expect(cache.get(1)).toBe('new');
  });
});
