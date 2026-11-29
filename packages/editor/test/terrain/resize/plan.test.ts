import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { BriefingDocument, validateMap } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import type { History } from '../../../src/history/index.js';
import { newMapDocuments } from '../../../src/io/save-documents.js';
import { type MapModel, NO_OBJECT, type ResizeRequest, type TerrainLane } from '../../../src/model/index.js';
import { groundRules } from '../../../src/terrain/ground-rules.js';
import { commitResize, losesAnything, planResize } from '../../../src/terrain/index.js';
import { CONTENT_NAMES } from '../../fixtures/map.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../support/ground.js';
import { RULED_ROAD, RULED_TREE, ruledMap, RULED_SIZE as SIZE } from '../../support/ruled-map.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
const STAMP = { release: '0.9.0', at: '2026-11-01T10:00:00Z' };
/** The briefing callback that centres the view on a node. */
const ONTO_NODE = 1000;

/** Every document of the map in canonical form. */
const textsOf = (model: MapModel): string[] =>
  newMapDocuments(model, STAMP).writes.map((write) => write.text);

function resize(model: MapModel, history: History, request: ResizeRequest) {
  const plan = planResize(model, null, request);
  commitResize(model, history, RULES, plan);
  return plan;
}

describe('commit resize', () => {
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
      converted: { pol: [{ kind: 'callback', args: [ONTO_NODE, 20, 30] }] },
    };
    const briefing = BriefingDocument.parse({ ...model.main.briefing, pages: [page] });
    model.setDocument(null, 'briefing', briefing, ['texts']);
    const plan = resize(model, history, { width: SIZE.width + 3, height: SIZE.height + 4, anchor: 'se' });
    expect(model.main.briefing.pages).toEqual([
      { ...page, converted: { pol: [{ kind: 'callback', args: [ONTO_NODE, 26, 38] }] } },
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

  it('leaves documents the format reads', () => {
    const { model, history } = ruledMap(RULES);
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
