import type { MapNode } from '@open-northland/data';
import { offsetNode } from '@open-northland/editor/players';
import {
  GROUND_FACT,
  NO_TAKER,
  NODE_FACT,
  NODE_SET_STRIDE,
  type NodeFactsAnswer,
  positionOfNode,
} from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  type StartWorld,
  startGround,
  startRefusal,
} from '../../../../src/editor/stages/players/start-ground.js';

const SIZE = 40;
const OPEN = NODE_FACT.walk | NODE_FACT.build | NODE_FACT.zone;
/** A headquarters of the fixture: walls on its anchor, a margin one node either way along its row. */
const FOOTPRINT = (_house: string, _level: number, at: MapNode) => ({
  kept: [-1, 0, 1].map((dx) => offsetNode(at, { dx, dy: 0 })),
  walls: [at],
  grass: [],
});
const HQ = { kind: 'building', house: 'hq', level: 0 } as const;
const PERSON = { kind: 'person' } as const;
const OWNER = 3;
const TREE = 7;

/** A world open everywhere but `set`, whose nodes take those facts and that ground; a taken node names
 *  its entity, a unit of seat {@link OWNER} standing there, or a landscape of type {@link TREE} where its
 *  entity is null. */
function worldOf(
  set: readonly (MapNode & {
    readonly facts: number;
    readonly ground?: number;
    readonly entity?: number;
  })[],
): StartWorld {
  const facts = new Uint8Array(SIZE * SIZE).fill(OPEN);
  const ground = new Uint8Array(SIZE * SIZE).fill(GROUND_FACT.walk | GROUND_FACT.build);
  for (const node of set) {
    facts[node.hy * SIZE + node.hx] = node.facts;
    if (node.ground !== undefined) ground[node.hy * SIZE + node.hx] = node.ground;
  }
  const taken = [...set].sort((a, b) => a.hy - b.hy || a.hx - b.hx);
  const hexes: NodeFactsAnswer = {
    width: SIZE,
    height: SIZE,
    facts,
    taken: Uint32Array.from(taken, (node) => node.hy * NODE_SET_STRIDE + node.hx),
    takerEntities: Int32Array.from(taken, (node) => node.entity ?? NO_TAKER),
    takerLandscapes: Int32Array.from(taken, (node) => (node.entity === undefined ? TREE : NO_TAKER)),
    ground,
  };
  const entities = taken.flatMap((node) =>
    node.entity === undefined
      ? []
      : [
          {
            id: node.entity,
            components: { Owner: { player: OWNER }, Position: positionOfNode(node.hx, node.hy) },
          },
        ],
  );
  return { hexes, snapshot: { tick: 0, entities, events: [] } };
}

describe('where a start may stand', () => {
  it('names the edge, water, what stands there, ground that takes no building and a start too near', () => {
    const world = worldOf([
      { hx: 11, hy: 10, facts: NODE_FACT.water },
      { hx: 21, hy: 10, facts: NODE_FACT.walk | NODE_FACT.kept },
      { hx: 31, hy: 10, facts: NODE_FACT.walk },
    ]);
    const ground = startGround(world, FOOTPRINT, null);
    const at = (hx: number, hy: number) => startRefusal(ground, world, HQ, { hx, hy }, []);
    const atOn = (set: Parameters<typeof worldOf>[0], hx: number, hy: number) => {
      const other = worldOf(set);
      return startRefusal(startGround(other, FOOTPRINT, null), other, HQ, { hx, hy }, []);
    };
    expect(at(0, 4)).toEqual({ kind: 'edge' });
    expect(at(10, 10)).toEqual({ kind: 'water' });
    expect(at(20, 10)).toEqual({
      kind: 'taken',
      taker: { kind: 'landscape', typeId: TREE },
      at: { hx: 21, hy: 10 },
    });
    // The hex line reads the anchor, so ground past it says which part of the building it is.
    expect(at(30, 10)).toEqual({ kind: 'ground', part: 'margin', at: { hx: 31, hy: 10 }, building: true });
    expect(at(31, 10)).toEqual({ kind: 'ground', part: 'anchor', at: { hx: 31, hy: 10 }, building: true });
    // Where the margin and the hovered node both fail, the hovered node speaks, as the hex line does.
    expect(at(32, 10)).toMatchObject({ part: 'margin', at: { hx: 31, hy: 10 } });
    expect(
      atOn(
        [
          { hx: 31, hy: 12, facts: NODE_FACT.walk },
          { hx: 32, hy: 12, facts: NODE_FACT.walk },
        ],
        32,
        12,
      ),
    ).toMatchObject({
      part: 'anchor',
      at: { hx: 32, hy: 12 },
    });
    expect(at(20, 30)).toBeNull();
    const near = startRefusal(ground, world, HQ, { hx: 20, hy: 30 }, [{ seat: 1, hx: 20, hy: 2 }]);
    expect(near).toEqual({ kind: 'gap', seat: 1 });
    // Where both hold, the ground's reason comes first.
    expect(startRefusal(ground, world, HQ, { hx: 39, hy: 6 }, [{ seat: 1, hx: 20, hy: 2 }])).toEqual({
      kind: 'edge',
    });
  });

  it('waives only the take of a unit the edit moves, never what its ground allows', () => {
    const held = { hx: 15, hy: 15, facts: OPEN | NODE_FACT.held, entity: 4 };
    // A settler of the seat on ground no building takes, and a hut of the seat on ground that takes one.
    const rock = {
      hx: 25,
      hy: 15,
      facts: NODE_FACT.walk | NODE_FACT.held,
      ground: GROUND_FACT.walk,
      entity: 5,
    };
    const hut = { hx: 31, hy: 15, facts: NODE_FACT.blocked, entity: 6 };
    const world = worldOf([held, rock, hut]);
    const leaving = (...units: MapNode[]) => ({ seat: OWNER, units });
    expect(startRefusal(startGround(world, FOOTPRINT, null), world, PERSON, held, [])).toEqual({
      kind: 'taken',
      taker: { kind: 'entity', id: 4 },
      at: { hx: 15, hy: 15 },
    });
    expect(startRefusal(startGround(world, FOOTPRINT, leaving(held)), world, PERSON, held, [])).toBeNull();
    // A unit of the seat the edit leaves where it is keeps its node.
    expect(
      startRefusal(startGround(world, FOOTPRINT, leaving(rock)), world, PERSON, held, []),
    ).not.toBeNull();
    // A building pushes a person aside, as the game's placement does.
    expect(startRefusal(startGround(world, FOOTPRINT, null), world, HQ, held, [])).toBeNull();
    // The settler leaves, but its ground still takes no building.
    expect(startRefusal(startGround(world, FOOTPRINT, leaving(rock)), world, HQ, rock, [])).toEqual({
      kind: 'ground',
      part: 'anchor',
      at: { hx: 25, hy: 15 },
      building: true,
    });
    // The hut leaves, and its ground takes a building.
    expect(startRefusal(startGround(world, FOOTPRINT, leaving(hut)), world, HQ, hut, [])).toBeNull();
  });
});
