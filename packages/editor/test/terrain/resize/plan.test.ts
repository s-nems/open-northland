import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { BriefingDocument, transitionRef, validateMap } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory, type History } from '../../../src/history/index.js';
import { newMapDocuments } from '../../../src/io/save-documents.js';
import {
  type EditorTerrain,
  type MapModel,
  NO_OBJECT,
  NO_ROUGHNESS_EXCEPTION,
  NO_SHADE_EXCEPTION,
  type ResizeRequest,
  type TerrainLane,
} from '../../../src/model/index.js';
import { groundRules } from '../../../src/terrain/ground-rules.js';
import { commitResize, losesAnything, planResize } from '../../../src/terrain/index.js';
import { transitionBake } from '../../../src/terrain/transition-bake.js';
import {
  BARE_LAYER,
  LAYERS_PER_CELL,
  pairOfCorners,
  ruledCorners,
  ruledKind,
  ruledLayers,
  triangleKinds,
} from '../../../src/terrain/transition-rule.js';
import { triangleRankA, triangleRankB } from '../../../src/terrain/triangles.js';
import { CONTENT_NAMES } from '../../fixtures/map.js';
import { bakedGround, GROUND_TRANSITIONS, GROUND_VIEW, openGround } from '../../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
const STAMP = { release: '0.9.0', at: '2026-11-01T10:00:00Z' };
const SIZE = { width: 64, height: 62 } as const;
/** The briefing callback that centres the view on a node. */
const ONTO_NODE = 1000;
/** The ranks of the fixture's materials. */
const [MEADOW, , WATER, , MUD] = [0, 1, 2, 3, 4];

/** A map of `SIZE` in three grounds, baked by the rules, its overlays the rule's, with a tree, the road
 *  and a shade and a roughness exception on it. */
function ruledMap(): { readonly model: MapModel; readonly history: History } {
  const cells = Array.from({ length: SIZE.width * SIZE.height }, (_, cell) => {
    const column = cell % SIZE.width;
    const row = Math.floor(cell / SIZE.width);
    if (column > 56) return WATER;
    return (column + row) % 13 < 4 ? MUD : MEADOW;
  });
  const { model } = openGround(bakedGround(RULES, SIZE.width, SIZE.height, cells));
  const edit = model.editTerrain(null);
  transitionBake(model.main.terrain, edit, RULES.transitions).reset({
    minCol: 0,
    maxCol: SIZE.width - 1,
    minRow: 0,
    maxRow: SIZE.height - 1,
  });
  const nodeWidth = SIZE.width * HALF_CELLS_PER_CELL;
  edit.nameIndex('objects', 'tree 01');
  edit.set('objectType', 20 * nodeWidth + 30, 0);
  edit.set('roads', 10 * nodeWidth + 10, 1);
  edit.finish(STEP);
  return { model, history: createHistory() };
}

/** Every document of the map in canonical form. */
const textsOf = (model: MapModel): string[] =>
  newMapDocuments(model, STAMP).writes.map((write) => write.text);

function resize(model: MapModel, history: History, request: ResizeRequest) {
  const plan = planResize(model, null, request);
  commitResize(model, history, RULES, plan);
  return plan;
}

/** The rank of the material of each pattern the rules give, by its name. */
const RANK_OF_PATTERN = new Map(
  RULES.materials.flatMap((_, rank) =>
    Array.from({ length: SIZE.width * SIZE.height }, (_, cell) => [
      RULES.patternAt(rank, cell % SIZE.width, Math.floor(cell / SIZE.width)),
      rank,
    ]),
  ) as [string, number][],
);

/** Each triangle whose stored pattern is not of the material the rules give it, the lowest-priority one
 *  of its corners: `column row triangle`. A cell the old map did not have must hold the pattern the
 *  rules give its very place. */
function misbaked(terrain: EditorTerrain, isNew: (column: number, row: number) => boolean): string[] {
  const { width, height, lanes, names } = terrain;
  const ranks = names.materials.map((name) => RULES.rankOf(name));
  const wrong: string[] = [];
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const cell = row * width + column;
      const ruled = {
        a: triangleRankA(lanes.materials, ranks, width, height, column, row),
        b: triangleRankB(lanes.materials, ranks, width, height, column, row),
      };
      for (const triangle of ['a', 'b'] as const) {
        const stored = names.patterns[(triangle === 'a' ? lanes.groundA : lanes.groundB)[cell] ?? 0] ?? '';
        const right = isNew(column, row)
          ? stored === RULES.patternAt(ruled[triangle], column, row)
          : RANK_OF_PATTERN.get(stored) === ruled[triangle];
        if (!right) wrong.push(`${column} ${row} ${triangle}`);
      }
    }
  }
  return wrong;
}

