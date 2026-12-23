import { MetaDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { saveDocuments } from '../../src/io/save-documents.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import { openedFixture, SUB_MAP } from '../fixtures/map.js';
import { SAVE_STAMP } from '../support/save-stamps.js';

const STROKE = { name: { key: 'heightStroke', params: {} }, stage: 'terrain' } as const;

function raise(model: MapModel, cell: number, height: number) {
  const edit = model.editTerrain(SUB_MAP);
  edit.set('elevation', cell, height);
  return edit.finish(STROKE);
}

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
});
