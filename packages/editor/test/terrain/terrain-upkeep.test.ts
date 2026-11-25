import { GROUND_LAND, HALF_CELLS_PER_CELL, TRIANGLE_A_NODES, TRIANGLE_B_NODES } from '@open-northland/data';
import {
  derivedLanes,
  groundLatticeOf,
  MIN_CONTINENT_NODES,
  overlayValue,
} from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  decodedTerrainOf,
  type EditorTerrain,
  IN_SET,
  type MapModel,
  NO_ROUGHNESS_EXCEPTION,
  NO_SHADE_EXCEPTION,
} from '../../src/model/index.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { groundStroke } from '../../src/terrain/ground-stroke.js';
import { terrainUpkeep } from '../../src/terrain/terrain-upkeep.js';
import {
  bakedGround,
  drawnLayer,
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  openGround,
  randomBelow,
  uniformGround,
} from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const PROTECTED = { protectHandPicked: true };
const STEP = { name: { key: 'groundStroke', params: {} }, stage: 'terrain' } as const;
const NAMES = RULES.materials.map(({ name }) => name);
const WIDTH = 30;
const HEIGHT = 26;
const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;

/** The shade and roughness the rules give `terrain`, its exceptions left out. */
function ruleLanes(terrain: EditorTerrain) {
  const none = { cells: [], nodes: [], values: [] };
  const source = { ...decodedTerrainOf(terrain), shade: none, roughness: none };
  const { kinds } = groundLatticeOf(terrain.width, terrain.height, source.ground, RULES.grounds);
  return derivedLanes(source, RULES.grounds, kinds);
}

/**
 * A map of water with scattered land, void and mountain and random heights, its ground baked from
 * its materials: islands of a few nodes lie beside larger land, so a stroke moves regions across the
 * size of the smallest continent.
 */
function scatteredMap(seed: number): { readonly model: MapModel; readonly terrain: EditorTerrain } {
  const below = randomBelow(seed);
  const water = NAMES.indexOf('water shallow');
  const cells = Array.from({ length: WIDTH * HEIGHT }, () => {
    const roll = below(20);
    return roll < 5 ? NAMES.indexOf('meadow green') : roll < 7 ? below(NAMES.length) : water;
  });
  return openGround({
    ...bakedGround(RULES, WIDTH, HEIGHT, cells),
    elevation: cells.map(() => below(40)),
  });
}

/** Gives every cell and node whose rule answers otherwise the exception `shade` or `roughness`. */
function fillExceptions(model: MapModel, terrain: EditorTerrain, shade: number, roughness: number): void {
  const rules = ruleLanes(terrain);
  const edit = model.editTerrain(null);
  for (const [cell, value] of rules.shade.entries()) if (value !== shade) edit.set('shade', cell, shade);
  for (const [node, value] of rules.roughness.entries())
    if (value !== roughness) edit.set('roughness', node, roughness);
  edit.finish(STEP);
}

/** The cells or nodes whose exception equals the rule's value, which canonical form forbids, and
 *  those that lost an exception the rule still differs from. */
function strays(lane: ArrayLike<number>, rule: ArrayLike<number>, before: ArrayLike<number>, none: number) {
  const redundant: number[] = [];
  const dropped: number[] = [];
  for (let at = 0; at < lane.length; at++) {
    if (lane[at] === rule[at]) redundant.push(at);
    if (lane[at] === none && before[at] !== none && before[at] !== rule[at]) dropped.push(at);
  }
  return { redundant, dropped };
}

