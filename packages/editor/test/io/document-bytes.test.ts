import type { SubMapId } from '@open-northland/data';
import { MAX_MAP_DOCUMENT_BYTES, MetaDocument, writeMapDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { growsPastCap, mapBytes } from '../../src/io/index.js';
import { newMapDocuments } from '../../src/io/save-documents.js';
import type { MapModel } from '../../src/model/index.js';
import { addSubMap, deleteSubMap, renameSubMap } from '../../src/sub-maps/index.js';
import { SUB_MAP } from '../fixtures/map.js';
import { STORED_STAMP } from '../support/save-stamps.js';
import { GROUND, mapWithRules, RULES } from '../support/sub-map-rules.js';

const STROKE = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
/** A node of the fixture's main map, and an object kind its terrain names. */
const NODE = 5;
const OBJECT = 0;

/** What a save of `model` writes, in UTF-8 bytes: its meta document as the model holds it, then each
 *  scope's four documents, by scope. */
function written(model: MapModel) {
  const encoder = new TextEncoder();
  const scopes = new Map<SubMapId | null, number>();
  for (const { subMap, document, text } of newMapDocuments(model, STORED_STAMP).writes) {
    if (document === 'meta' || document === 'editor') continue;
    scopes.set(subMap, (scopes.get(subMap) ?? 0) + encoder.encode(text).length);
  }
  const meta = encoder.encode(writeMapDocument(MetaDocument, model.meta)).length;
  return { meta, scopes, total: meta + [...scopes.values()].reduce((sum, bytes) => sum + bytes, 0) };
}

function expectMeasured(model: MapModel): void {
  const measured = mapBytes(model);
  const expected = written(model);
  expect(measured.total).toBe(expected.total);
  expect(measured.meta).toBe(expected.meta);
  for (const [subMap, bytes] of expected.scopes) expect(measured.scope(subMap), String(subMap)).toBe(bytes);
}

describe('the size of a map as a save writes it', () => {
  it("counts every document but the editor's, measured anew after each kind of edit", () => {
    const { model, history } = mapWithRules(new Map());
    expectMeasured(model);
    renameSubMap(model, history, SUB_MAP, 'Żółta wieża 🐢');
    expectMeasured(model);
    const edit = model.editTerrain(null);
    edit.set('objectType', NODE, OBJECT);
    edit.finish(STROKE);
    expectMeasured(model);
    addSubMap(model, history, { size: { width: 60, height: 60 }, ground: GROUND, title: 'Wieża' }, RULES);
    expectMeasured(model);
    deleteSubMap(model, history, SUB_MAP);
    expectMeasured(model);
    history.undo();
    expectMeasured(model);
  });

  it('holds a change to the cap only where it grows the map past it', () => {
    const cap = MAX_MAP_DOCUMENT_BYTES;
    expect(growsPastCap(cap - 1, cap)).toBe(false);
    expect(growsPastCap(0, cap + 1)).toBe(true);
    expect(growsPastCap(cap + 1, cap + 2)).toBe(true);
    expect(growsPastCap(cap + 2, cap + 1)).toBe(false);
    expect(growsPastCap(cap + 1, cap + 1)).toBe(false);
  });
});
