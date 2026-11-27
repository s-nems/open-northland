import { NO_OVERLAY, overlayValue } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import {
  type EditorTerrain,
  IN_SET,
  type MapModel,
  NO_SHADE_EXCEPTION,
  OUT_OF_SET,
  type TerrainLane,
} from '../../src/model/index.js';
import { brushFootprint } from '../../src/terrain/brush.js';
import { beginBrushStroke } from '../../src/terrain/brush-stroke.js';
import {
  beginShadeStroke,
  cellFixAt,
  pickTransition,
  restoreAutomatic,
  restoreLook,
} from '../../src/terrain/cell-fix.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { drawnLayer, GROUND_TRANSITIONS, GROUND_VIEW, openGround, uniformGround } from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const NAME = { key: 'fix', params: {} };
const WIDTH = 13;
const at = (column: number, row: number) => row * WIDTH + column;
/** B of (4, 6) touches the meadow stamped on the vertex (6, 6) in its east corner. */
const BESIDE = { column: 5, row: 6 } as const;
/** Far from the meadow: mountain all round. */
const AWAY = { column: 10, row: 10 } as const;

const lanesOf = (terrain: EditorTerrain) => Object.keys(terrain.lanes) as TerrainLane[];
const snapshot = (terrain: EditorTerrain) => ({
  lanes: Object.fromEntries(lanesOf(terrain).map((lane) => [lane, Array.from(terrain.lanes[lane])])),
  names: structuredClone(terrain.names),
});

/** Mountain with meadow stamped on the vertex (6, 6), so the rule lays meadow round it. */
function meadowOnMountain(): { model: MapModel; terrain: EditorTerrain } {
  const opened = openGround(uniformGround(WIDTH, WIDTH, 'mountain all', 'mountain 01'));
  const painting = beginBrushStroke(
    opened.model,
    createHistory(),
    null,
    RULES,
    { kind: 'ground', material: 'meadow green' },
    { protectHandPicked: true },
    NAME,
  );
  painting.stamp(brushFootprint({ size: 1, shape: 'circle' }, WIDTH, WIDTH).stamp(6, 6));
  painting.end();
  return opened;
}

