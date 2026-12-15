import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, Palisade, Position } from '../../src/components/index.js';
import type { Entity } from '../../src/ecs/world.js';
import {
  createLandscapeCountsCache,
  GROUND_FACT,
  type LandscapeCountsCache,
  NO_TAKER,
  NODE_FACT,
  type NodeFactsAnswer,
  nodeSetIndexOf,
  ONE,
  positionOfNode,
  releaseNodeFactsScratch,
  type ScriptLandscapeType,
  Simulation,
  type TerrainGraph,
} from '../../src/index.js';
import { createSignpost } from '../../src/systems/index.js';
import { removeLandscapes } from '../../src/systems/landscape/edits.js';
import { layRoad } from '../../src/systems/roads/index.js';
import { createVehicle } from '../../src/systems/vehicles/index.js';
import { lookBuiltBy, standingHouse } from '../fixtures/buildings.js';
import { withLooks } from '../fixtures/content/looks.js';
import { ctxOf } from '../fixtures/context.js';
import { settlerAt } from '../fixtures/settler.js';
import { waterColumnMap } from '../fixtures/terrain.js';
import { TREE_MAX_LEVEL, treeAt, treeContent } from '../fixtures/trees.js';

const VIKING = 1;
const P0 = 0;
const HANDCART = 1;
/** A hut whose walls take its anchor and which keeps the nodes round it free. */
const RING_HUT = 98;
/** A building of one node, walls and margin alike, whose placement answers for that node alone. */
const ONE_NODE_HUT = 97;
/** A building whose margin is one node and which has no walls, whose placement answers for that
 *  node as a margin's. */
const MARGIN_HUT = 96;
const ONE_NODE = [{ dx: 0, dy: 0 }];
/** A rock the map lays: its node blocks walking, the next one east keeps buildings off. */
const ROCK = 700;
const WALL: ScriptLandscapeType = {
  typeId: 691,
  walk: [{ dx: 0, dy: 0 }],
  build: [{ dx: 0, dy: 0 }],
  groups: [],
  wall: { maxHitpoints: 100, repairPerStrike: 3, construction: [{ goodType: 5, amount: 1 }] },
};
/** Cells: grass with one column of water. */
const CELLS = { width: 12, height: 6 };
const WATER_COLUMN = 10;
const WATER_NODE = { x: 2 * WATER_COLUMN, y: 4 };
const OPEN_NODE = { x: 2, y: 8 };
const ROCK_AT = { x: 4, y: 2 };
const TREE_AT = { x: 4, y: 6 };
const HUT_AT = { x: 10, y: 4 };
const SETTLER_AT = { x: 12, y: 8 };
const CART_AT = { x: 14, y: 2 };
const POST_AT = { x: 16, y: 8 };
const WALL_AT = { x: 2, y: 10 };
const ROAD_AT = { x: 8, y: 10 };

interface World {
  readonly sim: Simulation;
  readonly tree: Entity;
  readonly hut: Entity;
  readonly man: Entity;
  readonly cart: Entity;
  readonly post: Entity;
}

/** The fixture world, on `graph` when given: one another fixture world built; its landscape counts
 *  start from `landscapeCounts` when given. */
