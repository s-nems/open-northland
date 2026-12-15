import { HALF_CELLS_PER_CELL, type NodeBox, type TerrainMapFile } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { groundLatticeOf, groundTable } from '../../src/derive/ground.js';
import { relaidGroundLattice, relowerTerrain, type TerrainCellBox } from '../../src/lower/relower.js';
import { lowerTerrain } from '../../src/lower/terrain.js';
import type { DecodedTerrain } from '../../src/terrain/decoded.js';
import { MAP_FORMAT_VERSION } from '../../src/version.js';
import { GROUND_VIEW, PATTERN } from '../support/ground.js';

const WIDTH = 30;
const HEIGHT = 26;
const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
const NODE_HEIGHT = HEIGHT * HALF_CELLS_PER_CELL;
const TABLE = groundTable(GROUND_VIEW);
/** Mostly meadow and water, so regions both above and below the smallest continent occur. */
const PATTERN_ROLLS = [
  PATTERN.meadow,
  PATTERN.meadow,
  PATTERN.meadow,
  PATTERN.water,
  PATTERN.water,
  PATTERN.mountain,
  PATTERN.moor,
  PATTERN.border,
];
const MAX_ELEVATION = 255;
const ROUNDS = 120;

function rolls(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor(state / 65_536) % below;
  };
}

/** Ascending distinct indexes below `count`, each kept at `percent` in a hundred. */
function someOf(roll: (below: number) => number, count: number, percent: number): Uint32Array {
  const out: number[] = [];
  for (let i = 0; i < count; i++) if (roll(100) < percent) out.push(i);
  return Uint32Array.from(out);
}

function randomTerrain(roll: (below: number) => number): DecodedTerrain {
  const cells = WIDTH * HEIGHT;
  const nodes = NODE_WIDTH * NODE_HEIGHT;
  const pattern = () => PATTERN_ROLLS[roll(PATTERN_ROLLS.length)] ?? PATTERN.meadow;
  const shadeCells = someOf(roll, cells, 3);
  const roughNodes = someOf(roll, nodes, 2);
  const roadNodes = someOf(roll, nodes, 4);
  const kindNodes = roadNodes.filter(() => roll(2) === 0);
  return {
    header: { document: 'terrain', format: MAP_FORMAT_VERSION, map: 'losowa' },
    width: WIDTH,
    height: HEIGHT,
    materials: { names: ['meadow green'], cells: new Uint16Array(cells) },
    ground: {
      names: GROUND_VIEW.patterns.map(({ editName }) => editName ?? ''),
      a: Uint16Array.from({ length: cells }, pattern),
      b: Uint16Array.from({ length: cells }, pattern),
    },
    transitions: {
      names: ['meadow water'],
      layers: [
        { a: Uint16Array.from({ length: cells }, () => roll(4)), b: new Uint16Array(cells) },
        { a: new Uint16Array(cells), b: Uint16Array.from({ length: cells }, () => roll(4)) },
      ],
    },
    elevation: Uint8Array.from({ length: cells }, () => roll(MAX_ELEVATION + 1)),
    tints: Uint32Array.from({ length: cells }, () => roll(3)),
    shade: { cells: shadeCells, values: Uint8Array.from(shadeCells, () => roll(200)) },
    roughness: { nodes: roughNodes, values: Uint8Array.from(roughNodes, () => roll(6)) },
    roads: {
      nodes: roadNodes,
      kinds: { names: ['overlay road earth'], nodes: kindNodes, values: new Uint16Array(kindNodes.length) },
    },
    objects: {
      names: ['tree pine'],
      nodes: Uint32Array.of(3 * NODE_WIDTH + 7),
      types: Uint16Array.of(0),
      levels: Uint8Array.of(2),
      owners: { nodes: new Uint32Array(0), seats: new Uint8Array(0) },
      chests: [],
    },
    fish: [],
    picks: { transitions: new Uint32Array(0) },
  };
}

function randomCellBox(roll: (below: number) => number): TerrainCellBox {
  const [minCol, maxCol] = [roll(WIDTH), roll(WIDTH)].sort((p, q) => p - q) as [number, number];
  const side = 1 + roll(6);
  const minRow = roll(HEIGHT);
  return {
    minCol,
    maxCol: Math.min(maxCol, minCol + side),
    minRow,
    maxRow: Math.min(HEIGHT - 1, minRow + side),
  };
}

function randomNodeBox(roll: (below: number) => number): NodeBox {
  const minHx = roll(NODE_WIDTH);
  const minHy = roll(NODE_HEIGHT);
  return {
    minHx,
    maxHx: Math.min(NODE_WIDTH - 1, minHx + roll(12)),
    minHy,
    maxHy: Math.min(NODE_HEIGHT - 1, minHy + roll(12)),
  };
}

/** `terrain` with its cell lanes rewritten inside `cells` and its node lanes inside `nodes`, as an edit
 *  of the ground, the heights, the road and the exceptions does. */