describe('cell fix', () => {
  it('offers the six pairs of each of the two records of the kind that lies over the cell', () => {
    const { terrain } = meadowOnMountain();
    const fix = cellFixAt(terrain, RULES, BESIDE);
    expect(fix.variants.map(({ record, pair }) => `${record} ${pair}`)).toEqual([
      ...[0, 1, 2, 3, 4, 5].map((pair) => `meadow 1 ${pair}`),
      ...[0, 1, 2, 3, 4, 5].map((pair) => `meadow 2 ${pair}`),
    ]);
    expect(fix).toMatchObject({ held: null, picked: false, shadeSet: false, automatic: true });
    expect(cellFixAt(terrain, RULES, AWAY).variants).toEqual([]);
  });

  it('offers the kind the rule lays over the cell before the one it holds, and the held one where the rule lays none', () => {
    const { model, terrain } = meadowOnMountain();
    const frame = { column: 1, row: 1 };
    const held = model.editTerrain(null);
    const mountain = overlayValue(held.nameIndex('transitions', 'mountain 1'), 2);
    for (const { column, row } of [BESIDE, frame]) held.set('transitionsA1', row * WIDTH + column, mountain);
    held.finish({ name: NAME, stage: 'terrain' });
    const records = (cell: { column: number; row: number }) => [
      ...new Set(cellFixAt(terrain, RULES, cell).variants.map(({ record }) => record)),
    ];
    expect(records(BESIDE)).toEqual(['meadow 1', 'meadow 2']);
    // The rule lays nothing in the map's frame.
    expect(records(frame)).toEqual(['mountain 1']);
    expect(cellFixAt(terrain, RULES, BESIDE).automatic).toBe(false);
  });

  it('writes a variant into layer 1 of both triangles and joins picks, as one step undone byte for byte', () => {
    const { model, terrain } = meadowOnMountain();
    const history = createHistory();
    const cell = at(BESIDE.column, BESIDE.row);
    const layer2 = overlayValue(0, 0);
    const { lanes } = terrain;
    const prepare = model.editTerrain(null);
    prepare.set('transitionsA2', cell, layer2);
    prepare.finish({ name: NAME, stage: 'terrain' });
    const before = snapshot(terrain);
    const variant = { record: 'meadow 2', pair: 4 };

    pickTransition(model, history, null, RULES, BESIDE, variant, NAME);
    expect(drawnLayer(terrain, lanes.transitionsA1[cell] ?? NO_OVERLAY)).toBe('meadow 2 4');
    expect(drawnLayer(terrain, lanes.transitionsB1[cell] ?? NO_OVERLAY)).toBe('meadow 2 4');
    expect([lanes.transitionsA2[cell], lanes.picks[cell]]).toEqual([layer2, IN_SET]);
    expect(cellFixAt(terrain, RULES, BESIDE)).toMatchObject({
      held: variant,
      picked: true,
      automatic: false,
    });

    expect(history.undo()).toEqual({ name: NAME, stage: 'terrain', subMap: null });
    expect(snapshot(terrain)).toEqual(before);
    expect(history.nextUndo).toBeNull();
  });

  it('puts back the look a cell had, its layers and its place in picks, as one step and none where it has it', () => {
    const { model, terrain } = meadowOnMountain();
    const history = createHistory();
    const cell = at(BESIDE.column, BESIDE.row);
    // An imported look the rule does not give: another pair in each triangle, and layer 2 held.
    const imported = model.editTerrain(null);
    imported.set('transitionsA1', cell, overlayValue(imported.nameIndex('transitions', 'meadow 2'), 3));
    imported.set('transitionsA2', cell, overlayValue(imported.nameIndex('transitions', 'coast 1'), 1));
    imported.finish({ name: NAME, stage: 'terrain' });
    const look = cellFixAt(terrain, RULES, BESIDE);
    expect(look).toMatchObject({ held: null, picked: false });
    expect(look.layers.map((layer) => (layer === null ? null : `${layer.record} ${layer.pair}`))).toEqual([
      'meadow 2 3',
      drawnLayer(terrain, terrain.lanes.transitionsB1[cell] ?? NO_OVERLAY),
      'coast 1 1',
      null,
    ]);
    const before = snapshot(terrain);
    pickTransition(model, history, null, RULES, BESIDE, { record: 'meadow 1', pair: 0 }, NAME);
    restoreAutomatic(model, history, null, RULES, BESIDE, NAME);
    restoreLook(model, history, null, RULES, BESIDE, look, NAME);
    expect(snapshot(terrain).lanes).toEqual(before.lanes);
    const step = history.nextUndo;
    restoreLook(model, history, null, RULES, BESIDE, look, NAME);
    expect(history.nextUndo).toBe(step);
    history.undo();
    expect(cellFixAt(terrain, RULES, BESIDE).automatic).toBe(true);
    // A picked look comes back picked.
    pickTransition(model, history, null, RULES, BESIDE, { record: 'meadow 1', pair: 4 }, NAME);
    const picked = cellFixAt(terrain, RULES, BESIDE);
    restoreAutomatic(model, history, null, RULES, BESIDE, NAME);
    restoreLook(model, history, null, RULES, BESIDE, picked, NAME);
    expect(terrain.lanes.picks[cell]).toBe(IN_SET);
    expect(drawnLayer(terrain, terrain.lanes.transitionsB1[cell] ?? NO_OVERLAY)).toBe('meadow 1 4');
    expect(() =>
      restoreLook(model, history, null, RULES, BESIDE, { layers: [], picked: false }, NAME),
    ).toThrow(RangeError);
  });

  it('leaves no step where the cell holds the variant already, and refuses one it does not offer', () => {
    const { model, terrain } = meadowOnMountain();
    const history = createHistory();
    pickTransition(model, history, null, RULES, BESIDE, { record: 'meadow 1', pair: 0 }, NAME);
    history.undo();
    history.redo();
    const after = snapshot(terrain);
    pickTransition(model, history, null, RULES, BESIDE, { record: 'meadow 1', pair: 0 }, NAME);
    expect(history.undo()).not.toBeNull();
    expect(history.undo()).toBeNull();
    history.redo();
    expect(snapshot(terrain)).toEqual(after);
    expect(() =>
      pickTransition(model, history, null, RULES, BESIDE, { record: 'coast 1', pair: 0 }, NAME),
    ).toThrow(RangeError);
    expect(() =>
      pickTransition(model, history, null, RULES, AWAY, { record: 'meadow 1', pair: 0 }, NAME),
    ).toThrow(RangeError);
    expect(() => cellFixAt(terrain, RULES, { column: WIDTH, row: 0 })).toThrow(RangeError);
    expect(snapshot(terrain)).toEqual(after);
  });

  it('keeps a picked cell under a protected stroke beside it and frees it under an unprotected one', () => {
    const { model, terrain } = meadowOnMountain();
    const history = createHistory();
    const cell = at(BESIDE.column, BESIDE.row);
    pickTransition(model, history, null, RULES, BESIDE, { record: 'meadow 2', pair: 5 }, NAME);
    const picked = terrain.lanes.transitionsB1[cell];
    const footprint = brushFootprint({ size: 1, shape: 'circle' }, WIDTH, WIDTH);
    const paint = (protectHandPicked: boolean) => {
      const painting = beginBrushStroke(
        model,
        history,
        null,
        RULES,
        { kind: 'ground', material: 'meadow green' },
        { protectHandPicked },
        NAME,
      );
      painting.stamp(footprint.stamp(BESIDE.column, BESIDE.row));
      painting.end();
    };
    paint(true);
    expect([terrain.lanes.transitionsB1[cell], terrain.lanes.picks[cell]]).toEqual([picked, IN_SET]);
    paint(false);
    expect(terrain.lanes.picks[cell]).toBe(OUT_OF_SET);
  });

  it('gives a shade as one step per run, and a shade the rule gives leaves no exception', () => {
    const { model, terrain } = meadowOnMountain();
    const history = createHistory();
    const cell = at(BESIDE.column, BESIDE.row);
    const ruled = cellFixAt(terrain, RULES, BESIDE).shade;
    const run = beginShadeStroke(model, history, null, RULES, BESIDE, NAME);
    for (const shade of [ruled + 3, ruled + 9, 200]) run.stamp(shade);
    run.end();
    expect(terrain.lanes.shade[cell]).toBe(200);
    expect(cellFixAt(terrain, RULES, BESIDE)).toMatchObject({ shade: 200, shadeSet: true, automatic: false });
    history.undo();
    expect(terrain.lanes.shade[cell]).toBe(NO_SHADE_EXCEPTION);
    expect(history.nextUndo).toBeNull();

    history.redo();
    const back = beginShadeStroke(model, history, null, RULES, BESIDE, NAME);
    back.stamp(ruled);
    expect(() => back.stamp(256)).toThrow(RangeError);
    // The lane's own mark of no exception is no shade either.
    expect(() => back.stamp(NO_SHADE_EXCEPTION)).toThrow(RangeError);
    back.end();
    expect(terrain.lanes.shade[cell]).toBe(NO_SHADE_EXCEPTION);
    expect(cellFixAt(terrain, RULES, BESIDE)).toMatchObject({ shade: ruled, shadeSet: false });
  });

  it('restores the rule’s overlays, takes the pick and the shade exception off, and undoes as one step', () => {
    const { model, terrain } = meadowOnMountain();
    const history = createHistory();
    const cell = at(BESIDE.column, BESIDE.row);
    const ruled = snapshot(terrain);
    pickTransition(model, history, null, RULES, BESIDE, { record: 'meadow 1', pair: 2 }, NAME);
    const shade = beginShadeStroke(model, history, null, RULES, BESIDE, NAME);
    shade.stamp(40);
    shade.end();
    // An overlay the rule does not give, as an imported map may hold one, in layer 2.
    const imported = model.editTerrain(null);
    imported.set('transitionsB2', cell, overlayValue(imported.nameIndex('transitions', 'coast 1'), 1));
    imported.finish({ name: NAME, stage: 'terrain' });
    const fixed = snapshot(terrain);

    restoreAutomatic(model, history, null, RULES, BESIDE, NAME);
    expect(cellFixAt(terrain, RULES, BESIDE)).toMatchObject({
      picked: false,
      shadeSet: false,
      automatic: true,
    });
    for (const lane of [
      'transitionsA1',
      'transitionsB1',
      'transitionsA2',
      'transitionsB2',
      'picks',
      'shade',
    ] as const)
      expect(terrain.lanes[lane][cell]).toBe(ruled.lanes[lane]?.[cell]);
    history.undo();
    expect(snapshot(terrain)).toEqual(fixed);

    // An imported overlay the rule does not give, on a cell nobody picked, goes too.
    const imported2 = model.editTerrain(null);
    const other = { column: 7, row: 6 };
    const otherCell = at(other.column, other.row);
    imported2.set('transitionsA2', otherCell, overlayValue(imported2.nameIndex('transitions', 'coast 1'), 4));
    imported2.finish({ name: NAME, stage: 'terrain' });
    expect(cellFixAt(terrain, RULES, other)).toMatchObject({ picked: false, automatic: false });
    restoreAutomatic(model, history, null, RULES, other, NAME);
    expect(terrain.lanes.transitionsA2[otherCell]).toBe(ruled.lanes.transitionsA2?.[otherCell]);
    expect(cellFixAt(terrain, RULES, other).automatic).toBe(true);

    // A cell as the rule leaves it gives no step.
    const plain = { column: 7, row: 6 };
    const steps = history.nextUndo;
    restoreAutomatic(model, history, null, RULES, plain, NAME);
    expect(history.nextUndo).toBe(steps);
  });
});
