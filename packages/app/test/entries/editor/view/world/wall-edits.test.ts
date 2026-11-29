import { positionOfNode, type WorldSnapshot } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { drawWallEdits, joinWalls } from '../../../../../src/entries/editor/view/world/wall-edits.js';

const NODE_WIDTH = 8;
const POST = 691;
const MAX = 15000;

const built = {
  tick: 0,
  entities: [
    {
      id: 1,
      components: {
        Position: positionOfNode(2, 0),
        Palisade: { gfxIndex: POST },
        Health: { hitpoints: MAX, max: MAX },
      },
    },
    { id: 2, components: { Position: positionOfNode(3, 0) } },
  ],
} as unknown as WorldSnapshot;

describe('the condition an edit gives a wall, drawn over the world shown', () => {
  it('gives the wall on a touched node the hit points its level reads as, up to its pool', () => {
    const join = joinWalls(built, NODE_WIDTH);
    expect([...join.keys()]).toEqual([2]);
    const drawn = drawWallEdits(built, join, new Set([2, 3]), (node, gfxIndex) =>
      node === 2 && gfxIndex === POST ? 6000 : null,
    );
    expect(drawn.entities[0]?.components.Health).toEqual({ hitpoints: 6000, max: MAX });
    expect(drawn.entities[1]).toBe(built.entities[1]);
    const over = drawWallEdits(built, join, new Set([2]), () => MAX * 2);
    expect(over.entities[0]?.components.Health).toEqual({ hitpoints: MAX, max: MAX });
  });

  it('is the world shown where the node holds another object now', () => {
    expect(drawWallEdits(built, joinWalls(built, NODE_WIDTH), new Set([2]), () => null)).toBe(built);
  });
});