function edited(
  terrain: DecodedTerrain,
  roll: (below: number) => number,
  cells: TerrainCellBox | null,
  nodes: NodeBox | null,
): DecodedTerrain {
  const inCells = (cell: number) => {
    const column = cell % WIDTH;
    const row = (cell - column) / WIDTH;
    return (
      cells !== null &&
      column >= cells.minCol &&
      column <= cells.maxCol &&
      row >= cells.minRow &&
      row <= cells.maxRow
    );
  };
  const inNodes = (node: number) => {
    const hx = node % NODE_WIDTH;
    const hy = (node - hx) / NODE_WIDTH;
    return nodes !== null && hx >= nodes.minHx && hx <= nodes.maxHx && hy >= nodes.minHy && hy <= nodes.maxHy;
  };
  const lane = <T extends Uint8Array | Uint16Array | Uint32Array>(from: T, value: () => number): T => {
    const out = from.slice() as T;
    for (let cell = 0; cell < out.length; cell++) if (inCells(cell)) out[cell] = value();
    return out;
  };
  const pattern = () => PATTERN_ROLLS[roll(PATTERN_ROLLS.length)] ?? PATTERN.meadow;
  /** The set `set` with each index for which `inside` holds kept or dropped by a roll. */
  const reroll = (set: Uint32Array, count: number, inside: (i: number) => boolean) => {
    const keep: number[] = [];
    for (let i = 0; i < count; i++) {
      const held = set.includes(i);
      if (inside(i) ? roll(10) === 0 : held) keep.push(i);
    }
    return Uint32Array.from(keep);
  };
  const shadeCells = reroll(terrain.shade.cells, WIDTH * HEIGHT, inCells);
  const roughNodes = reroll(terrain.roughness.nodes, NODE_WIDTH * NODE_HEIGHT, inNodes);
  const roadNodes = reroll(terrain.roads.nodes, NODE_WIDTH * NODE_HEIGHT, inNodes);
  const heldValue = (set: Uint32Array, values: ArrayLike<number>, index: number) =>
    values[set.indexOf(index)];
  return {
    ...terrain,
    ground: { ...terrain.ground, a: lane(terrain.ground.a, pattern), b: lane(terrain.ground.b, pattern) },
    transitions: {
      ...terrain.transitions,
      layers: [
        { a: lane(terrain.transitions.layers[0].a, () => roll(4)), b: terrain.transitions.layers[0].b },
        { a: terrain.transitions.layers[1].a, b: lane(terrain.transitions.layers[1].b, () => roll(4)) },
      ],
    },
    elevation: lane(terrain.elevation, () => roll(MAX_ELEVATION + 1)),
    ...(terrain.tints !== undefined && { tints: lane(terrain.tints, () => roll(3)) }),
    shade: {
      cells: shadeCells,
      values: Uint8Array.from(shadeCells, (cell) =>
        inCells(cell) ? roll(200) : (heldValue(terrain.shade.cells, terrain.shade.values, cell) ?? 0),
      ),
    },
    roughness: {
      nodes: roughNodes,
      values: Uint8Array.from(roughNodes, (node) =>
        inNodes(node) ? roll(6) : (heldValue(terrain.roughness.nodes, terrain.roughness.values, node) ?? 0),
      ),
    },
    // Every kind dropped, so an edit of the road also takes a map from road kinds to none.
    roads: nodes === null ? terrain.roads : { nodes: roadNodes },
  };
}

function cellBlockOutside(cell: number, box: NodeBox | null): boolean {
  const column = cell % WIDTH;
  const row = (cell - column) / WIDTH;
  if (box === null) return true;
  const hx = column * HALF_CELLS_PER_CELL;
  const hy = row * HALF_CELLS_PER_CELL;
  return hx + 1 < box.minHx || hx > box.maxHx || hy + 1 < box.minHy || hy > box.maxHy;
}

/** Throws unless every node lane value and cell ground outside `box` is the same in both lowerings. */
function expectSameOutside(before: TerrainMapFile, after: TerrainMapFile, box: NodeBox | null): void {
  for (let node = 0; node < NODE_WIDTH * NODE_HEIGHT; node++) {
    const hx = node % NODE_WIDTH;
    const hy = (node - hx) / NODE_WIDTH;
    if (box !== null && hx >= box.minHx && hx <= box.maxHx && hy >= box.minHy && hy <= box.maxHy) continue;
    expect(
      [after.lattice.kinds[node], after.lattice.edges[node], after.roughness[node]],
      `node ${node}`,
    ).toEqual([before.lattice.kinds[node], before.lattice.edges[node], before.roughness[node]]);
  }
  for (let cell = 0; cell < WIDTH * HEIGHT; cell++) {
    if (!cellBlockOutside(cell, box)) continue;
    expect([after.ground.a[cell], after.ground.b[cell]], `cell ${cell}`).toEqual([
      before.ground.a[cell],
      before.ground.b[cell],
    ]);
  }
}

