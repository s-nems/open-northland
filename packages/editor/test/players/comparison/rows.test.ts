import {
  GROUND_LAND,
  GROUND_WATER,
  type GroundKind,
  groundLattice,
  HALF_CELLS_PER_CELL,
  type MapNode,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { COMPARISON_RADIUS_HEXES as RADIUS } from '../../../src/players/comparison/measure.js';
import { type ComparedGround, compareStarts } from '../../../src/players/comparison/rows.js';
import { createWalkFlood } from '../../../src/players/comparison/walk.js';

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
    footprint: (_house, at) => ({ kept: [at], walls: [at], grass: [] }),
    // The test's starts stand on one row of the lattice, where a straight line counts the nodes across.
    hexesBetween: (from, to) => Math.abs(to.hx - from.hx),
  };
}
const MEADOW = groundOver(new Array<GroundKind>(CELLS.width * CELLS.height).fill(GROUND_LAND));
const headquarters = (id: string, seat: number, at: MapNode) => ({
  id,
  kind: 'building',
  seat,
  houseType: HQ,
  set: 'viking',
  ...at,
});

type Stance = 'friend' | 'neutral' | 'enemy';

/** The meadow with the starts of seats 0, 1 and 2 along its middle row, seat 3 closed and seat 4 without
 *  a unit, and the `more` seats and units. Seats 0 and 1 start friendly to each other and every other
 *  pair as enemies, but where `stances` says otherwise; null `stances` store no relation at all. */
