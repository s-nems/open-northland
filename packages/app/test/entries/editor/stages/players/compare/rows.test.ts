import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { groundTable } from '@open-northland/data/map-format';
import type { LandscapeKind } from '@open-northland/editor/objects';
import type { StartNode } from '@open-northland/editor/players';
import { GROUND_FACT, NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { playersScript, seatRow } from '../../../../../../../editor/test/fixtures/players.js';
import { openGround } from '../../../../../../../editor/test/support/ground.js';
import { depositUnits } from '../../../../../../src/entries/editor/stages/objects/amounts.js';
import type {
  CatalogueEntry,
  LevelField,
} from '../../../../../../src/entries/editor/stages/objects/catalogue.js';
import {
  comparisonContent,
  createStartComparison,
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

const MEADOW = 0;
const WATER = 1;
const GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
  ],
});

describe('what the comparison makes of the Obiekty catalogue', () => {
  it('counts a tree, the units of a rock and of a deposit by the game’s name of its good, and nothing else', () => {
    const rock = entry('rock 01', 'rocks', { kind: 'amount', good: 'Kamień', goodId: 'stone' });
    const content = comparisonContent({
      grounds: GROUNDS,
      catalogue: [
        entry('tree 01', 'trees', { kind: 'growth' }),
        rock,
        entry('iron 01', 'deposits', { kind: 'amount', good: 'Żelazo', goodId: 'iron' }),
        entry('boulder 01', 'rocks', { kind: 'size' }),
        entry('flowers 01', 'other', { kind: 'fixed' }),
      ],
    });
    if (rock.thing !== 'landscape') throw new Error('the rock is a landscape kind');
    expect(content.measure('tree 01', 1)).toEqual({ column: 'trees' });
    expect(content.measure('rock 01', 3)).toEqual({ column: 'stone', units: depositUnits(rock.kind, 3) });
    expect(content.measure('iron 01', 6)).toEqual({
      column: 'deposits',
      good: 'Żelazo',
      units: depositUnits(rock.kind, 6),
    });
    expect(content.measure('boulder 01', 1)).toBeUndefined();
    expect(content.measure('flowers 01', 1)).toBeUndefined();
  });
});

/** A meadow of 60 x 20 cells, its world open everywhere. */
const CELLS = { width: 60, height: 20 };
const NODES = { width: CELLS.width * HALF_CELLS_PER_CELL, height: CELLS.height * HALF_CELLS_PER_CELL };
const HQ = 'hq';
const hexes: NodeFactsAnswer = {
  ...NODES,
  facts: new Uint8Array(NODES.width * NODES.height).fill(NODE_FACT.walk | NODE_FACT.build | NODE_FACT.zone),
  ground: new Uint8Array(NODES.width * NODES.height).fill(GROUND_FACT.walk | GROUND_FACT.build),
  taken: new Uint32Array(0),
  takerEntities: new Int32Array(0),
  takerLandscapes: new Int32Array(0),
};
const world = { hexes, snapshot: { tick: 0, entities: [], events: [] } };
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
  const cells = new Uint16Array(CELLS.width * CELLS.height).fill(MEADOW);
  const { model } = openGround({
    ...CELLS,
    materials: ['meadow green', 'water shallow'],
    patterns: ['meadow 01', 'water 01'],
    cells,
    a: cells,
    b: cells,
  });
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
  const comparison = createStartComparison(
    model,
    comparisonContent({ grounds: GROUNDS, catalogue: [] }),
    (_h, _l, at) => ({
      kept: [at],
      walls: [at],
      grass: [],
    }),
  );
  return { model, read, comparison };
}

describe('the comparison’s rows', () => {
  it('give each seat in number order its walking route to the nearest rival, a team mate no rival', () => {
    const { read, comparison } = opened();
    const rows = comparison.rows(read(), world);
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

  it('follow the ground: water painted across the map leaves the rival out of reach on foot', () => {
    const { model, read, comparison } = opened();
    expect(comparison.rows(read(), world)[1]).toMatchObject({ rival: { kind: 'walk', hexes: 60 } });
    const edit = model.editTerrain(null);
    // Four columns of water cells between seat 1 and seat 2, every row.
    for (let row = 0; row < CELLS.height; row++) {
      for (let column = 34; column < 38; column++) {
        edit.set('groundA', row * CELLS.width + column, WATER);
        edit.set('groundB', row * CELLS.width + column, WATER);
      }
    }
    edit.finish({ name: { key: 'terrain.steps.paint', params: {} }, stage: 'terrain' });
    expect(comparison.rows(read(), world)[1]).toMatchObject({
      rival: { kind: 'unreachable', seat: 2, hexes: 60 },
    });
    comparison.dispose();
  });
});
