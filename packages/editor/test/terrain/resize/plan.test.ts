import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import * as mapFormat from '@open-northland/map-format';
import { BriefingDocument, validateMap } from '@open-northland/map-format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHistory, type History } from '../../../src/history/index.js';
import { mapBytes } from '../../../src/io/index.js';
import { newMapDocuments } from '../../../src/io/save-documents.js';
import {
  type MapModel,
  NO_OBJECT,
  openMapModel,
  type ResizeRequest,
  type TerrainLane,
} from '../../../src/model/index.js';
import { blankMap } from '../../../src/terrain/blank-map.js';
import { groundRules } from '../../../src/terrain/ground-rules.js';
import { commitResize, losesAnything, planResize } from '../../../src/terrain/index.js';
import { CONTENT_NAMES } from '../../fixtures/map.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../support/ground.js';
import { RULED_ROAD, RULED_TREE, ruledMap, RULED_SIZE as SIZE } from '../../support/ruled-map.js';
import { STORED_STAMP } from '../../support/save-stamps.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;

const LARGE_ID = '0b5b1c84-2d3e-4f5a-8b9c-0d1e2f3a4b5c';
const PACK = 'c0ffee'.padEnd(64, '0');

/** A cap on the map's documents in place of the game's: the fixture fits under it, a map of 160 x 160
 *  cells does not. */
const CAP = 256 * 1024;

/** Every document of the map in canonical form. */
const textsOf = (model: MapModel): string[] =>
  newMapDocuments(model, STORED_STAMP).writes.map((write) => write.text);

function resize(model: MapModel, history: History, request: ResizeRequest) {
  const plan = planResize(model, null, request);
  commitResize(model, history, RULES, plan);
  return plan;
}

describe('commit resize', () => {
  afterEach(() => vi.restoreAllMocks());

  it('keeps every node’s object and road at its moved node', () => {
    const { model, history } = ruledMap(RULES);
    resize(model, history, { width: 70, height: 70, anchor: 'se' });
    const { lanes, width } = model.main.terrain;
    const nodeWidth = width * HALF_CELLS_PER_CELL;
    const [dx, dy] = [6 * HALF_CELLS_PER_CELL, 8 * HALF_CELLS_PER_CELL];
    expect(lanes.objectType[(RULED_TREE.hy + dy) * nodeWidth + RULED_TREE.hx + dx]).toBe(0);
    expect(lanes.roads[(RULED_ROAD.hy + dy) * nodeWidth + RULED_ROAD.hx + dx]).toBe(1);
    expect(lanes.objectType.filter((type) => type !== NO_OBJECT)).toHaveLength(1);
  });

  it('says what a crop cuts off, and a growth loses nothing', () => {
    const { model, history } = ruledMap(RULES);
    const plan = resize(model, history, { width: 60, height: 60, anchor: 'c' });
    // The fixture's person u1 stands on node (1, 1), two cells into the west side the crop cuts.
    expect(plan.lost.units.map((unit) => unit.id)).toEqual(['u1']);
    expect(losesAnything(plan.lost)).toBe(true);
    expect(losesAnything(planResize(model, null, { width: 70, height: 70, anchor: 'c' }).lost)).toBe(false);
  });

  it('undoes as one step to the very documents and lane arrays before it, so earlier steps undo after it', () => {
    const { model, history } = ruledMap(RULES);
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
    const { model, history } = ruledMap(RULES);
    const page = {
      id: 'pg9',
      label: 'Widok',
      converted: { pol: [{ kind: 'lookAt', hx: 20, hy: 30 }] },
    };
    const briefing = BriefingDocument.parse({ ...model.main.briefing, pages: [page] });
    model.setDocument(null, 'briefing', briefing, ['texts']);
    const plan = resize(model, history, { width: SIZE.width + 3, height: SIZE.height + 4, anchor: 'se' });
    expect(model.main.briefing.pages).toEqual([
      { ...page, converted: { pol: [{ kind: 'lookAt', hx: 26, hy: 38 }] } },
    ]);
    expect([plan.lost.views, plan.strays]).toEqual([0, { places: 0, views: 0, mapViews: 0 }]);
    history.undo();
    expect(model.main.briefing).toBe(briefing);
  });

  it('refuses a resize made from other documents than those in place, changing nothing', () => {
    const { model, history } = ruledMap(RULES);
    const plan = planResize(model, null, { width: 70, height: 70, anchor: 'c' });
    resize(model, history, { width: 66, height: 66, anchor: 'c' });
    const texts = textsOf(model);
    expect(() => commitResize(model, history, RULES, plan)).toThrow('other documents');
    expect(textsOf(model)).toEqual(texts);
  });

  it('refuses a resize that takes the map past the size the game loads, and lets a map past it shrink', () => {
    vi.spyOn(mapFormat, 'MAX_MAP_DOCUMENT_BYTES', 'get').mockReturnValue(CAP);
    const { model, history } = ruledMap(RULES);
    const texts = textsOf(model);
    const plan = planResize(model, null, { width: 200, height: 200, anchor: 'c' });
    expect(commitResize(model, history, RULES, plan)).toBe('tooLarge');
    expect([textsOf(model), history.nextUndo]).toEqual([texts, null]);

    const stamp = { id: LARGE_ID, made: STORED_STAMP, pack: PACK, title: { pol: 'Duża' } };
    const maker = { stamp, language: 'pol', kind: 'scenario' } as const;
    const large = openMapModel(blankMap({ width: 200, height: 200 }, 'mud 2x2', RULES, maker));
    const shrunk = planResize(large, null, { width: 160, height: 160, anchor: 'c' });
    expect(commitResize(large, createHistory(), RULES, shrunk)).toBeNull();
    expect(mapBytes(large).total).toBeGreaterThan(CAP);
  });

  it('leaves documents the format reads', () => {
    const { model, history } = ruledMap(RULES);
    resize(model, history, { width: 90, height: 60, anchor: 'ne' });
    const documents: Record<string, string> = {};
    const subMaps = new Map<string, Record<string, string>>();
    for (const { subMap, document, text } of newMapDocuments(model, STORED_STAMP).writes) {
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