describe('terrain lowered again after a change', () => {
  it('equals the whole lowering for random boxed edits and names every node that may differ', () => {
    for (let round = 0; round < ROUNDS; round++) {
      const roll = rolls(round + 1);
      const terrain = randomTerrain(roll);
      const previous = lowerTerrain(terrain, TABLE);
      const cells = roll(4) === 0 ? null : randomCellBox(roll);
      const nodes = roll(3) === 0 ? null : randomNodeBox(roll);
      const after = edited(terrain, roll, cells, nodes);
      const relowered = relowerTerrain(previous, after, TABLE, { cells, nodes });
      const whole = lowerTerrain(after, TABLE);
      expect(relowered?.map, `round ${round}`).toEqual(whole);
      expectSameOutside(previous, whole, relowered?.nodes ?? null);
    }
  });

  it('keeps the continents of a change that turns no node to another kind', () => {
    const roll = rolls(3);
    const terrain = randomTerrain(roll);
    const previous = lowerTerrain(terrain, TABLE);
    const box = { minCol: 10, maxCol: 14, minRow: 10, maxRow: 14 };
    const elevation = terrain.elevation.slice();
    for (let row = box.minRow; row <= box.maxRow; row++)
      for (let column = box.minCol; column <= box.maxCol; column++) elevation[row * WIDTH + column] = 9;
    const relowered = relowerTerrain(previous, { ...terrain, elevation }, TABLE, { cells: box, nodes: null });
    expect(relowered?.map.continents).toBe(previous.continents);
  });

  it('lays the ground lattice again over a changed box as the whole ground lays it', () => {
    for (let round = 0; round < ROUNDS; round++) {
      const roll = rolls(round + 1);
      const terrain = randomTerrain(roll);
      const before = groundLatticeOf(WIDTH, HEIGHT, terrain.ground, TABLE);
      const cells = randomCellBox(roll);
      const after = edited(terrain, roll, cells, null);
      const relaid = relaidGroundLattice(before, WIDTH, HEIGHT, after.ground, TABLE, cells);
      const whole = groundLatticeOf(WIDTH, HEIGHT, after.ground, TABLE);
      expect(relaid.lattice, `round ${round}`).toEqual(whole);
      expect(relaid.kindsChanged, `round ${round}`).toBe(
        whole.kinds.some((kind, at) => kind !== before.kinds[at]),
      );
    }
  });

  it('lowers changed landscape objects alone, as the whole lowering does', () => {
    for (let round = 0; round < OBJECT_ROUNDS; round++) {
      const roll = rolls(round + 1);
      const terrain = { ...randomTerrain(roll), objects: randomObjects(roll) };
      const previous = lowerTerrain(terrain, TABLE);
      const after = { ...terrain, objects: randomObjects(roll) };
      const relowered = relowerTerrain(previous, after, TABLE, {
        cells: null,
        nodes: null,
        objects: after.objects,
      });
      expect(relowered?.map, `round ${round}`).toEqual(lowerTerrain(after, TABLE));
      expect(relowered?.nodes, `round ${round}`).toBeNull();
    }
  });

  it('refuses objects of a name an alias renames', () => {
    const roll = rolls(5);
    const terrain = randomTerrain(roll);
    const objects = { ...terrain.objects, names: ['tree pine', 'tree pine'] };
    const previous = lowerTerrain(terrain, TABLE);
    expect(relowerTerrain(previous, terrain, TABLE, { cells: null, nodes: null, objects })).toBeNull();
  });
});

const OBJECT_ROUNDS = 40;
const OBJECT_NAMES = ['tree pine', 'stone', 'chest'];
const MAX_LEVEL = 9;
const SEATS = 4;
const TINT = 0x336699;

/** Objects on about one node in twenty, some owned, tinted, endless or holding a chest. */
function randomObjects(roll: (below: number) => number): DecodedTerrain['objects'] {
  const nodes = someOf(roll, NODE_WIDTH * NODE_HEIGHT, 5);
  const owned = nodes.filter(() => roll(4) === 0);
  const tinted = nodes.filter(() => roll(6) === 0);
  const chestNodes = nodes.filter(() => roll(10) === 0);
  return {
    names: OBJECT_NAMES,
    nodes,
    types: Uint16Array.from(nodes, () => roll(OBJECT_NAMES.length)),
    levels: Uint8Array.from(nodes, () => roll(MAX_LEVEL + 1)),
    owners: { nodes: owned, seats: Uint8Array.from(owned, () => roll(SEATS)) },
    tints: { nodes: tinted, values: Uint32Array.from(tinted, () => TINT) },
    infinite: nodes.filter(() => roll(8) === 0),
    chests: Array.from(chestNodes, (node) => ({
      hx: node % NODE_WIDTH,
      hy: Math.floor(node / NODE_WIDTH),
      contents: 'archers' as const,
    })),
  };
}
