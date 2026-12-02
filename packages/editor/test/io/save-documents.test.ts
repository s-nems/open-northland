import { MetaDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { saveDocuments } from '../../src/io/save-documents.js';
import { type DocumentRef, type MapModel, openMapModel } from '../../src/model/index.js';
import { openedFixture, SUB_MAP } from '../fixtures/map.js';
import { SAVE_STAMP } from '../support/save-stamps.js';

const STROKE = { name: { key: 'heightStroke', params: {} }, stage: 'terrain' } as const;
const EVERY_DOCUMENT: readonly DocumentRef[] = [
  { subMap: null, document: 'meta' },
  ...[null, SUB_MAP].flatMap((subMap) =>
    (['terrain', 'script', 'texts', 'briefing'] as const).map((document) => ({ subMap, document })),
  ),
];

function raise(model: MapModel, cell: number, height: number) {
  const edit = model.editTerrain(SUB_MAP);
  edit.set('elevation', cell, height);
  return edit.finish(STROKE);
}

describe('saving documents', () => {
  it('writes nothing and keeps the revision when every document equals the stored one', () => {
    const { map, stored } = openedFixture();
    const model = openMapModel(map);
    const save = saveDocuments(model, EVERY_DOCUMENT, stored, SAVE_STAMP);
    expect(save).toEqual({ writes: [], stored });
  });

  it('writes the changed documents and the meta document at the next revision', () => {
    const { map, stored } = openedFixture();
    const model = openMapModel(map);
    raise(model, 4, 30);
    const first = saveDocuments(model, model.edited(0), stored, SAVE_STAMP);
    const savedAt = model.generation;

    expect(first.writes.map(({ subMap, document }) => `${subMap ?? ''}/${document}`)).toEqual([
      `${SUB_MAP}/terrain`,
      '/meta',
    ]);
    const identity = (text: string | undefined) => MetaDocument.parse(JSON.parse(text ?? '')).identity;
    const before = identity(stored.documents.meta);
    expect(identity(first.stored.documents.meta)).toEqual({
      ...before,
      revision: before.revision + 1,
      saved: SAVE_STAMP,
    });
    expect(first.stored.subMaps.get(SUB_MAP)?.terrain).toBe(first.writes[0]?.text);
    expect(saveDocuments(model, model.edited(savedAt), first.stored, SAVE_STAMP).writes).toEqual([]);
  });

  it('writes nothing for an edit undone before the save', () => {
    const { map, stored } = openedFixture();
    const model = openMapModel(map);
    raise(model, 4, 30)?.revert();
    model.setMeta({ ...model.meta }, ['texts']);
    expect(model.edited(0).length).toBe(2);
    expect(saveDocuments(model, model.edited(0), stored, SAVE_STAMP).writes).toEqual([]);
  });
});