describe('terrain upkeep', () => {
  it('drops the exceptions a ground stroke turned into the rule’s value or repainted under, and no other', () => {
    const MEADOW_COST = 2;
    const BORDER_SHADE = 0;
    let cleared = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const below = randomBelow(seed);
      const { model, terrain } = scatteredMap(seed);
      // Meadow turns a node's roughness into 2, void a cell's shade into 0: the exceptions hold both.
      fillExceptions(model, terrain, BORDER_SHADE, MEADOW_COST);
      const before = {
        shade: [...terrain.lanes.shade],
        roughness: [...terrain.lanes.roughness],
        a: [...terrain.lanes.groundA],
        b: [...terrain.lanes.groundB],
      };
      const edit = model.editTerrain(null);
      const upkeep = terrainUpkeep(terrain, edit, RULES, PROTECTED);
      for (const material of ['meadow green', 'misc']) {
        const stroke = groundStroke(terrain, edit, RULES, upkeep, { material, spread: true });
        for (let stamp = 0; stamp < 3; stamp++) {
          const centre = below(WIDTH * HEIGHT);
          stroke.paint([centre, Math.min(WIDTH * HEIGHT - 1, centre + 1)]);
        }
      }
      upkeep.settle();
      edit.finish(STEP);
      const rules = ruleLanes(terrain);
      const shade = strays(terrain.lanes.shade, rules.shade, before.shade, NO_SHADE_EXCEPTION);
      const roughness = strays(
        terrain.lanes.roughness,
        rules.roughness,
        before.roughness,
        NO_ROUGHNESS_EXCEPTION,
      );
      // An exception the rule still differs from leaves only on a node of a repainted triangle.
      const repainted = new Set<number>();
      const touched = (lane: ArrayLike<number>, was: readonly number[], nodes: typeof TRIANGLE_A_NODES) => {
        for (const [cell, pattern] of was.entries()) {
          if (lane[cell] === pattern) continue;
          const row = Math.floor(cell / WIDTH);
          const hx = (cell % WIDTH) * HALF_CELLS_PER_CELL + (row & 1);
          for (const [dx, dy] of nodes) {
            const x = hx + dx;
            const y = row * HALF_CELLS_PER_CELL + dy;
            if (x >= 0 && x < NODE_WIDTH && y < HEIGHT * HALF_CELLS_PER_CELL)
              repainted.add(y * NODE_WIDTH + x);
          }
        }
      };
      touched(terrain.lanes.groundA, before.a, TRIANGLE_A_NODES);
      touched(terrain.lanes.groundB, before.b, TRIANGLE_B_NODES);
      const owed = [...repainted]
        .filter((node) => {
          const held = before.roughness[node];
          return held !== NO_ROUGHNESS_EXCEPTION && held !== rules.roughness[node];
        })
        .sort((one, other) => one - other);
      expect({ shade, roughness }, `seed ${seed}`).toEqual({
        shade: { redundant: [], dropped: [] },
        roughness: { redundant: [], dropped: owed },
      });
      cleared += before.roughness.filter((value, node) => value !== terrain.lanes.roughness[node]).length;
    }
    // The strokes did reach exceptions.
    expect(cleared).toBeGreaterThan(100);
  });

  it('drops a roughness exception on the nodes of a repainted triangle and no further, and undo brings it back', () => {
    // An imported 0 on every node of a mountain map. A stamp of meadow rewrites the six triangles
    // at the vertex (12, 12), whose nodes lie within two of its node (24, 24).
    const { model, terrain } = openGround(uniformGround(WIDTH, HEIGHT, 'mountain all', 'mountain 01'));
    const edit = model.editTerrain(null);
    for (const node of terrain.lanes.roughness.keys()) edit.set('roughness', node, 0);
    edit.finish(STEP);
    const stroke = model.editTerrain(null);
    const upkeep = terrainUpkeep(terrain, stroke, RULES, PROTECTED);
    groundStroke(terrain, stroke, RULES, upkeep, { material: 'meadow green', spread: true }).paint([
      12 * WIDTH + 12,
    ]);
    upkeep.settle();
    const step = stroke.finish(STEP);
    const nodeWidth = WIDTH * 2;
    const freed = [...terrain.lanes.roughness].flatMap((value, node) =>
      value === NO_ROUGHNESS_EXCEPTION ? [[node % nodeWidth, Math.floor(node / nodeWidth)]] : [],
    );
    // The hexagon of 19 nodes around the vertex: 3, 4, 5, 4 and 3 nodes on the rows 22 to 26.
    expect(freed).toHaveLength(19);
    expect(freed.every(([hx = 0, hy = 0]) => Math.abs(hx - 24) <= 2 && Math.abs(hy - 24) <= 2)).toBe(true);
    step?.revert();
    expect([...terrain.lanes.roughness].every((value) => value === 0)).toBe(true);
  });

  it('drops the shade exceptions of every cell that reads a levelled height, two rows up and two columns east', () => {
    const FLAT_SHADE = 127;
    const LEVEL = 9;
    // Meadow, level but for a hill of 3 x 3 cells: the cells that read a height of the hill slope.
    const hill = { minCol: 6, maxCol: 8, minRow: 6, maxRow: 8 };
    const onHill = (cell: number) =>
      cell % WIDTH >= hill.minCol &&
      cell % WIDTH <= hill.maxCol &&
      Math.floor(cell / WIDTH) >= hill.minRow &&
      Math.floor(cell / WIDTH) <= hill.maxRow;
    const meadow = uniformGround(WIDTH, HEIGHT, 'meadow green', 'meadow 01');
    const exceptions = (elevation: readonly number[]) => {
      const opened = openGround({ ...meadow, elevation });
      fillExceptions(opened.model, opened.terrain, FLAT_SHADE, NO_ROUGHNESS_EXCEPTION);
      const cells = () =>
        [...opened.terrain.lanes.shade].flatMap((value, cell) => (value === FLAT_SHADE ? [cell] : []));
      return { ...opened, cells };
    };
    // On level ground only the black cells along the map's edge hold the exception.
    const edge = exceptions(Array.from(meadow.cells, () => LEVEL)).cells();
    const { model, terrain, cells } = exceptions(
      Array.from(meadow.cells, (_, cell) => (onHill(cell) ? LEVEL + 20 : LEVEL)),
    );
    // A cell two rows above the hill, and one two columns east of it, slope.
    const at = (column: number, row: number) => row * WIDTH + column;
    expect(cells()).toEqual(expect.arrayContaining([at(8, 4), at(10, 6)]));
    const edit = model.editTerrain(null);
    const upkeep = terrainUpkeep(terrain, edit, RULES, PROTECTED);
    for (const cell of terrain.lanes.elevation.keys()) if (onHill(cell)) edit.set('elevation', cell, LEVEL);
    upkeep.elevationChanged(hill);
    upkeep.settle();
    edit.finish(STEP);
    expect(cells()).toEqual(edge);
  });

  it('drops the roughness exceptions of a whole island that a stamp beside it made a continent', () => {
    const MEADOW_COST = 2;
    const water = uniformGround(WIDTH, HEIGHT, 'water shallow', 'block water shallow 00 00 00');
    const islandOf = ({ names, lanes }: EditorTerrain) => {
      const ground = { patterns: names.patterns, a: lanes.groundA, b: lanes.groundB };
      const { kinds } = groundLatticeOf(WIDTH, HEIGHT, ground, RULES.grounds);
      return [...kinds].flatMap((kind, node) => (kind === GROUND_LAND ? [node] : []));
    };
    /** Stamps meadow on a vertex after giving `exceptions` the roughness of meadow. */
    const stamp = (
      model: MapModel,
      terrain: EditorTerrain,
      vertex: number,
      exceptions: readonly number[],
    ) => {
      const edit = model.editTerrain(null);
      const upkeep = terrainUpkeep(terrain, edit, RULES, PROTECTED);
      for (const node of exceptions) edit.set('roughness', node, MEADOW_COST);
      groundStroke(terrain, edit, RULES, upkeep, { material: 'meadow green', spread: true }).paint([vertex]);
      upkeep.settle();
      edit.finish(STEP);
    };
    /** The island's exceptions left after a stamp `columns` and `rows` from the vertex (12, 12). */
    const leftAfterStamp = (model: MapModel, terrain: EditorTerrain, columns: number, rows: number) => {
      const island = islandOf(terrain);
      // Under the smallest continent, so the rule gives its nodes 0.
      expect(island.length).toBeLessThan(MIN_CONTINENT_NODES);
      expect(island.map((node) => ruleLanes(terrain).roughness[node])).toEqual(island.map(() => 0));
      stamp(model, terrain, (12 + rows) * WIDTH + 12 + columns, island);
      return island.filter((node) => terrain.lanes.roughness[node] !== NO_ROUGHNESS_EXCEPTION);
    };
    // One stamp is six triangles of land, 19 nodes. A stamp two rows from it joins the two, and the
    // island's far side lies beyond the new triangles.
    for (const rows of [2, -2]) {
      const { model, terrain } = openGround(water);
      stamp(model, terrain, 12 * WIDTH + 12, []);
      expect(leftAfterStamp(model, terrain, 0, rows), `a stamp ${rows} rows from the island`).toEqual([]);
    }
    // The triangles A of the cells 10 to 12 of a row are 16 nodes, 7 wide. A stamp on the vertex
    // past either end joins them to its land.
    for (const columns of [1, -3]) {
      const a = Array.from(water.a, (pattern, cell) =>
        cell >= 12 * WIDTH + 10 && cell <= 12 * WIDTH + 12 ? 1 : pattern,
      );
      const { model, terrain } = openGround({ ...water, patterns: [...water.patterns, 'meadow 01'], a });
      expect(leftAfterStamp(model, terrain, columns, 0), `a stamp ${columns} columns from cell 12`).toEqual(
        [],
      );
    }
  });
  it('keeps hand-corrected cells beside a stroke while they are protected, and frees those under the brush and beside it once they are not', () => {
    const SIDE = 13;
    const HAND_SHADE = 77;
    const at = (column: number, row: number) => row * SIDE + column;
    // The brush covers the vertex (5, 4). (4, 4) lies beside it, (3, 4) two cells from it.
    const brushed = at(5, 4);
    const beside = at(4, 4);
    const apart = at(3, 4);
    const layers = ['transitionsA1', 'transitionsB1', 'transitionsA2', 'transitionsB2'] as const;
    /** A mountain map after a stamp of `material`, the two cells picked by hand before it or not. */
    const stamped = (picked: boolean, protectHandPicked: boolean, material = 'meadow green') => {
      const { model, terrain } = openGround(uniformGround(SIDE, SIDE, 'mountain all', 'mountain 01'));
      const hand = model.editTerrain(null);
      const pick = overlayValue(hand.nameIndex('transitions', 'coast 1'), 2);
      if (picked) {
        for (const cell of [beside, apart]) {
          hand.set('picks', cell, IN_SET);
          hand.set('transitionsA1', cell, pick);
          hand.set('shade', cell, HAND_SHADE);
        }
        hand.set('shade', brushed, HAND_SHADE);
      }
      hand.finish(STEP);
      const edit = model.editTerrain(null);
      const upkeep = terrainUpkeep(terrain, edit, RULES, { protectHandPicked });
      groundStroke(terrain, edit, RULES, upkeep, { material, spread: true }).paint([brushed]);
      upkeep.settle();
      edit.finish(STEP);
      const { lanes } = terrain;
      const cell = (index: number) => ({
        picked: lanes.picks[index] === IN_SET,
        shade: lanes.shade[index],
        layers: layers.map((lane) => drawnLayer(terrain, lanes[lane][index] ?? 0)),
      });
      return { brushed: cell(brushed), beside: cell(beside), apart: cell(apart) };
    };
    const hand = { picked: true, shade: HAND_SHADE, layers: ['coast 1 2', null, null, null] };
    const ruled = stamped(false, true);
    // The stamp does lay overlays on the cell beside it.
    expect(ruled.beside.layers).not.toEqual([null, null, null, null]);

    const kept = stamped(true, true);
    expect([kept.beside, kept.apart]).toEqual([hand, hand]);
    expect(kept.brushed.shade).toBe(HAND_SHADE);

    const freed = stamped(true, false);
    expect(freed.beside).toEqual({ ...ruled.beside, shade: NO_SHADE_EXCEPTION });
    expect(freed.brushed).toEqual({ ...ruled.brushed, shade: NO_SHADE_EXCEPTION });
    expect(freed.apart).toEqual(hand);

    // A brush that changes no ground frees them as well, and the rule lays nothing on bare mountain.
    const brushedOver = stamped(true, false, 'mountain all');
    const bare = { picked: false, shade: NO_SHADE_EXCEPTION, layers: [null, null, null, null] };
    expect([brushedOver.brushed, brushedOver.beside, brushedOver.apart]).toEqual([bare, bare, hand]);
  });
});
