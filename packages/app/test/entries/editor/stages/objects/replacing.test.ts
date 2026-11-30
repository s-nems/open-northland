import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { GROUND_FACT, NO_TAKER, NODE_FACT, NODE_SET_STRIDE, type NodeFactsAnswer } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { openGround, uniformGround } from '../../../../../../editor/test/support/ground.js';
import { worldThings } from '../../../../../src/entries/editor/stages/objects/replacing.js';

const SIZE = 40;
const ROCK_GRAPHIC = 12;
const STEP = { name: { key: 'test', params: {} }, stage: 'objects' } as const;

describe('what of the documents takes a node of the world', () => {
  it('names a placement by the object of its graphic whose cells take the node, never a nearer one beside it', () => {
    const { model } = openGround(
      uniformGround(SIZE / HALF_CELLS_PER_CELL, SIZE / HALF_CELLS_PER_CELL, 'meadow green', 'meadow 01'),
    );
    // Two rocks of one graphic, each blocking its node and the next east: the one north of the blocked
    // node comes first round it, the one west of it blocks it.
    const north = { hx: 10, hy: 9 };
    const west = { hx: 9, hy: 10 };
    const edit = model.editTerrain(null);
    const rock = edit.nameIndex('objects', 'rock 01');
    for (const { hx, hy } of [north, west]) {
      edit.set('objectType', hy * SIZE + hx, rock);
      edit.set('objectLevel', hy * SIZE + hx, 1);
    }
    edit.finish(STEP);
    // Node (10, 10) is the west rock's; node (20, 20) a rock nowhere near holds.
    const blocked = [
      { hx: 10, hy: 10 },
      { hx: 20, hy: 20 },
    ];
    const facts = new Uint8Array(SIZE * SIZE).fill(NODE_FACT.walk);
    for (const { hx, hy } of blocked) facts[hy * SIZE + hx] = NODE_FACT.blocked;
    const hexes: NodeFactsAnswer = {
      width: SIZE,
      height: SIZE,
      facts,
      taken: Uint32Array.from(blocked.map(({ hx, hy }) => hy * NODE_SET_STRIDE + hx)),
      takerEntities: Int32Array.from(blocked.map(() => NO_TAKER)),
      takerLandscapes: Int32Array.from(blocked.map(() => ROCK_GRAPHIC)),
      ground: new Uint8Array(SIZE * SIZE).fill(GROUND_FACT.walk),
    };
    const world = {
      hexes,
      snapshot: { tick: 0, entities: [], events: [] },
      hexNames: { graphic: () => ROCK_GRAPHIC },
    };
    const thingOn = worldThings({
      scope: model.main,
      world: () => world,
      unitOfEntity: () => null,
      graphicName: (index) => (index === ROCK_GRAPHIC ? 'rock 01' : null),
      graphicCells: () => [
        { dx: 0, dy: 0 },
        { dx: 1, dy: 0 },
      ],
      reach: 4,
    });
    expect(thingOn(10, 10)).toEqual({ kind: 'object', node: west.hy * SIZE + west.hx });
    expect(thingOn(20, 20)).toBeNull();
    expect(thingOn(0, 0)).toBeNull();
  });
});
