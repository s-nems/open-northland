import { NO_TAKER, NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { hexAt, hexStateOf } from '../../../../src/entries/editor/layers/hexes.js';

const { walk, build, water, road, blocked, held } = NODE_FACT;

describe('a hex of the world', () => {
  it('reads walking and building, walking only, no way through and water from its node facts', () => {
    expect(hexStateOf(walk | build)).toBe('build');
    expect(hexStateOf(walk)).toBe('walk');
    expect(hexStateOf(blocked)).toBe('blocked');
    // An object's footprint in the water leaves it water, the ships' ground.
    expect(hexStateOf(water | blocked)).toBe('water');
  });

  it('names what takes it and how, and nothing past the map', () => {
    // Three nodes in a row: a tree's body, a unit's node on a road, and a rock of the map.
    const answer: NodeFactsAnswer = {
      width: 3,
      height: 1,
      facts: Uint8Array.of(blocked, walk | build | road | held, blocked),
      // Nodes of the first row pack to their column.
      taken: Uint32Array.of(0, 1, 2),
      takerEntities: Int32Array.of(7, 9, NO_TAKER),
      takerLandscapes: Int32Array.of(NO_TAKER, NO_TAKER, 690),
    };
    expect(hexAt(answer, 0, 0)).toEqual({
      state: 'blocked',
      road: false,
      take: 'blocks',
      taker: { kind: 'entity', id: 7 },
    });
    expect(hexAt(answer, 1, 0)).toEqual({
      state: 'build',
      road: true,
      take: 'holds',
      taker: { kind: 'entity', id: 9 },
    });
    expect(hexAt(answer, 2, 0)?.taker).toEqual({ kind: 'landscape', typeId: 690 });
    expect(hexAt(answer, 3, 0)).toBeNull();
  });
});
