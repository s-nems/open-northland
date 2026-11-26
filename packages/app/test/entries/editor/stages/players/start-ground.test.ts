import { offsetNode, type StartNode } from '@open-northland/editor/players';
import { NO_TAKER, NODE_FACT, NODE_SET_STRIDE, type NodeFactsAnswer } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  type StartWorld,
  startGround,
  startRefusal,
} from '../../../../../src/entries/editor/stages/players/start-ground.js';

const SIZE = 40;
const OPEN = NODE_FACT.walk | NODE_FACT.build | NODE_FACT.zone;
/** A headquarters of the fixture: walls on its anchor, a margin one node either way along its row. */
const FOOTPRINT = (_house: string, _level: number, at: StartNode) => ({
  kept: [-1, 0, 1].map((dx) => offsetNode(at, { dx, dy: 0 })),
  walls: [at],
});
const HQ = { kind: 'building', house: 'hq', level: 0 } as const;
const PERSON = { kind: 'person' } as const;
const OWNER = 3;
const TREE = 7;

/** A world open everywhere but `set`, whose nodes take those facts; a taken node names its entity, a
 *  settler of seat {@link OWNER}, or a landscape of type {@link TREE} where its entity is null. */
function worldOf(
  set: readonly (StartNode & { readonly facts: number; readonly entity?: number })[],
): StartWorld {
  const facts = new Uint8Array(SIZE * SIZE).fill(OPEN);
  for (const node of set) facts[node.hy * SIZE + node.hx] = node.facts;
  const taken = [...set].sort((a, b) => a.hy - b.hy || a.hx - b.hx);
  const hexes: NodeFactsAnswer = {
    width: SIZE,
    height: SIZE,
    facts,
    taken: Uint32Array.from(taken, (node) => node.hy * NODE_SET_STRIDE + node.hx),
    takerEntities: Int32Array.from(taken, (node) => node.entity ?? NO_TAKER),
    takerLandscapes: Int32Array.from(taken, (node) => (node.entity === undefined ? TREE : NO_TAKER)),
  };
  const entities = taken.flatMap((node) =>
    node.entity === undefined ? [] : [{ id: node.entity, components: { Owner: { player: OWNER } } }],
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
    expect(at(0, 4)).toEqual({ kind: 'edge' });
    expect(at(10, 10)).toEqual({ kind: 'water' });
    expect(at(20, 10)).toEqual({ kind: 'taken', taker: { kind: 'landscape', typeId: TREE } });
    expect(at(30, 10)).toEqual({ kind: 'ground', at: { hx: 31, hy: 10 }, building: true });
    expect(at(20, 30)).toBeNull();
    const near = startRefusal(ground, world, HQ, { hx: 20, hy: 30 }, [{ seat: 1, hx: 20, hy: 2 }]);
    expect(near).toEqual({ kind: 'gap', seat: 1 });
    // Where both hold, the ground's reason comes first.
    expect(startRefusal(ground, world, HQ, { hx: 39, hy: 6 }, [{ seat: 1, hx: 20, hy: 2 }])).toEqual({
      kind: 'edge',
    });
  });

  it("counts the ground the seat's own units take open for its edit, and a person needs a free node", () => {
    const held = { hx: 15, hy: 15, facts: OPEN | NODE_FACT.held, entity: 4 };
    const world = worldOf([held]);
    expect(startRefusal(startGround(world, FOOTPRINT, null), world, PERSON, held, [])).toEqual({
      kind: 'taken',
      taker: { kind: 'entity', id: 4 },
    });
    expect(startRefusal(startGround(world, FOOTPRINT, OWNER), world, PERSON, held, [])).toBeNull();
    // A building pushes a person aside, as the game's placement does.
    expect(startRefusal(startGround(world, FOOTPRINT, null), world, HQ, held, [])).toBeNull();
  });
});
