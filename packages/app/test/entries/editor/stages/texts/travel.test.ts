import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { commitTextEdit, mapTexts, setText } from '@open-northland/editor/texts';
import { describe, expect, it } from 'vitest';
import { textsFixture } from '../../../../../../editor/test/fixtures/texts.js';
import { changedText, textDocuments } from '../../../../../src/entries/editor/stages/texts/travel.js';

/** The texts fixture's map, and a write of the text at `place` in `language`. */
function opened() {
  const model = openMapModel(textsFixture().map);
  const history = createHistory();
  const write = (
    place: Parameters<ReturnType<typeof mapTexts>['entryOf']>[0],
    language: 'pol' | 'eng',
    value: string,
  ) => {
    const entry = mapTexts(model).entryOf(place);
    if (entry === undefined) throw new Error('no such text');
    commitTextEdit(model, history, setText(model, entry, language, value));
  };
  return { model, write };
}

describe('the text a step changed', () => {
  it('names the map name, then a record of a scope, in the first language that changed', () => {
    const { model, write } = opened();
    const start = textDocuments(model);
    write({ kind: 'title' }, 'eng', 'The fjord');
    expect(changedText(start, textDocuments(model))).toEqual({ place: { kind: 'title' }, language: 'eng' });
    const named = textDocuments(model);
    write({ kind: 'record', subMap: null, text: 't4' }, 'eng', 'Franks');
    expect(changedText(named, textDocuments(model))).toEqual({
      place: { kind: 'record', subMap: null, text: 't4' },
      language: 'eng',
    });
    expect(changedText(textDocuments(model), textDocuments(model))).toBeNull();
  });
});
