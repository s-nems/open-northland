import { MetaDocument } from '@open-northland/map-format';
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

describe('naming a version', () => {
  const identity = (text: string | undefined) => MetaDocument.parse(JSON.parse(text ?? '')).identity;

  it('writes the meta document at the next revision with the label and description given at it', () => {
    const { map, stored } = openedFixture();
    const named = { label: '4.0', description: 'Nowe drogi.\nMniej wilków.' };
    const save = saveDocuments(openMapModel(map), [], stored, SAVE_STAMP, named);
    const before = identity(stored.documents.meta);
    expect(save.writes.map(({ document }) => document)).toEqual(['meta']);
    expect(identity(save.stored.documents.meta)).toEqual({
      ...before,
      revision: before.revision + 1,
      saved: SAVE_STAMP,
      version: { ...named, revision: before.revision + 1 },
    });
  });

  it('writes nothing for the label the map holds unchanged, and keeps it through later saves', () => {
    const { map, stored } = openedFixture();
    const model = openMapModel(map);
    const named = saveDocuments(model, [], stored, SAVE_STAMP, { label: '4.0' });
    expect(saveDocuments(model, [], named.stored, SAVE_STAMP, { label: '4.0' }).writes).toEqual([]);
    raise(model, 4, 30);
    const later = saveDocuments(model, model.edited(0), named.stored, SAVE_STAMP);
    const after = identity(later.stored.documents.meta);
    expect(after.version).toEqual(identity(named.stored.documents.meta).version);
    expect(after.revision).toBe((after.version?.revision ?? 0) + 1);
  });

  it('names the label again with another description as a save of its own', () => {
    const { map, stored } = openedFixture();
    const model = openMapModel(map);
    const named = saveDocuments(model, [], stored, SAVE_STAMP, { label: '4.0' });
    const described = { label: '4.0', description: 'Poprawiony opis.' };
    const again = saveDocuments(model, [], named.stored, SAVE_STAMP, described);
    const after = identity(again.stored.documents.meta);
    expect(again.writes.map(({ document }) => document)).toEqual(['meta']);
    expect(after.version).toEqual({ ...described, revision: after.revision });
  });
});
