import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../../src/history/index.js';
import { type MapModel, NO_OBJECT, placeOfCells } from '../../../src/model/index.js';
import { groundRules } from '../../../src/terrain/ground-rules.js';
import {
  commitRegionEdit,
  copyRegion,
  planRegionEdit,
  regionBackground,
} from '../../../src/terrain/index.js';
import { transitionBake } from '../../../src/terrain/transition-bake.js';
import { bakedGround, GROUND_TRANSITIONS, GROUND_VIEW, openGround } from '../../support/ground.js';
import { misbaked, misruled } from '../../support/ruled-checks.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
const SIDE = 24;
/** Ranks of the fixture's materials. */
const [MEADOW, WATER, MUD] = [0, 2, 4];
/** The island's cells, and the cells copied with a margin of sea round them. */
const ISLAND = { minCol: 9, maxCol: 13, minRow: 9, maxRow: 13 };
const COPIED = { minCol: 6, maxCol: 16, minRow: 6, maxRow: 16 };
const [SEA_LEVEL, ISLAND_HEIGHT, MUD_LEVEL] = [10, 40, 30];
const inBox = (box: typeof ISLAND, column: number, row: number): boolean =>
  column >= box.minCol && column <= box.maxCol && row >= box.minRow && row <= box.maxRow;

/** A square map whose cell `(column, row)` holds the ground and height `at` gives, its overlays the
 *  rule's. */
function mapOf(at: (column: number, row: number) => readonly [rank: number, height: number]): MapModel {
  const cells = Array.from({ length: SIDE * SIDE }, (_, cell) => at(cell % SIDE, Math.floor(cell / SIDE)));
  const { model } = openGround({
    ...bakedGround(
      RULES,
      SIDE,
      SIDE,
      cells.map(([rank]) => rank),
    ),
    elevation: cells.map(([, height]) => height),
  });
  const edit = model.editTerrain(null);
  transitionBake(model.main.terrain, edit, RULES.transitions).reset({
    minCol: 0,
    maxCol: SIDE - 1,
    minRow: 0,
    maxRow: SIDE - 1,
  });
  edit.finish(STEP);
  return model;
}

/** A meadow island standing out of a flat sea. */
const sea = (): MapModel =>
  mapOf((column, row) => (inBox(ISLAND, column, row) ? [MEADOW, ISLAND_HEIGHT] : [WATER, SEA_LEVEL]));
const nodeOf = (column: number, row: number): number =>
  HALF_CELLS_PER_CELL * row * HALF_CELLS_PER_CELL * SIDE + HALF_CELLS_PER_CELL * column + (row & 1);

describe('the background of a region', () => {
  it('is the ground of its border as far as it reaches in from the border', () => {
    const region = copyRegion(sea().main, COPIED, RULES);
    const background = regionBackground(region);
    const island = Array.from(region.vertices.materials, (material) =>
      Number(region.names.materials[material] !== 'water shallow'),
    );
    expect(Array.from(background?.vertices ?? [], (vertex) => 1 - vertex)).toEqual(island);
    expect(background?.level).toBe(SEA_LEVEL);
  });

  it('bakes the shore anew where the copy held patterns laid by hand and the map another ground', () => {
    const source = sea();
    const { lanes, names } = source.main.terrain;
    // Every water triangle takes one pattern, as a map drawn by hand holds them: none is the rule's tile.
    const byHand = source.editTerrain(null);
    const water = byHand.nameIndex('patterns', 'block water shallow 00 00 00');
    for (const lane of ['groundA', 'groundB'] as const) {
      for (const [cell, pattern] of lanes[lane].entries())
        if ((names.patterns[pattern] ?? '').includes('water')) byHand.set(lane, cell, water);
    }
    byHand.finish(STEP);
    const region = copyRegion(source.main, COPIED, RULES);
    const background = regionBackground(region);
    if (background === null) throw new Error('the island has a background');
    const target = mapOf(() => [MUD, MUD_LEVEL]);
    // A cell of the map's own, picked by hand under the island's shore.
    const picked = target.editTerrain(null);
    picked.set('picks', (ISLAND.minRow - 1) * SIDE + ISLAND.minCol, 1);
    picked.finish(STEP);
    const edit = planRegionEdit(
      target,
      null,
      { region, from: null, to: placeOfCells(COPIED), objects: true, background },
      RULES,
      () => false,
    );
    if ('refused' in edit) throw new Error(`refused: ${edit.refused}`);
    commitRegionEdit(target, createHistory(), RULES, edit);
    expect(misbaked(target.main.terrain, RULES, () => false)).toEqual([]);
    expect(misruled(target.main.terrain, RULES, () => false)).toEqual([]);
  });

  it('is none where one ground covers the region from edge to edge', () => {
    const region = copyRegion(sea().main, { minCol: 0, maxCol: 4, minRow: 0, maxRow: 4 }, RULES);
    expect(regionBackground(region)).toBeNull();
  });

  it('stays off the map a paste without it lands on, which keeps its ground, heights and objects there', () => {
    const region = copyRegion(sea().main, COPIED, RULES);
    const background = regionBackground(region);
    if (background === null) throw new Error('the island has a background');
    const target = mapOf(() => [MUD, MUD_LEVEL]);
    const { terrain } = target.main;
    const mud = terrain.names.materials.indexOf('mud 2x2');
    const trees = target.editTerrain(null);
    const tree = trees.nameIndex('objects', 'tree 01');
    // One tree under the sea round the island, one under the island itself.
    const [onSea, onIsland] = [nodeOf(COPIED.minCol, COPIED.minRow), nodeOf(11, 11)];
    for (const node of [onSea, onIsland]) trees.set('objectType', node, tree);
    trees.finish(STEP);

    const history = createHistory();
    const edit = planRegionEdit(
      target,
      null,
      { region, from: null, to: placeOfCells(COPIED), objects: true, background },
      RULES,
      () => false,
    );
    if ('refused' in edit) throw new Error(`refused: ${edit.refused}`);
    commitRegionEdit(target, history, RULES, edit);

    const meadow = terrain.names.materials.indexOf('meadow green');
    for (let row = 0; row < SIDE; row++) {
      for (let column = 0; column < SIDE; column++) {
        const cell = row * SIDE + column;
        const island = inBox(ISLAND, column, row);
        expect(terrain.lanes.materials[cell], `ground at ${column}, ${row}`).toBe(island ? meadow : mud);
        // The island stands as far above the mud as it stood above its sea.
        expect(terrain.lanes.elevation[cell], `height at ${column}, ${row}`).toBe(
          island ? ISLAND_HEIGHT - SEA_LEVEL + MUD_LEVEL : MUD_LEVEL,
        );
      }
    }
    expect(terrain.lanes.objectType[onSea]).toBe(tree);
    expect(terrain.lanes.objectType[onIsland]).toBe(NO_OBJECT);
    // Where the island meets the mud, patterns and overlays are what the rules lay there.
    expect(misbaked(terrain, RULES, () => false)).toEqual([]);
    expect(misruled(terrain, RULES, () => false)).toEqual([]);
    history.undo();
    expect(terrain.lanes.materials.every((material) => material === mud)).toBe(true);
    expect(terrain.lanes.objectType[onIsland]).toBe(tree);
  });
});
