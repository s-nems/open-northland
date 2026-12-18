import { type DecodedTerrain, type GroundView, transitionRef } from '@open-northland/map-format';
import { type EditorTerrain, type MapModel, openMapModel } from '../../src/model/index.js';
import type { GroundRules } from '../../src/terrain/ground-rules.js';
import { triangleRankA, triangleRankB } from '../../src/terrain/triangles.js';
import { openedFixture } from '../fixtures/map.js';

/** The patterns of a block set named like the content's: `blocks x blocks` blocks of 3 x 4 cells. */
export function blockNames(family: string, blocks: number, suffix = ''): string[] {
  const names: string[] = [];
  const two = (n: number) => String(n).padStart(2, '0');
  for (let blockRow = 0; blockRow < blocks; blockRow++) {
    for (let blockColumn = 0; blockColumn < blocks; blockColumn++) {
      for (let row = 0; row < 4; row++) {
        for (let column = 0; column < 3; column++) {
          const numbered = column + ([0, 1, 1, 2][row] ?? 0);
          names.push(`block ${family} ${blockColumn}${blockRow} ${two(numbered)} ${two(row)}${suffix}`);
        }
      }
    }
  }
  return names;
}

/** The page a pattern of {@link blockNames} lays: one per block, named by its family and block. */
export function blockPage(editName: string): string | null {
  return /^block .+ \d\d(?= \d\d \d\d)/.exec(editName)?.[0] ?? null;
}

const patterns = (names: readonly string[], editGroups: readonly string[], logicType: number) =>
  names.map((editName) => ({ editName, editGroups, logicType, texture: blockPage(editName) }));

/**
 * A content set of seven materials, by priority: `meadow green` (2 x 2 blocks and the single
 * `meadow 01`), `mountain all` (one pattern of a listed kind, painted whole), `water shallow` (one
 * block), `plaster 1x1` and `mud 2x2` of no ground kind, `house all` (one pattern of no listed kind,
 * so no tool paints it) and void (`misc`). Meadow and house ground walk at a cost of 2, mountain 4,
 * plaster and mud 3, water 1.
 */
export const GROUND_VIEW: GroundView = {
  patterns: [
    ...patterns(['border'], ['misc'], 0),
    ...patterns(['meadow 01'], ['meadow green', 'meadow all'], 2),
    ...patterns(blockNames('meadow', 2), ['meadow green', 'meadow all'], 2),
    ...patterns(['mountain 01'], ['mountain all'], 3),
    ...patterns(blockNames('water shallow', 1), ['water shallow', 'water all'], 1),
    ...patterns(blockNames('plaster', 1), ['plaster 1x1', 'plaster all'], 10),
    ...patterns(blockNames('mud', 2), ['mud 2x2', 'mud all'], 10),
    ...patterns(['overlay house'], ['house all'], 2),
  ],
  pointTypes: [
    { name: 'meadow', patternGroup: 'meadow all' },
    { name: 'mountain', patternGroup: 'mountain all' },
    { name: 'water', patternGroup: 'water all' },
    { name: 'House', patternGroup: 'house all' },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false, moveResistance: 1 },
    { type: 2, isWater: false, humanCanWalkOn: true, moveResistance: 2 },
    { type: 3, isWater: false, humanCanWalkOn: true, moveResistance: 4 },
    { type: 10, isWater: false, humanCanWalkOn: true, moveResistance: 3 },
  ],
};

/**
 * The transition records of the content set: three of meadow, of which the rule writes the first
 * two, one of mountain and none of water.
 */
export const GROUND_TRANSITIONS = [
  { editName: 'meadow 1', pointType: 'meadow' },
  { editName: 'meadow 2', pointType: 'meadow' },
  { editName: 'mountain 1', pointType: 'Mountain' },
  { editName: 'coast 1', pointType: 'meadow' },
];

/** A terrain to open: its size, dictionaries and the lanes a test sets; the rest is flat and bare. */
export interface GroundFixture {
  readonly width: number;
  readonly height: number;
  readonly materials: readonly string[];
  readonly patterns: readonly string[];
  /** Per cell, an index into `materials`. */
  readonly cells: ArrayLike<number>;
  /** Per cell, an index into `patterns` for each triangle. */
  readonly a: ArrayLike<number>;
  readonly b: ArrayLike<number>;
  readonly elevation?: ArrayLike<number>;
}

/** The fixture map with `ground` as its main terrain, open in a model. */
export function openGround(ground: GroundFixture): {
  readonly model: MapModel;
  readonly terrain: EditorTerrain;
} {
  const { map } = openedFixture();
  const cells = ground.width * ground.height;
  const none = new Uint32Array(0);
  const terrain: DecodedTerrain = {
    header: map.main.terrain.header,
    width: ground.width,
    height: ground.height,
    materials: { names: ground.materials, cells: Uint16Array.from(ground.cells) },
    ground: { names: ground.patterns, a: Uint16Array.from(ground.a), b: Uint16Array.from(ground.b) },
    transitions: {
      names: [],
      layers: [
        { a: new Uint16Array(cells), b: new Uint16Array(cells) },
        { a: new Uint16Array(cells), b: new Uint16Array(cells) },
      ],
    },
    elevation: Uint8Array.from(ground.elevation ?? new Uint8Array(cells)),
    shade: { cells: none, values: new Uint8Array(0) },
    roughness: { nodes: none, values: new Uint8Array(0) },
    roads: { nodes: none },
    objects: {
      names: [],
      nodes: none,
      types: new Uint16Array(0),
      levels: new Uint8Array(0),
      owners: { nodes: none, seats: new Uint8Array(0) },
      chests: [],
    },
    fish: [],
    picks: { transitions: none },
  };
  const model = openMapModel({ ...map, main: { ...map.main, terrain } });
  return { model, terrain: model.main.terrain };
}

/** A map of `width x height` cells, every vertex of `material` and every triangle of `pattern`. */
export function uniformGround(
  width: number,
  height: number,
  material: string,
  pattern: string,
): GroundFixture {
  const cells = new Uint16Array(width * height);
  return { width, height, materials: [material], patterns: [pattern], cells, a: cells, b: cells };
}

/**
 * A map whose vertices hold the materials `cells`, ranks of `rules`, and whose ground is baked from
 * them: each triangle the pattern its lowest corner's material has at its cell.
 */
export function bakedGround(
  rules: GroundRules,
  width: number,
  height: number,
  cells: readonly number[],
): GroundFixture {
  const patterns: string[] = [];
  const patternOf = (rank: number, column: number, row: number): number => {
    const name = rules.patternAt(rank, column, row);
    const known = patterns.indexOf(name);
    return known === -1 ? patterns.push(name) - 1 : known;
  };
  const identity = rules.materials.map((_, rank) => rank);
  const bake = (triangle: typeof triangleRankA) =>
    cells.map((_, cell) => {
      const column = cell % width;
      const row = Math.floor(cell / width);
      return patternOf(triangle(cells, identity, width, height, column, row), column, row);
    });
  const a = bake(triangleRankA);
  const b = bake(triangleRankB);
  return { width, height, materials: rules.materials.map(({ name }) => name), patterns, cells, a, b };
}

/** A transition layer's value as `record pair`, or null where it draws nothing. */
export function drawnLayer({ names }: EditorTerrain, value: number): string | null {
  const ref = transitionRef(value);
  return ref === undefined ? null : `${names.transitions[ref.record]} ${ref.pair}`;
}

/** Whole numbers below a bound, the same sequence for the same seed. */
export function randomBelow(seed: number): (bound: number) => number {
  let state = seed;
  return (bound) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor(state / 65_536) % bound;
  };
}
