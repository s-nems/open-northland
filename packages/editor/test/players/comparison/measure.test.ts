import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { type EditorTerrain, NO_OBJECT } from '../../../src/model/index.js';
import {
  COMPARISON_RADIUS_HEXES,
  goodsIn,
  type MeasuredObject,
  surroundingsOf,
} from '../../../src/players/comparison/measure.js';
import { startOf } from '../../../src/players/start-units.js';
import { playersScript, seatRow } from '../../fixtures/players.js';
import { openGround, uniformGround } from '../../support/ground.js';

type Unit = ScriptDocument['units'][number];

/** A map of 40 x 40 cells, its headquarters in the middle, row 40 of the lattice. */
const CELLS = 40;
const NODES = CELLS * HALF_CELLS_PER_CELL;
const CENTRE = { hx: 40, hy: 40 };
const index = (hx: number, hy: number) => hy * NODES + hx;
/** Along one row of the lattice each step east is one hex. */
const atHexesEast = (hexes: number) => ({ hx: CENTRE.hx + hexes, hy: CENTRE.hy });

/** What each kind of the test's objects is to the comparison. */
const MEASURES: Readonly<Record<string, MeasuredObject>> = {
  tree: { column: 'trees' },
  rock: { column: 'stone', units: 0 },
  iron: { column: 'deposits', good: 'iron', units: 0 },
  gold: { column: 'deposits', good: 'gold', units: 0 },
};
/** A rock or a deposit holds as many units as its level. */
const measure = (name: string, level: number): MeasuredObject | undefined => {
  const measured = MEASURES[name];
  return measured === undefined || measured.column === 'trees' ? measured : { ...measured, units: level };
};

/** The test map with `objects` on its nodes and `fish` in its shoals. */
function terrainWith(
  objects: readonly {
    readonly name: string;
    readonly level: number;
    readonly hx: number;
    readonly hy: number;
  }[],
  fish: EditorTerrain['fish'],
): EditorTerrain {
  const { terrain } = openGround(uniformGround(CELLS, CELLS, 'meadow green', 'meadow 01'));
  const names = [...new Set(objects.map((object) => object.name))];
  const objectType = new Uint32Array(NODES * NODES).fill(NO_OBJECT);
  const objectLevel = new Uint8Array(NODES * NODES);
  for (const { name, level, hx, hy } of objects) {
    objectType[index(hx, hy)] = names.indexOf(name);
    objectLevel[index(hx, hy)] = level;
  }
  return {
    ...terrain,
    names: { ...terrain.names, objects: names },
    lanes: { ...terrain.lanes, objectType, objectLevel },
    fish,
  };
}

describe('a start’s surroundings', () => {
  it('count the trees, the stone, each deposit’s units and the fish within the radius, and none past it', () => {
    const inside = atHexesEast(COMPARISON_RADIUS_HEXES);
    const outside = atHexesEast(COMPARISON_RADIUS_HEXES + 1);
    const terrain = terrainWith(
      [
        { name: 'tree', level: 5, hx: 41, hy: 40 },
        { name: 'tree', level: 1, hx: 30, hy: 44 },
        { name: 'tree', level: 5, ...inside },
        { name: 'tree', level: 5, ...outside },
        { name: 'rock', level: 4, hx: 38, hy: 38 },
        { name: 'rock', level: 6, hx: 45, hy: 47 },
        { name: 'iron', level: 5, hx: 50, hy: 40 },
        { name: 'gold', level: 3, hx: 42, hy: 30 },
        { name: 'iron', level: 6, hx: 40, hy: 72 },
        { name: 'flowers', level: 1, hx: 39, hy: 40 },
      ],
      [
        { hx: 20, hy: 40, count: 10 },
        { hx: 40, hy: 20, count: 7 },
        { hx: 40, hy: 75, count: 20 },
      ],
    );
    expect(surroundingsOf(terrain, CENTRE, () => false, measure, COMPARISON_RADIUS_HEXES)).toEqual({
      room: 0,
      trees: 3,
      stone: 10,
      deposits: 8,
      depositGoods: new Map([
        ['iron', 5],
        ['gold', 3],
      ]),
      fish: 17,
    });
  });

  it('count the nodes a building’s walls may stand on as cells, four nodes to a cell', () => {
    const terrain = terrainWith([], []);
    const open = new Set([
      ...Array.from({ length: 9 }, (_, at) => index(CENTRE.hx + at, CENTRE.hy)),
      // Past the radius the ground counts for nothing.
      index(CENTRE.hx + COMPARISON_RADIUS_HEXES + 1, CENTRE.hy),
    ]);
    expect(
      surroundingsOf(terrain, CENTRE, (node) => open.has(node), measure, COMPARISON_RADIUS_HEXES).room,
    ).toBe(2);
  });
});

describe('what a start holds', () => {
  it('counts the goods in the stock of its buildings and vehicles', () => {
    const units: Unit[] = [
      {
        id: 'u1',
        kind: 'building',
        hx: 100,
        hy: 100,
        seat: 0,
        houseType: 'hq',
        set: 'viking',
        stock: [
          { good: 'wood', amount: 10 },
          { good: 'stone', amount: 5 },
        ],
      },
      { id: 'u2', kind: 'building', hx: 106, hy: 100, seat: 0, houseType: 'well', set: 'viking' },
      { id: 'u3', kind: 'person', hx: 102, hy: 102, seat: 0, tribe: 'viking', job: 'woman' },
      { id: 'u4', kind: 'person', hx: 98, hy: 102, seat: 0, tribe: 'viking', job: 'scout' },
      { id: 'u5', kind: 'animal', hx: 96, hy: 100, seat: 0, species: 'cow' },
    ] as Unit[];
    const script = playersScript({ seats: [seatRow(0, 'blue')], units });
    const start = startOf(script, 0, ({ houseType }) => houseType === 'hq', 200, 200);
    if (start === null) throw new Error('the seat has a headquarters');
    expect(goodsIn(start.units)).toBe(15);
  });
});