function world(graph?: TerrainGraph, landscapeCounts?: LandscapeCountsCache): World {
  const base = treeContent();
  const sim = new Simulation({
    ...(graph === undefined ? {} : { terrain: graph }),
    ...(landscapeCounts === undefined ? {} : { landscapeCounts }),
    seed: 1,
    content: parseContentSet(
      withLooks({
        ...base,
        buildings: [
          ...base.buildings,
          {
            typeId: RING_HUT,
            id: 'ring_hut',
            kind: 'storage',
            footprint: {
              blocked: ONE_NODE,
              familyBody: ONE_NODE,
              reserved: [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ dx, dy }))),
              door: { dx: 0, dy: 1 },
            },
          },
          {
            typeId: ONE_NODE_HUT,
            id: 'one_node_hut',
            kind: 'storage',
            footprint: {
              blocked: ONE_NODE,
              familyBody: ONE_NODE,
              reserved: ONE_NODE,
              door: { dx: 0, dy: 1 },
            },
          },
          {
            typeId: MARGIN_HUT,
            id: 'margin_hut',
            kind: 'storage',
            footprint: { blocked: [], familyBody: [], reserved: ONE_NODE, door: { dx: 0, dy: 1 } },
          },
        ],
      }),
    ),
    map: {
      ...waterColumnMap(CELLS.width, CELLS.height, WATER_COLUMN),
      landscapes: {
        types: [{ typeId: ROCK, walk: ONE_NODE, build: [{ dx: 1, dy: 0 }], groups: [] }, WALL],
        placements: [{ id: 0, typeId: ROCK, hx: ROCK_AT.x, hy: ROCK_AT.y, level: 1 }],
      },
    },
  });
  sim.enqueueSetup({
    kind: 'placePalisade',
    gfxIndex: WALL.typeId,
    x: WALL_AT.x,
    y: WALL_AT.y,
    tribe: VIKING,
  });
  sim.step();
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('mapped sim expected');
  const tree = treeAt(sim, TREE_AT.x, TREE_AT.y, TREE_MAX_LEVEL);
  const hut = sim.world.create();
  sim.world.add(hut, Position, positionOfNode(HUT_AT.x, HUT_AT.y));
  sim.world.add(hut, Building, { ...standingHouse(sim.content, RING_HUT, VIKING), built: ONE, level: 0 });
  const man = settlerAt(sim, { jobType: null, position: positionOfNode(SETTLER_AT.x, SETTLER_AT.y) });
  const cart = createVehicle(sim.world, ctxOf(sim), {
    vehicleType: HANDCART,
    x: CART_AT.x,
    y: CART_AT.y,
    tribe: VIKING,
    owner: P0,
  });
  if (cart === null) throw new Error('the fixture has a handcart');
  const post = createSignpost(sim.world, terrain, terrain.nodeAt(POST_AT.x, POST_AT.y), P0);
  layRoad(sim.world, terrain, [terrain.nodeAt(ROAD_AT.x, ROAD_AT.y)]);
  return { sim, tree, hut, man, cart, post };
}

function answerOf(sim: Simulation): NodeFactsAnswer {
  const answer = sim.nodeFacts();
  if (answer === null) throw new Error('mapped sim expected');
  return answer;
}

/** The node's fact bits by name and what takes it: an entity, `rock` for the map's rock, or null. */
function factsAt(answer: NodeFactsAnswer, at: { readonly x: number; readonly y: number }) {
  const bits = answer.facts[at.y * answer.width + at.x] ?? 0;
  const named = (Object.keys(NODE_FACT) as (keyof typeof NODE_FACT)[]).filter(
    (fact) => (bits & NODE_FACT[fact]) !== 0,
  );
  const index = nodeSetIndexOf(answer.taken, at.x, at.y);
  const entity = answer.takerEntities[index];
  const landscape = answer.takerLandscapes[index];
  const taker = index < 0 ? null : entity !== NO_TAKER ? entity : landscape === ROCK ? 'rock' : landscape;
  return { facts: named, taker };
}

const east = (at: { readonly x: number; readonly y: number }) => ({ x: at.x + 1, y: at.y });

