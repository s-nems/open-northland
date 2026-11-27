import {
  GROUND_LAND,
  GROUND_WATER,
  type GroundKind,
  groundLattice,
  HALF_CELLS_PER_CELL,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { type ComparedGround, compareStarts } from '../../../src/players/comparison/rows.js';
import { createWalkFlood } from '../../../src/players/comparison/walk.js';
import type { StartNode } from '../../../src/players/placing.js';
import { playersScript, seatRow } from '../../fixtures/players.js';
import { openGround, uniformGround } from '../../support/ground.js';

/** A meadow of 60 x 20 cells, its world open everywhere. */
const CELLS = { width: 60, height: 20 };
const NODES = { width: CELLS.width * HALF_CELLS_PER_CELL, height: CELLS.height * HALF_CELLS_PER_CELL };
const HQ = 'hq';
/** The cell columns of the river the second walk meets. */
const RIVER = { from: 34, to: 38 };

/** The world over the map's cells of land and water kinds, open to walking and building everywhere. */
function groundOver(kinds: readonly GroundKind[]): ComparedGround {
  return {
    ...NODES,
    edges: groundLattice(CELLS.width, CELLS.height, kinds, kinds).edges,
    walks: () => true,
    builds: () => true,
    footprint: (_house, _level, at) => ({ kept: [at], walls: [at], grass: [] }),
    // The test's starts stand on one row of the lattice, where a straight line counts the nodes across.
    hexesBetween: (from, to) => Math.abs(to.hx - from.hx),
  };
}
const MEADOW = groundOver(new Array<GroundKind>(CELLS.width * CELLS.height).fill(GROUND_LAND));
const headquarters = (id: string, seat: number, at: StartNode) => ({
  id,
  kind: 'building',
  seat,
  house: HQ,
  level: 0,
  ...at,
});

/** The meadow with the starts of seats 0, 1 and 2 along its middle row, seats 0 and 1 a team, seat 3
 *  closed and seat 4 without a headquarters, and the `more` units. */
function mapOver(ground: ComparedGround, more: readonly object[] = []) {
  const { terrain } = openGround(uniformGround(CELLS.width, CELLS.height, 'meadow green', 'meadow 01'));
  const script = playersScript({
    seats: [
      seatRow(0, 'blue'),
      seatRow(1, 'red'),
      seatRow(2, 'yellow'),
      seatRow(3, 'grey', { type: 'none' }),
      seatRow(4, 'green'),
    ],
    relations: [
      { from: 0, to: 1, stance: 'friend' },
      { from: 1, to: 0, stance: 'friend' },
    ],
    units: [
      headquarters('u1', 0, { hx: 20, hy: 20 }),
      headquarters('u2', 1, { hx: 40, hy: 20 }),
      headquarters('u3', 2, { hx: 100, hy: 20 }),
      headquarters('u4', 3, { hx: 60, hy: 20 }),
      ...more,
    ],
  });
  return {
    script,
    terrain,
    ground,
    isHeadquarters: (house: string) => house === HQ,
    measure: () => undefined,
  };
}

describe('the comparison’s rows', () => {
  it('give each seat in number order its walking route to the nearest rival, a team mate no rival', () => {
    const rows = compareStarts(mapOver(MEADOW), createWalkFlood());
    expect(rows.map((row) => [row.seat, row.state])).toEqual([
      [0, 'measured'],
      [1, 'measured'],
      [2, 'measured'],
      [3, 'closed'],
      [4, 'noStart'],
    ]);
    const rival = (seat: number) => {
      const row = rows.find((each) => each.seat === seat);
      return row?.state === 'measured' ? row.rival : null;
    };
    // Along one row of the lattice each step is one hex.
    expect(rival(0)).toEqual({ kind: 'walk', seat: 2, hexes: 80 });
    expect(rival(1)).toEqual({ kind: 'walk', seat: 2, hexes: 60 });
    expect(rival(2)).toEqual({ kind: 'walk', seat: 1, hexes: 60 });
  });

  it('walk only the edges the ground opens: water across the map leaves the rival out of reach', () => {
    // Four columns of water cells between seat 1 and seat 2, every row.
    const river = Array.from(
      { length: CELLS.width * CELLS.height },
      (_, cell): GroundKind =>
        cell % CELLS.width >= RIVER.from && cell % CELLS.width < RIVER.to ? GROUND_WATER : GROUND_LAND,
    );
    expect(compareStarts(mapOver(groundOver(river)), createWalkFlood())[1]).toMatchObject({
      rival: { kind: 'unreachable', seat: 2, hexes: 60 },
    });
  });

  it('count every person and building a seat has on the map, those far from its start included', () => {
    const person = (id: string, hx: number) => ({
      id,
      kind: 'person',
      seat: 2,
      hx,
      hy: 20,
      tribe: 'viking',
      job: 'woman',
    });
    const rows = compareStarts(
      mapOver(MEADOW, [
        person('u5', 102),
        // 32 hexes west of the headquarters, past the start's surroundings.
        person('u6', 68),
        { id: 'u7', kind: 'building', seat: 2, house: 'well', level: 0, hx: 110, hy: 36 },
      ]),
      createWalkFlood(),
    );
    expect(rows[2]).toMatchObject({ contents: { people: 2, buildings: 2 } });
  });
});
