import { hexEdgeNeighbourX, hexEdgeNeighbourY } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import type { StartGround } from '../../src/players/placing.js';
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
    expect(placed).toMatchObject({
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
        [{ shape: PERSON, at: { hx: 1, hy: 1 }, pushable: false }],
      ),
    ).toMatchObject({ nodes: [{ hx: 2, hy: 1 }] });
    expect(
      placeShapes(ground, [{ shape: { kind: 'vehicle', sails: true }, at: { hx: 0, hy: 0 } }], []),
    ).toMatchObject({
      nodes: water,
    });
    const crowded = Array.from({ length: 6 * 6 }, () => ({ shape: PERSON, at: { hx: 0, hy: 0 } }));
    expect(placeShapes(ground, crowded, [])).toEqual({ unplaced: 6 * 6 - 1, blocker: null });
    // A first request that must stand on its own node names the unit that stands there.
    const standing = [{ shape: PERSON, at: { hx: 2, hy: 2 }, pushable: false }];
    expect(placeShapes(ground, [{ shape: PERSON, at: { hx: 2, hy: 2 } }], standing, true)).toEqual({
      unplaced: 0,
      blocker: 0,
    });
  });

  it("a unit of an invalid document off the map takes no node of the map's", () => {
    const ground = testGround(6, 6);
    const off = [{ shape: PERSON, at: { hx: 6, hy: 1 }, pushable: false }];
    expect(placeShapes(ground, [{ shape: PERSON, at: { hx: 0, hy: 2 } }], off, true)).toMatchObject({
      nodes: [{ hx: 0, hy: 2 }],
    });
  });

  it("keeps a settler off a building's door and out of a nook its walls close, as the game's load does", () => {
    const open = testGround(10, 10);
    const door = { hx: 6, hy: 4 };
    // A hut walled on one node with its door east of it, and a well walled round a nook at (2, 7).
    const nook = { hx: 2, hy: 7 };
    const ring = [0, 1, 2, 3, 4, 5].map((edge) => ({
      hx: hexEdgeNeighbourX(nook.hx, nook.hy, edge),
      hy: hexEdgeNeighbourY(nook.hy, edge),
    }));
    const ground: StartGround = {
      ...open,
      footprint: (house, _level, at) =>
        house === 'hut'
          ? { kept: [at], walls: [at], grass: [], door: offsetNode(at, { dx: 1, dy: 0 }) }
          : { kept: ring, walls: ring, grass: [] },
    };
    const standing = [
      { shape: { kind: 'building', house: 'hut', level: 0 } as const, at: { hx: 5, hy: 4 }, pushable: false },
      { shape: { kind: 'building', house: 'ring', level: 0 } as const, at: nook, pushable: false },
    ];
    const at = (node: { hx: number; hy: number }) =>
      placeShapes(ground, [{ shape: PERSON, at: node }], standing, true);
    expect(at(door)).toEqual({ unplaced: 0, blocker: null });
    expect(at(nook)).toEqual({ unplaced: 0, blocker: null });
    expect(at({ hx: 7, hy: 4 })).toMatchObject({ nodes: [{ hx: 7, hy: 4 }] });
  });

  it('a building whose walls close a standing settler into a nook moves a start unit and refuses any other', () => {
    const open = testGround(12, 12);
    const nook = { hx: 6, hy: 6 };
    const ring = [0, 1, 2, 3, 4, 5].map((edge) => ({
      hx: hexEdgeNeighbourX(nook.hx, nook.hy, edge),
      hy: hexEdgeNeighbourY(nook.hy, edge),
    }));
    // A building walled on the six nodes round its anchor's neighbour west of the nook.
    const anchor = { hx: 5, hy: 6 };
    const ground: StartGround = {
      ...open,
      footprint: (_house, _level, at) =>
        at.hx === anchor.hx && at.hy === anchor.hy ? { kept: ring, walls: ring, grass: [] } : null,
    };
    const request = [{ shape: { kind: 'building', house: 'ring', level: 0 } as const, at: anchor }];
    const settler = { shape: PERSON, at: nook };
    expect(placeShapes(ground, request, [{ ...settler, pushable: false }], true)).toEqual({
      unplaced: 0,
      blocker: 0,
    });
    const moved = placeShapes(ground, request, [{ ...settler, pushable: true }], true);
    if (!('nodes' in moved)) throw new Error('the building stands');
    expect(moved.pushed.get(0)).toBeDefined();
    expect(moved.pushed.get(0)).not.toEqual(nook);
  });

  it("walls push the edited seat's own units aside and refuse another seat's", () => {
    const ground = testGround(10, 10);
    const hq = [{ shape: HQ, at: { hx: 1, hy: 2 } }];
    const person = { shape: PERSON, at: { hx: 2, hy: 2 } };
    expect(placeShapes(ground, hq, [{ ...person, pushable: false }], true)).toEqual({
      unplaced: 0,
      blocker: 0,
    });
    const pushed = placeShapes(ground, hq, [{ ...person, pushable: true }], true);
    if (!('nodes' in pushed)) throw new Error('the headquarters stands');
    expect(pushed.nodes).toEqual([{ hx: 1, hy: 2 }]);
    const moved = pushed.pushed.get(0);
    expect(moved).toBeDefined();
    expect([
      { hx: 1, hy: 2 },
      { hx: 2, hy: 2 },
    ]).not.toContainEqual(moved);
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

describe("the game's placement rule beside the footprint", () => {
  const open = testGround(20, 20);
  const grassAt = { hx: 10, hy: 10 };
  const closedAt = { hx: 5, hy: 5 };
  const ground: StartGround = {
    ...open,
    footprint: (house, _level, at) =>
      house === 'well'
        ? { kept: [at], walls: [at], grass: [at, offsetNode(at, { dx: 1, dy: 0 })] }
        : { kept: [], walls: [], grass: [], anchor: at },
    plants: (hx, hy) => hx === grassAt.hx && hy === grassAt.hy,
    closed: (hx, hy) => hx === closedAt.hx && hy === closedAt.hy,
  };
  const at = (house: string, node: { hx: number; hy: number }) =>
    placeShapes(ground, [{ shape: { kind: 'building', house, level: 0 }, at: node }], [], true);

  it('a well stands where one node under its walls is grass, and a building without a footprint off a closed node', () => {
    expect(at('well', { hx: 9, hy: 10 })).toMatchObject({ nodes: [{ hx: 9, hy: 10 }] });
    expect(at('well', { hx: 3, hy: 10 })).toEqual({ unplaced: 0, blocker: null });
    expect(at('flag', { hx: 6, hy: 5 })).toMatchObject({ nodes: [{ hx: 6, hy: 5 }] });
    expect(at('flag', closedAt)).toEqual({ unplaced: 0, blocker: null });
  });
});