/**
 * Each layer whose stored overlay is not the rule's answer for the whole terrain: `column row slot`. A
 * layer may hold either of the kind's records the rule writes, picked by place, where the map before
 * held it; a cell the old map did not have must hold the very record the rule picks there.
 */
function misruled(terrain: EditorTerrain, isNew: (column: number, row: number) => boolean): string[] {
  const { width, height, lanes, names } = terrain;
  const kinds = names.patterns.map((name) => RULES.transitions.kindOf(name));
  const whole = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
  const read = triangleKinds(
    width,
    whole,
    (cell) => kinds[lanes.groundA[cell] ?? 0] ?? 0,
    (cell) => kinds[lanes.groundB[cell] ?? 0] ?? 0,
  );
  const ruled = ruledLayers(width, height, read, whole, RULES.transitions.drawn);
  const slots = [
    ['transitionsA1', 'a', 0],
    ['transitionsB1', 'b', 0],
    ['transitionsA2', 'a', 1],
    ['transitionsB2', 'b', 1],
  ] as const;
  const wrong: string[] = [];
  for (let cell = 0; cell < width * height; cell++) {
    const [column, row] = [cell % width, Math.floor(cell / width)];
    for (const [slot, [lane, triangle, layer]] of slots.entries()) {
      const answer = ruled[cell * LAYERS_PER_CELL + slot] ?? BARE_LAYER;
      const ref = transitionRef(lanes[lane][cell] ?? 0);
      const record = ref === undefined ? null : (names.transitions[ref.record] ?? '');
      const right =
        answer === BARE_LAYER
          ? ref === undefined
          : ref !== undefined &&
            record !== null &&
            ref.pair === pairOfCorners(triangle, ruledCorners(answer)) &&
            (isNew(column, row)
              ? record === RULES.transitions.recordAt(ruledKind(answer), column, row, triangle, layer)
              : RULES.transitions.kindOfRecord(record) === ruledKind(answer));
      if (!right) wrong.push(`${column} ${row} ${slot}`);
    }
  }
  return wrong;
}

