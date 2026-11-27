import {
  GROUND_LAND,
  GROUND_WATER,
  type GroundKind,
  groundLattice,
  HALF_CELLS_PER_CELL,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
} from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { type EditorTerrain, NO_OBJECT } from '../../src/model/index.js';
import {
  COMPARISON_RADIUS_HEXES,
  createWalkFlood,
  lowestOf,
  type MeasuredObject,
  startContents,
  surroundingsOf,
  type WalkingGround,
} from '../../src/players/comparison.js';
import { startOf } from '../../src/players/start-units.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { openGround, uniformGround } from '../support/ground.js';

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
    expect(surroundingsOf(terrain, CENTRE, () => false, measure)).toEqual({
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
    expect(surroundingsOf(terrain, CENTRE, (node) => open.has(node), measure).room).toBe(2);
  });
});

/** Ground of `width x height` nodes whose every edge to a neighbour is open. */
function openEdges(width: number, height: number): Uint8Array {
  const edges = new Uint8Array(width * height);
  for (let hy = 0; hy < height; hy++) {
    for (let hx = 0; hx < width; hx++) {
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        const x = hexEdgeNeighbourX(hx, hy, edge);
        const y = hexEdgeNeighbourY(hy, edge);
        const node = hy * width + hx;
        if (x >= 0 && y >= 0 && x < width && y < height) edges[node] = (edges[node] ?? 0) | (1 << edge);
      }
    }
  }
  return edges;
}

describe('the walking route to the nearest rival', () => {
  it('goes round what stands in the way, one hex a step', () => {
    const width = 12;
    // Column 5 of the first two rows takes no step: the route goes down to the third row and back up.
    const blocked = new Set([5, width + 5]);
    const ground: WalkingGround = {
      width,
      height: 3,
      edges: openEdges(width, 3),
      enters: (node) => !blocked.has(node),
    };
    const flood = createWalkFlood();
    expect(flood.nearest(ground, { hx: 0, hy: 0 }, [{ seat: 1, hx: 10, hy: 0 }])).toEqual({
      seat: 1,
      hexes: 12,
    });
    const open = { ...ground, enters: () => true };
    expect(flood.nearest(open, { hx: 0, hy: 0 }, [{ seat: 1, hx: 10, hy: 0 }])).toEqual({
      seat: 1,
      hexes: 10,
    });
  });

  it('finds the rival nearest by the route, not by the straight line', () => {
    const width = 30;
    // A wall across the lattice west of the start, but for its last row.
    const ground: WalkingGround = {
      width,
      height: 20,
      edges: openEdges(width, 20),
      enters: (node) => node % width !== 9 || Math.floor(node / width) === 19,
    };
    const from = { hx: 10, hy: 0 };
    const goals = [
      { seat: 2, hx: 5, hy: 0 },
      { seat: 3, hx: 22, hy: 0 },
    ];
    expect(createWalkFlood().nearest(ground, from, goals)).toEqual({ seat: 3, hexes: 12 });
  });

  it('crosses no river the ground’s edges close, and takes the ford', () => {
    const width = 12;
    const height = 6;
    /** Two columns of water cells down the map, but for the ford's row. */
    const riverColumns = new Set([width / 2, width / 2 + 1]);
    const river = (ford: boolean): GroundKind[] =>
      Array.from({ length: width * height }, (_, cell) =>
        riverColumns.has(cell % width) && !(ford && Math.floor(cell / width) === height / 2)
          ? GROUND_WATER
          : GROUND_LAND,
      );
    const walk = (ford: boolean): WalkingGround => {
      const { edges } = groundLattice(width, height, river(ford), river(ford));
      return {
        width: width * HALF_CELLS_PER_CELL,
        height: height * HALF_CELLS_PER_CELL,
        edges,
        enters: () => true,
      };
    };
    const from = { hx: 6, hy: 6 };
    const goals = [{ seat: 1, hx: 18, hy: 6 }];
    const flood = createWalkFlood();
    expect(flood.nearest(walk(false), from, goals)).toBeNull();
    expect(flood.nearest(walk(true), from, goals)?.seat).toBe(1);
  });
});

describe('the mark of a column', () => {
  it('goes to the lowest value only where the values differ', () => {
    expect(lowestOf([5, 3, null, 8])).toBe(3);
    expect(lowestOf([4, 4, null])).toBeNull();
    expect(lowestOf([7])).toBeNull();
    expect(lowestOf([])).toBeNull();
  });
});

describe('what a start holds', () => {
  it('counts its people, its buildings and the goods in their stock', () => {
    const units: Unit[] = [
      {
        id: 'u1',
        kind: 'building',
        hx: 100,
        hy: 100,
        seat: 0,
        house: 'hq',
        level: 0,
        stock: [
          { good: 'wood', count: 10 },
          { good: 'stone', count: 5 },
        ],
      },
      { id: 'u2', kind: 'building', hx: 106, hy: 100, seat: 0, house: 'well', level: 0 },
      { id: 'u3', kind: 'person', hx: 102, hy: 102, seat: 0, tribe: 'viking', job: 'woman' },
      { id: 'u4', kind: 'person', hx: 98, hy: 102, seat: 0, tribe: 'viking', job: 'scout' },
      { id: 'u5', kind: 'animal', hx: 96, hy: 100, seat: 0, species: 'cow' },
    ] as Unit[];
    const script = playersScript({ seats: [seatRow(0, 'blue')], units });
    const start = startOf(script, 0, (house) => house === 'hq', 200, 200);
    if (start === null) throw new Error('the seat has a headquarters');
    expect(startContents(start)).toEqual({ people: 2, buildings: 2, goods: 15 });
  });
});