describe("a map's node facts", () => {
  it('read open ground as walking and building and water as neither', () => {
    const answer = answerOf(world().sim);
    expect(factsAt(answer, OPEN_NODE)).toEqual({ facts: ['walk', 'build', 'zone'], taker: null });
    expect(factsAt(answer, WATER_NODE)).toEqual({ facts: ['water'], taker: null });
  });

  it("block a tree's and a map rock's walk body and keep their build margins, naming each", () => {
    const { sim, tree } = world();
    const answer = answerOf(sim);
    expect(factsAt(answer, TREE_AT)).toEqual({ facts: ['blocked'], taker: tree });
    // A building's margin may cover a tree's, never its walls.
    expect(factsAt(answer, east(TREE_AT))).toEqual({ facts: ['walk', 'kept', 'zone'], taker: tree });
    expect(factsAt(answer, ROCK_AT)).toEqual({ facts: ['blocked'], taker: 'rock' });
    expect(factsAt(answer, east(ROCK_AT))).toEqual({ facts: ['walk', 'kept', 'zone'], taker: 'rock' });
  });

  it('read the ground under what takes a node apart from it: under a hut its ground still takes a building', () => {
    const { sim } = world();
    const answer = answerOf(sim);
    const groundAt = (at: { readonly x: number; readonly y: number }) =>
      answer.ground[at.y * answer.width + at.x] ?? 0;
    expect(groundAt(HUT_AT) & GROUND_FACT.build).toBe(GROUND_FACT.build);
    expect(groundAt(OPEN_NODE) & (GROUND_FACT.walk | GROUND_FACT.build)).toBe(
      GROUND_FACT.walk | GROUND_FACT.build,
    );
    expect(groundAt(WATER_NODE) & (GROUND_FACT.walk | GROUND_FACT.build)).toBe(0);
  });

  it("block a building's walls and keep the ground round them free in its name", () => {
    const { sim, hut } = world();
    const answer = answerOf(sim);
    expect(factsAt(answer, HUT_AT)).toEqual({ facts: ['blocked'], taker: hut });
    expect(factsAt(answer, east(HUT_AT))).toEqual({ facts: ['walk', 'kept'], taker: hut });
  });

  it('block a wall and mark a road', () => {
    const { sim } = world();
    const answer = answerOf(sim);
    const [wall] = sim.world.canonicalQuery(Palisade);
    expect(factsAt(answer, WALL_AT)).toEqual({ facts: ['blocked', 'zone'], taker: wall });
    expect(factsAt(answer, ROAD_AT)).toEqual({ facts: ['walk', 'build', 'road', 'zone'], taker: null });
  });

  it('hold the node a settler, a vehicle or a signpost stands on, where a building may still stand', () => {
    const { sim, man, cart, post } = world();
    const answer = answerOf(sim);
    expect(factsAt(answer, SETTLER_AT)).toEqual({ facts: ['walk', 'build', 'held', 'zone'], taker: man });
    // A building pushes a vehicle and a signpost aside rather than refusing their ground.
    expect(factsAt(answer, CART_AT)).toEqual({ facts: ['walk', 'build', 'held', 'zone'], taker: cart });
    expect(factsAt(answer, POST_AT)).toEqual({ facts: ['walk', 'build', 'held', 'zone'], taker: post });
  });

  it("read the map's rock in a world on a terrain whose earlier world removed it", () => {
    const counts = createLandscapeCountsCache();
    const first = world(undefined, counts);
    const terrain = first.sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim expected');
    const before = answerOf(first.sim);
    const edited = world(terrain, counts);
    answerOf(edited.sim);
    removeLandscapes(edited.sim.world, ctxOf(edited.sim), terrain, { hx: ROCK_AT.x, hy: ROCK_AT.y }, 0);
    expect(factsAt(answerOf(edited.sim), ROCK_AT).taker).toBeNull();
    expect(answerOf(world(terrain, counts).sim)).toEqual(before);
    expect(answerOf(world(terrain).sim)).toEqual(before);
  });

  it('answer as before once the answers let their shared claims go', () => {
    const { sim } = world();
    const before = structuredClone(answerOf(sim));
    releaseNodeFactsScratch();
    expect(answerOf(sim)).toEqual(before);
  });

  it.each([
    ['walls', NODE_FACT.build, ONE_NODE_HUT],
    ['margin', NODE_FACT.zone, MARGIN_HUT],
  ])(
    "answer a building's %s on every node as the placement command does for a building of that one node",
    (_part, fact, hut) => {
      const { sim } = world();
      const answer = answerOf(sim);
      const probe = sim.placementProbe(lookBuiltBy(sim.content, hut, VIKING).id, { gated: false });
      if (probe === null) throw new Error('mapped sim expected');
      const parted: string[] = [];
      for (let y = 0; y < answer.height; y++) {
        for (let x = 0; x < answer.width; x++) {
          const holds = ((answer.facts[y * answer.width + x] ?? 0) & fact) !== 0;
          if (holds !== probe.canPlace(x, y)) parted.push(`${x},${y}`);
        }
      }
      expect(parted).toEqual([]);
    },
  );
});
