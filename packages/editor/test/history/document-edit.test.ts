import type { StringsDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { commitDocumentEdit, createHistory, type DocumentEdit } from '../../src/history/index.js';
import { saveDocuments } from '../../src/io/index.js';
import { type MapModel, type ModelChange, openMapModel } from '../../src/model/index.js';
import { openedFixture, SUB_MAP } from '../fixtures/map.js';

const SAVED = { release: '0.9.1', at: '2026-11-02T10:00:00Z' };
const STEP = { key: 'texts.steps.translation', params: {} };
const PARTS = ['texts'] as const;

/** `strings` with text `t1` written in English too. */
const translated = (strings: StringsDocument): StringsDocument => ({
  ...strings,
  texts: { ...strings.texts, t1: { ...strings.texts.t1, eng: 'Welcome' } },
});

/** One step over the meta document and the texts of the main map and the sub-map. */
function wholeMapEdit(model: MapModel): DocumentEdit {
  const sub = model.subMaps.get(SUB_MAP);
  if (sub === undefined) throw new Error('the fixture has a sub-map');
  return {
    stage: 'texts',
    subMap: null,
    step: STEP,
    swaps: [
      {
        document: 'meta',
        base: model.meta,
        next: { ...model.meta, title: { pol: 'Dolina', eng: 'Valley' } },
        parts: PARTS,
      },
      {
        document: 'strings',
        subMap: null,
        base: model.main.strings,
        next: translated(model.main.strings),
        parts: PARTS,
      },
      {
        document: 'strings',
        subMap: SUB_MAP,
        base: sub.strings,
        next: translated(sub.strings),
        parts: PARTS,
      },
    ],
  };
}

describe('committing a document edit', () => {
  it('puts every document in place in order and undoes them as one step', () => {
    const { map, stored } = openedFixture();
    const model = openMapModel(map);
    const history = createHistory();
    const heard: ModelChange[] = [];
    model.listen((change) => heard.push(change));
    const edit = wholeMapEdit(model);
    commitDocumentEdit(model, history, edit);

    expect(heard.map((change) => change.kind === 'document' && [change.subMap, change.document])).toEqual([
      [null, 'meta'],
      [null, 'strings'],
      [SUB_MAP, 'strings'],
    ]);
    expect(history.nextUndo).toEqual({ name: STEP, stage: 'texts', subMap: null });
    history.undo();
    expect(history.nextUndo).toBeNull();
    expect(saveDocuments(model, model.edited(0), stored, SAVED).writes).toEqual([]);
    history.redo();
    expect(model.subMaps.get(SUB_MAP)?.strings.texts.t1).toEqual({ pol: 'Witaj', eng: 'Welcome' });
  });

  it('refuses an edit made from another document, naming it, and changes nothing', () => {
    const model = openMapModel(openedFixture().map);
    const history = createHistory();
    const stale = wholeMapEdit(model);
    commitDocumentEdit(model, history, { ...stale, swaps: stale.swaps.slice(1, 2) });
    expect(() => commitDocumentEdit(model, history, stale)).toThrow('another strings document');
    expect(model.meta.title).toEqual({ pol: 'Dolina' });
  });
});
