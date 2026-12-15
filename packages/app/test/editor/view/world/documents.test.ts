import { createHistory } from '@open-northland/editor/history';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { builtFromCurrent, worldDocumentsOf } from '../../../../src/editor/view/world/documents.js';

const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
const CELL = 3;
const NODE = 5;

function edited(model: MapModel, change: (edit: ReturnType<MapModel['editTerrain']>) => void): void {
  const edit = model.editTerrain(null);
  change(edit);
  edit.finish(STEP);
}

describe('whether a world was built from the documents as they stand', () => {
  it('holds through edits of what a world never reads, of another scope too', () => {
    const model = openMapModel(openedFixture().map);
    const documents = worldDocumentsOf(model, null);
    edited(model, (edit) => edit.set('shade', CELL, 1));
    edited(model, (edit) => edit.set('elevation', CELL, 9));
    edited(model, (edit) => edit.set('roadKind', NODE, edit.nameIndex('roadKinds', 'overlay road earth')));
    const sub = model.editTerrain(SUB_MAP);
    sub.set('roads', NODE, 1);
    sub.finish(STEP);
    expect(builtFromCurrent(model, null, documents)).toBe(true);
  });

  it('ends with an edit of the ground, a road, the objects or the shoals of the scope', () => {
    const edits: ((edit: ReturnType<MapModel['editTerrain']>) => void)[] = [
      (edit) => edit.set('groundA', CELL, 1),
      (edit) => edit.set('roads', NODE, 1),
      (edit) => edit.set('objectType', NODE, edit.nameIndex('objects', 'tree')),
      (edit) => edit.addFish({ hx: 1, hy: 1, count: 3 }),
    ];
    for (const change of edits) {
      const model = openMapModel(openedFixture().map);
      const documents = worldDocumentsOf(model, null);
      edited(model, change);
      expect(builtFromCurrent(model, null, documents)).toBe(false);
    }
  });

  it('ends with a shoal edit that another lane changed beside, and holds when an undo puts it back', () => {
    const model = openMapModel(openedFixture().map);
    const history = createHistory();
    const documents = worldDocumentsOf(model, null);
    const sown = model.editTerrain(null);
    sown.addFish({ hx: 1, hy: 1, count: 3 });
    const step = sown.finish(STEP);
    edited(model, (edit) => edit.set('shade', CELL, 1));
    expect(builtFromCurrent(model, null, documents)).toBe(false);
    if (step === null) throw new Error('the shoal was not added');
    history.record(step);
    history.undo();
    expect(builtFromCurrent(model, null, documents)).toBe(true);
  });
});