describe('commit resize', () => {
  it('bakes the ground a growth brings and the edges it moves as the rules bake a whole map', () => {
    for (const anchor of ['se', 'c', 'nw'] as const) {
      const { model, history } = ruledMap();
      const { frame } = resize(model, history, { width: SIZE.width + 9, height: SIZE.height + 6, anchor });
      const { terrain } = model.main;
      expect([terrain.width, terrain.height]).toEqual([73, 68]);
      const isNew = (column: number, row: number) =>
        column < frame.west ||
        row < frame.north ||
        column >= frame.west + SIZE.width ||
        row >= frame.north + SIZE.height;
      expect(misbaked(terrain, isNew), anchor).toEqual([]);
      expect(misruled(terrain, isNew), anchor).toEqual([]);
    }
  });

  it('keeps every node’s object and road at its moved node', () => {
    const { model, history } = ruledMap();
    resize(model, history, { width: 70, height: 70, anchor: 'se' });
    const { lanes, width } = model.main.terrain;
    const nodeWidth = width * HALF_CELLS_PER_CELL;
    const [dx, dy] = [6 * HALF_CELLS_PER_CELL, 8 * HALF_CELLS_PER_CELL];
    expect(lanes.objectType[(20 + dy) * nodeWidth + 30 + dx]).toBe(0);
    expect(lanes.roads[(10 + dy) * nodeWidth + 10 + dx]).toBe(1);
    expect(lanes.objectType.filter((type) => type !== NO_OBJECT)).toHaveLength(1);
  });

  it('bakes the edges of a crop as the rules bake a whole map, and says what goes', () => {
    for (const anchor of ['se', 'nw', 'e'] as const) {
      const cut = ruledMap();
      resize(cut.model, cut.history, { width: 60, height: 60, anchor });
      expect(
        misbaked(cut.model.main.terrain, () => false),
        anchor,
      ).toEqual([]);
      expect(
        misruled(cut.model.main.terrain, () => false),
        anchor,
      ).toEqual([]);
    }
    const { model, history } = ruledMap();
    const plan = resize(model, history, { width: 60, height: 60, anchor: 'c' });
    // The fixture's person u1 stands on node (1, 1), two cells into the west side the crop cuts.
    expect(plan.lost.units.map((unit) => unit.id)).toEqual(['u1']);
    expect(losesAnything(plan.lost)).toBe(true);
    expect(losesAnything(planResize(model, null, { width: 70, height: 70, anchor: 'c' }).lost)).toBe(false);
  });

  it('drops a roughness exception whose node lost a triangle and a shade exception the edge now gives', () => {
    const { model, history } = ruledMap();
    const nodeWidth = SIZE.width * HALF_CELLS_PER_CELL;
    const edit = model.editTerrain(null);
    // Cells of column 60 go; their triangles touch the nodes of column 119 on odd rows below them.
    edit.set('roughness', 5 * nodeWidth + 119, 9);
    edit.set('roughness', 30 * nodeWidth + 60, 9);
    // Cell (59, 31) lies on the new edge, where a triangle at its vertex lies off the map and the
    // shading rule gives 0.
    edit.set('shade', 31 * SIZE.width + 59, 0);
    edit.set('shade', 30 * SIZE.width + 30, 0);
    edit.finish(STEP);
    resize(model, history, { width: 60, height: 62, anchor: 'w' });
    const { lanes } = model.main.terrain;
    const newWidth = 60 * HALF_CELLS_PER_CELL;
    expect(lanes.roughness[5 * newWidth + 119]).toBe(NO_ROUGHNESS_EXCEPTION);
    expect(lanes.roughness[30 * newWidth + 60]).toBe(9);
    expect(lanes.shade[31 * 60 + 59]).toBe(NO_SHADE_EXCEPTION);
    expect(lanes.shade[30 * 60 + 30]).toBe(0);
  });

  it('undoes as one step to the very documents and lane arrays before it, so earlier steps undo after it', () => {
    const { model, history } = ruledMap();
    const original = textsOf(model);
    const edit = model.editTerrain(null);
    edit.set('elevation', 40, 90);
    edit.set('objectType', 1000, NO_OBJECT);
    edit.set('objectType', 1002, 0);
    const stroke = edit.finish(STEP);
    if (stroke === null) throw new Error('the stroke changes the map');
    history.record(stroke);
    const stroked = textsOf(model);
    const arrays = new Map(
      (Object.keys(model.main.terrain.lanes) as TerrainLane[]).map((lane) => [
        lane,
        model.main.terrain.lanes[lane],
      ]),
    );
    resize(model, history, { width: 61, height: 60, anchor: 'se' });
    const resized = textsOf(model);
    expect(resized).not.toEqual(stroked);
    expect(history.nextUndo?.name).toEqual({
      key: 'terrain.steps.resize',
      params: { width: 61, height: 60 },
    });

    history.undo();
    expect(textsOf(model)).toEqual(stroked);
    for (const [lane, array] of arrays) expect(model.main.terrain.lanes[lane], lane).toBe(array);
    history.redo();
    expect(textsOf(model)).toEqual(resized);
    history.undo();
    history.undo();
    expect(textsOf(model)).toEqual(original);
    history.redo();
    expect(textsOf(model)).toEqual(stroked);
    history.redo();
    expect(textsOf(model)).toEqual(resized);
  });

  it('moves the briefing’s views onto a node in the same step, and its undo puts back the very briefing', () => {
    const { model, history } = ruledMap();
    const page = {
      id: 'pg9',
      label: 'Widok',
      converted: { pol: [{ kind: 'callback', args: [ONTO_NODE, 20, 30] }] },
    };
    const briefing = BriefingDocument.parse({ ...model.main.briefing, pages: [page] });
    model.setDocument(null, 'briefing', briefing, ['texts']);
    const plan = resize(model, history, { width: SIZE.width + 3, height: SIZE.height + 4, anchor: 'se' });
    expect(model.main.briefing.pages).toEqual([
      { ...page, converted: { pol: [{ kind: 'callback', args: [ONTO_NODE, 26, 38] }] } },
    ]);
    expect([plan.lost.views, plan.strays]).toEqual([0, { places: 0, views: 0 }]);
    history.undo();
    expect(model.main.briefing).toBe(briefing);
  });

  it('refuses a resize made from other documents than those in place, changing nothing', () => {
    const { model, history } = ruledMap();
    const plan = planResize(model, null, { width: 70, height: 70, anchor: 'c' });
    resize(model, history, { width: 66, height: 66, anchor: 'c' });
    const texts = textsOf(model);
    expect(() => commitResize(model, history, RULES, plan)).toThrow('other documents');
    expect(textsOf(model)).toEqual(texts);
  });

  it('leaves documents the format reads', () => {
    const { model, history } = ruledMap();
    resize(model, history, { width: 90, height: 60, anchor: 'ne' });
    const documents: Record<string, string> = {};
    const subMaps = new Map<string, Record<string, string>>();
    for (const { subMap, document, text } of newMapDocuments(model, STAMP).writes) {
      if (subMap === null) documents[document] = text;
      else subMaps.set(subMap, { ...subMaps.get(subMap), [document]: text });
    }
    const read = validateMap(
      { copy: 'whole', assets: null, documents, subMaps },
      { ...CONTENT_NAMES, patterns: [...CONTENT_NAMES.patterns, ...model.main.terrain.names.patterns] },
    );
    expect(read.ok ? [] : read.refusals).toEqual([]);
    expect(read.map?.main.terrain.width).toBe(90);
  });
});