function mapOver(
  ground: ComparedGround,
  more: readonly object[] = [],
  moreSeats: readonly { readonly seat: number }[] = [],
  stances: readonly { readonly from: number; readonly to: number; readonly stance: Stance }[] | null = [],
) {
  const { terrain } = openGround(uniformGround(CELLS.width, CELLS.height, 'meadow green', 'meadow 01'));
  const seats = [
    seatRow(0, 'blue'),
    seatRow(1, 'red'),
    seatRow(2, 'yellow'),
    seatRow(3, 'grey', { control: 'none' }),
    seatRow(4, 'green'),
    ...moreSeats,
  ];
  const team = new Set([0, 1]);
  // Without `stances` the map stores no relation, and every pair starts neutral.
  const relations =
    stances === null
      ? []
      : seats.flatMap(({ seat: from }) =>
          seats.flatMap(({ seat: to }) => {
            if (from === to) return [];
            const given = stances?.find((row) => row.from === from && row.to === to)?.stance;
            const stance: Stance = given ?? (team.has(from) && team.has(to) ? 'friend' : 'enemy');
            return [{ from, to, stance }];
          }),
        );
  const script = playersScript({
    seats,
    relations,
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
    isHeadquarters: ({ houseType }: { readonly houseType: string }) => houseType === HQ,
    measure: () => undefined,
  };
}

describe('the comparison’s rows', () => {
  it('give each seat in number order its walking route to the nearest rival, a friend no rival', () => {
    const rows = compareStarts(mapOver(MEADOW), createWalkFlood(), RADIUS);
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
    expect(compareStarts(mapOver(groundOver(river)), createWalkFlood(), RADIUS)[1]).toMatchObject({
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
      profession: 'civilian',
      sex: 'female',
    });
    const rows = compareStarts(
      mapOver(MEADOW, [
        person('u5', 102),
        // 32 hexes west of the headquarters, past the start's surroundings.
        person('u6', 68),
        { id: 'u7', kind: 'building', seat: 2, houseType: 'well', set: 'viking', hx: 110, hy: 36 },
      ]),
      createWalkFlood(),
      RADIUS,
    );
    expect(rows[2]).toMatchObject({ contents: { people: 2, buildings: 2 } });
  });

  it('measure a seat with units but no headquarters round where its units start, its crew aboard its ship', () => {
    const crew = (id: string, seat: number) => ({
      id,
      kind: 'person',
      seat,
      hx: 70,
      hy: 30,
      profession: 'civilian',
      sex: 'female',
      crews: { vehicle: 'u8', inside: true },
    });
    const rows = compareStarts(
      mapOver(
        MEADOW,
        [
          {
            id: 'u8',
            kind: 'vehicle',
            seat: 5,
            hx: 72,
            hy: 32,
            vehicleType: 'ship',
            stock: [{ good: 'wood', amount: 20 }],
          },
          crew('u9', 5),
          { id: 'u10', kind: 'building', seat: 6, houseType: 'well', set: 'viking', hx: 80, hy: 10 },
          { id: 'u11', kind: 'person', seat: 6, hx: 84, hy: 10, profession: 'civilian', sex: 'female' },
        ],
        [seatRow(5, 'cyan'), seatRow(6, 'purple')],
      ),
      createWalkFlood(),
      RADIUS,
    );
    expect(rows[4]).toEqual({ seat: 4, state: 'noStart' });
    expect(rows[5]).toMatchObject({
      state: 'measured',
      start: { at: { hx: 72, hy: 32 }, by: 'units' },
      contents: { people: 1, buildings: 0, goods: 20 },
    });
    expect(rows[6]).toMatchObject({ state: 'measured', start: { at: { hx: 84, hy: 10 }, by: 'units' } });
    expect(rows[0]).toMatchObject({ start: { at: { hx: 20, hy: 20 }, by: 'headquarters' } });
  });

  it('take a rival without a headquarters at its nearest unit', () => {
    const person = (id: string, hx: number) => ({
      id,
      kind: 'person',
      seat: 5,
      hx,
      hy: 20,
      profession: 'civilian',
      sex: 'female',
    });
    const rows = compareStarts(
      mapOver(MEADOW, [person('u5', 50), person('u6', 110)], [seatRow(5, 'cyan')]),
      createWalkFlood(),
      RADIUS,
    );
    expect(rows[1]).toMatchObject({ rival: { kind: 'walk', seat: 5, hexes: 10 } });
    expect(rows[2]).toMatchObject({ rival: { kind: 'walk', seat: 5, hexes: 10 } });
  });

  it('take an enemy at its nearest unit, a neutral seat only at its headquarters and a friend never', () => {
    const person = {
      id: 'u5',
      kind: 'person',
      seat: 5,
      hx: 50,
      hy: 20,
      profession: 'civilian',
      sex: 'female',
    };
    const rows = compareStarts(
      mapOver(MEADOW, [person], [seatRow(5, 'cyan')], [{ from: 1, to: 5, stance: 'neutral' }]),
      createWalkFlood(),
      RADIUS,
    );
    // Seat 1 is neutral toward seat 5, ten hexes away, which has no headquarters, and friendly to seat 0.
    expect(rows[1]).toMatchObject({ rival: { kind: 'walk', seat: 2, hexes: 60 } });
    // Seat 5 is seat 1's enemy, reached at its headquarters.
    expect(rows[5]).toMatchObject({ rival: { kind: 'walk', seat: 1, hexes: 10 } });
  });

  it('take a seat with a headquarters as a rival where the map stores no relation', () => {
    const person = {
      id: 'u5',
      kind: 'person',
      seat: 5,
      hx: 50,
      hy: 20,
      profession: 'civilian',
      sex: 'female',
    };
    const rows = compareStarts(
      mapOver(MEADOW, [person], [seatRow(5, 'cyan')], null),
      createWalkFlood(),
      RADIUS,
    );
    expect(rows[0]).toMatchObject({ rival: { kind: 'walk', seat: 1, hexes: 20 } });
    // Seat 5, ten hexes from seat 1, has no headquarters.
    expect(rows[1]).toMatchObject({ rival: { kind: 'walk', seat: 0, hexes: 20 } });
    expect(rows[5]).toMatchObject({ rival: { kind: 'walk', seat: 1, hexes: 10 } });
  });
});
