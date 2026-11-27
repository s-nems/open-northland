import {
  GROUND_LAND,
  GROUND_WATER,
  type GroundKind,
  groundLattice,
  HALF_CELLS_PER_CELL,
} from '@open-northland/data';
import type { LandscapeKind } from '@open-northland/editor/objects';
import type { StartNode } from '@open-northland/editor/players';
import { GROUND_FACT, NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { playersScript, seatRow } from '../../../../../../../editor/test/fixtures/players.js';
import { openGround, uniformGround } from '../../../../../../../editor/test/support/ground.js';
import { depositUnits } from '../../../../../../src/entries/editor/stages/objects/amounts.js';
import type {
  CatalogueEntry,
  LevelField,
} from '../../../../../../src/entries/editor/stages/objects/catalogue.js';
import {
  createStartComparison,
  objectMeasure,
} from '../../../../../../src/entries/editor/stages/players/compare/rows.js';
import { createViewReader } from '../../../../../../src/entries/editor/stages/players/view.js';

/** A landscape entry of the catalogue: its kind of `category` and what its level means. */
function entry(name: string, category: LandscapeKind['category'], level: LevelField): CatalogueEntry {
  return {
    thing: 'landscape',
    kind: {
      name,
      category,
      ground: { anywhere: false, land: true, water: false },
      ownable: false,
      highest: 6,
      states: 6,
    },
    label: name,
    gameName: null,
    level,
    group: null,
    rarelyPlaced: false,
    size: null,
    bodyCells: 0,
    alike: null,
    search: { name: [], graphic: [], category: [] },
  };
}

describe('what the comparison makes of the Obiekty catalogue', () => {
  it('counts a tree, the units of a rock and of a deposit by the game’s name of its good, and nothing else', () => {
    const rock = entry('rock 01', 'rocks', { kind: 'amount', good: 'Kamień', goodId: 'stone' });
    const measure = objectMeasure([
      entry('tree 01', 'trees', { kind: 'growth' }),
      rock,
      entry('iron 01', 'deposits', { kind: 'amount', good: 'Żelazo', goodId: 'iron' }),
      entry('boulder 01', 'rocks', { kind: 'size' }),
      entry('flowers 01', 'other', { kind: 'fixed' }),
    ]);
    if (rock.thing !== 'landscape') throw new Error('the rock is a landscape kind');
    expect(measure('tree 01', 1)).toEqual({ column: 'trees' });
    expect(measure('rock 01', 3)).toEqual({ column: 'stone', units: depositUnits(rock.kind, 3) });
    expect(measure('iron 01', 6)).toEqual({
      column: 'deposits',
      good: 'Żelazo',
      units: depositUnits(rock.kind, 6),
    });
    expect(measure('boulder 01', 1)).toBeUndefined();
    expect(measure('flowers 01', 1)).toBeUndefined();
  });
});

/** A meadow of 60 x 20 cells, its world open everywhere. */
const CELLS = { width: 60, height: 20 };
const NODES = { width: CELLS.width * HALF_CELLS_PER_CELL, height: CELLS.height * HALF_CELLS_PER_CELL };
const HQ = 'hq';
/** The cell columns of the river the second walk meets. */
const RIVER = { from: 34, to: 38 };
const hexes: NodeFactsAnswer = {
  ...NODES,
  facts: new Uint8Array(NODES.width * NODES.height).fill(NODE_FACT.walk | NODE_FACT.build | NODE_FACT.zone),
  ground: new Uint8Array(NODES.width * NODES.height).fill(GROUND_FACT.walk | GROUND_FACT.build),
  taken: new Uint32Array(0),
  takerEntities: new Int32Array(0),
  takerLandscapes: new Int32Array(0),
};
/** The world over the map's cells of land and water kinds. */
const worldOver = (kinds: readonly GroundKind[]) => ({
  hexes,
  groundEdges: groundLattice(CELLS.width, CELLS.height, kinds, kinds).edges,
});
const MEADOW_WORLD = worldOver(new Array<GroundKind>(CELLS.width * CELLS.height).fill(GROUND_LAND));
const headquarters = (id: string, seat: number, at: StartNode) => ({
  id,
  kind: 'building',
  seat,
  house: HQ,
  level: 0,
  ...at,
});

/** The meadow with the starts of seats 0, 1 and 2 along its middle row, seats 0 and 1 a team, seat 3
 *  closed and seat 4 without a headquarters. */
function opened() {
  const { model } = openGround(uniformGround(CELLS.width, CELLS.height, 'meadow green', 'meadow 01'));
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
    ],
  });
  model.setDocument(null, 'script', script, ['units', 'seats']);
  const choices = { isHeadquarters: (house: string) => house === HQ };
  const read = createViewReader(model, choices, () => NODES);
  const comparison = createStartComparison(model, objectMeasure([]), (_house, _level, at) => ({
    kept: [at],
    walls: [at],
    grass: [],
  }));
  return { read, comparison };
}

describe('the comparison’s rows', () => {
  it('give each seat in number order its walking route to the nearest rival, a team mate no rival', () => {
    const { read, comparison } = opened();
    const rows = comparison.rows(read(), MEADOW_WORLD);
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

  it('walk only the edges the world’s ground opens: water across the map leaves the rival out of reach', () => {
    const { read, comparison } = opened();
    // Four columns of water cells between seat 1 and seat 2, every row.
    const river = Array.from(
      { length: CELLS.width * CELLS.height },
      (_, cell): GroundKind =>
        cell % CELLS.width >= RIVER.from && cell % CELLS.width < RIVER.to ? GROUND_WATER : GROUND_LAND,
    );
    expect(comparison.rows(read(), worldOver(river))[1]).toMatchObject({
      rival: { kind: 'unreachable', seat: 2, hexes: 60 },
    });
  });
});
