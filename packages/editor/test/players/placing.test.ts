import { describe, expect, it } from 'vitest';
import { offsetNode, placeShapes, shiftedNode } from '../../src/players/placing.js';
import { testGround } from '../fixtures/start-ground.js';

const PERSON = { kind: 'person' } as const;
const HQ = { kind: 'building', house: 'hq', level: 0 } as const;

describe('placeShapes', () => {
  it('a unit stands on its node where it is free, else on the nearest free one, ring by ring', () => {
    const ground = testGround(20, 20, [{ hx: 5, hy: 5 }]);
    const placed = placeShapes(
      ground,
      [
        { shape: PERSON, at: { hx: 10, hy: 10 } },
        { shape: PERSON, at: { hx: 10, hy: 10 } },
        { shape: PERSON, at: { hx: 5, hy: 5 } },
      ],
      [],
    );
    expect(placed).toEqual({
      nodes: [
        { hx: 10, hy: 10 },
        { hx: 11, hy: 10 },
        { hx: 6, hy: 5 },
      ],
    });
  });

  it('people find the ground round the buildings placed before them, and buildings keep their rings apart', () => {
    const ground = testGround(20, 20);
    const placed = placeShapes(
      ground,
      [
        { shape: HQ, at: { hx: 8, hy: 8 } },
        { shape: HQ, at: { hx: 9, hy: 8 } },
        { shape: PERSON, at: { hx: 9, hy: 8 } },
      ],
      [],
    );
    if (!('nodes' in placed)) throw new Error('every unit has room');
    const [first, second, person] = placed.nodes;
    expect(first).toEqual({ hx: 8, hy: 8 });
    // The second building's ring may not share the first's: it stands off it.
    expect(second).not.toEqual({ hx: 9, hy: 8 });
    // The person may not stand on the first building's walls.
    expect([first, offsetNode({ hx: 8, hy: 8 }, { dx: 1, dy: 0 })]).not.toContainEqual(person);
  });

  it('units that stay keep their ground, a ship keeps to water, and a unit with no room refuses', () => {
    const water = [{ hx: 3, hy: 3 }];
    const ground = testGround(6, 6, [], water);
    expect(
      placeShapes(
        ground,
        [{ shape: PERSON, at: { hx: 1, hy: 1 } }],
        [{ shape: PERSON, at: { hx: 1, hy: 1 } }],
      ),
    ).toEqual({ nodes: [{ hx: 2, hy: 1 }] });
    expect(
      placeShapes(ground, [{ shape: { kind: 'vehicle', sails: true }, at: { hx: 0, hy: 0 } }], []),
    ).toEqual({
      nodes: water,
    });
    const crowded = Array.from({ length: 6 * 6 }, () => ({ shape: PERSON, at: { hx: 0, hy: 0 } }));
    expect(placeShapes(ground, crowded, [])).toEqual({ unplaced: 6 * 6 - 1, blocker: null });
    // A first request that must stand on its own node names the unit that stands there.
    const standing = [{ shape: PERSON, at: { hx: 2, hy: 2 } }];
    expect(placeShapes(ground, [{ shape: HQ, at: { hx: 1, hy: 2 } }], standing, true)).toEqual({
      nodes: [{ hx: 1, hy: 2 }],
    });
    expect(placeShapes(ground, [{ shape: PERSON, at: { hx: 2, hy: 2 } }], standing, true)).toEqual({
      unplaced: 0,
      blocker: 0,
    });
  });
});

describe('the lattice', () => {
  it('an offset from an odd row lands where the even-row frame names it, and a move keeps the shape', () => {
    expect(offsetNode({ hx: 4, hy: 3 }, { dx: 1, dy: 1 })).toEqual({ hx: 6, hy: 4 });
    expect(offsetNode({ hx: 4, hy: 2 }, { dx: 1, dy: 1 })).toEqual({ hx: 5, hy: 3 });
    // Two nodes beside each other on an odd and an even row stay beside each other after a move by an
    // odd number of rows.
    const from = { hx: 10, hy: 10 };
    const to = { hx: 20, hy: 13 };
    expect(shiftedNode({ hx: 10, hy: 11 }, from, to)).toEqual({ hx: 21, hy: 14 });
    expect(shiftedNode(from, from, to)).toEqual(to);
  });
});
