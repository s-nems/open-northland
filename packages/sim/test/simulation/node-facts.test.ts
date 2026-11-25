import { parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { Building, Position } from '../../src/components/index.js';
import type { Entity } from '../../src/ecs/world.js';
import {
  halfCellMapFromCells,
  NO_TAKER,
  NODE_FACT,
  type NodeFactsAnswer,
  nodeSetIndexOf,
  ONE,
  positionOfNode,
  Simulation,
} from '../../src/index.js';
import {
  content,
  GRASS,
  TREE_GFX,
  VIKING,
  WATER,
  WOOD,
  WOOD_ATOMIC,
  WOODCUTTER,
} from '../systems/footprint/resource-footprint/content.js';
import { placeResource, placeSettler } from '../systems/footprint/resource-footprint/support.js';

/** A hut whose walls take its anchor and which keeps the six nodes around it free. */
const RING_HUT = 98;
const RING_HUT_FOOTPRINT = {
  blocked: [{ dx: 0, dy: 0 }],
  familyBody: [{ dx: 0, dy: 0 }],
  reserved: [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ dx, dy }))),
  door: { dx: 0, dy: 1 },
};
/** A landscape type that blocks walking on its own node, laid by the map. */
const ROCK = 700;
const ROCK_AT = { x: 4, y: 2 };
/** The map's cells: grass with one column of water. */
const CELLS = { width: 10, height: 5 };
const WATER_COLUMN = 8;
const WATER_NODE = { x: 2 * WATER_COLUMN, y: 4 };
const TREE_AT = { x: 4, y: 6 };
const HUT_AT = { x: 10, y: 4 };
const SETTLER_AT = { x: 12, y: 8 };
const OPEN_NODE = { x: 2, y: 8 };

function world(): {
  readonly sim: Simulation;
  readonly tree: Entity;
  readonly hut: Entity;
  readonly man: Entity;
} {
  const typeIds = Array.from({ length: CELLS.width * CELLS.height }, (_, cell) =>
    cell % CELLS.width === WATER_COLUMN ? WATER : GRASS,
  );
  const base = content();
  const sim = new Simulation({
    seed: 1,
    content: parseContentSet({
      ...base,
      buildings: [
        ...base.buildings,
        { typeId: RING_HUT, id: 'ring_hut', kind: 'storage', footprint: RING_HUT_FOOTPRINT },
      ],
    }),
    map: {
      ...halfCellMapFromCells({ ...CELLS, typeIds }),
      landscapes: {
        types: [{ typeId: ROCK, walk: [{ dx: 0, dy: 0 }], build: [{ dx: 0, dy: 0 }], groups: [] }],
        placements: [{ id: 0, typeId: ROCK, hx: ROCK_AT.x, hy: ROCK_AT.y, level: 1 }],
      },
    },
  });
  const tree = placeResource(sim, WOOD, WOOD_ATOMIC, TREE_AT.x, TREE_AT.y);
  const hut = sim.world.create();
  sim.world.add(hut, Position, positionOfNode(HUT_AT.x, HUT_AT.y));
  sim.world.add(hut, Building, { buildingType: RING_HUT, tribe: VIKING, built: ONE, level: 0 });
  const man = placeSettler(sim, WOODCUTTER, SETTLER_AT.x, SETTLER_AT.y);
  return { sim, tree, hut, man };
}

function answerOf(sim: Simulation): NodeFactsAnswer {
  const answer = sim.nodeFacts();
  if (answer === null) throw new Error('mapped sim expected');
  return answer;
}

/** The node's fact bits and what takes it: an entity, `rock` for the map's landscape, or null. */
function factsAt(answer: NodeFactsAnswer, at: { readonly x: number; readonly y: number }) {
  const bits = answer.facts[at.y * answer.width + at.x] ?? 0;
  const named = (Object.keys(NODE_FACT) as (keyof typeof NODE_FACT)[]).filter(
    (fact) => (bits & NODE_FACT[fact]) !== 0,
  );
  const index = nodeSetIndexOf(answer.taken, at.x, at.y);
  const entity = answer.takerEntities[index];
  const taker =
    index < 0 ? null : entity !== NO_TAKER ? entity : answer.takerLandscapes[index] === ROCK ? 'rock' : '?';
  return { facts: named, taker };
}

describe("a map's node facts", () => {
  it('read open ground as walking and building and water as neither', () => {
    const answer = answerOf(world().sim);
    expect(factsAt(answer, OPEN_NODE)).toEqual({ facts: ['walk', 'build'], taker: null });
    expect(factsAt(answer, WATER_NODE)).toEqual({ facts: ['water'], taker: null });
  });

  it("block a resource's and a map landscape's walk body and name what blocks it", () => {
    const { sim, tree } = world();
    expect(sim.content.landscapeGfx.some((row) => row.index === TREE_GFX)).toBe(true);
    const answer = answerOf(sim);
    expect(factsAt(answer, TREE_AT)).toEqual({ facts: ['blocked'], taker: tree });
    expect(factsAt(answer, ROCK_AT)).toEqual({ facts: ['blocked'], taker: 'rock' });
    // The tree's build margin keeps buildings off and lets settlers by, untaken.
    expect(factsAt(answer, { x: TREE_AT.x + 1, y: TREE_AT.y })).toEqual({ facts: ['walk'], taker: null });
  });

  it("block a building's walls and hold the ground it keeps free in its name", () => {
    const { sim, hut } = world();
    const answer = answerOf(sim);
    expect(factsAt(answer, HUT_AT)).toEqual({ facts: ['blocked'], taker: hut });
    expect(factsAt(answer, { x: HUT_AT.x + 1, y: HUT_AT.y })).toEqual({
      facts: ['walk', 'held'],
      taker: hut,
    });
  });

  it('hold the node a settler stands on, which stays open to walking and building', () => {
    const { sim, man } = world();
    expect(factsAt(answerOf(sim), SETTLER_AT)).toEqual({ facts: ['walk', 'build', 'held'], taker: man });
  });
});
