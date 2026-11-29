import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import {
  addBlock,
  addPage,
  commitTextEdit,
  deletePage,
  mapTexts,
  moveBlock,
  removeBlock,
  renamePage,
  setAuthor,
  setBlockVoice,
  setText,
  type TextEdit,
} from '@open-northland/editor/texts';
import { describe, expect, it } from 'vitest';
import { SUB_MAP } from '../../../../../../../editor/test/fixtures/map.js';
import { textsFixture } from '../../../../../../../editor/test/fixtures/texts.js';
import { pageChange, seenPages } from '../../../../../../src/entries/editor/stages/texts/pages/changes.js';

/** The texts fixture: the main map's pages „Wstęp” (`pg1`, title `t10`, text `t11`) and „Stara
 *  strona” (`pg2`, converted), the sub-map's „Strona 1”. */
function opened() {
  const model = openMapModel(textsFixture().map);
  return { model, history: createHistory() };
}

function made(edit: TextEdit | null): TextEdit {
  if (edit === null) throw new Error('nothing made');
  return edit;
}

describe('the page a change touched', () => {
  it('is a page that came, changed its name, or stands where one went', () => {
    const { model, history } = opened();
    let seen = seenPages(model);
    const made = addPage(model, SUB_MAP, (n) => `Strona ${n}`);
    if (made === null) throw new Error('no page made');
    commitTextEdit(model, history, made.edit);
    expect(pageChange(seen, model)).toEqual({ place: { subMap: SUB_MAP, id: made.page } });

    seen = seenPages(model);
    commitTextEdit(model, history, renamePage(model, null, 'pg2', 'Koniec'));
    expect(pageChange(seen, model)).toEqual({ place: { subMap: null, id: 'pg2' } });

    seen = seenPages(model);
    commitTextEdit(model, history, deletePage(model, null, 'pg1'));
    expect(pageChange(seen, model)).toEqual({ place: { subMap: null, id: 'pg2' } });
    seen = seenPages(model);
    history.undo();
    expect(pageChange(seen, model)).toEqual({ place: { subMap: null, id: 'pg1' } });
  });

  it('is the block whose text changed, in the first language it changed in', () => {
    const { model, history } = opened();
    const seen = seenPages(model);
    const entry = mapTexts(model).entryOf({ kind: 'record', subMap: null, text: 't11' });
    if (entry === undefined) throw new Error('the fixture names t11');
    commitTextEdit(model, history, setText(model, entry, 'eng', 'Eric landed.'));
    expect(pageChange(seen, model)).toEqual({
      place: { subMap: null, id: 'pg1' },
      block: { at: 2, language: 'eng' },
    });
  });

  it('is the first block a step moved, set or took a recording from, and the language it did so in', () => {
    const { model, history } = opened();
    const where = { subMap: null, page: 'pg1', at: 2, lead: 'pol' } as const;
    let seen = seenPages(model);
    commitTextEdit(model, history, made(moveBlock(model, where, -1)));
    expect(pageChange(seen, model)?.block).toEqual({ at: 1, language: null });
    seen = seenPages(model);
    commitTextEdit(model, history, made(setBlockVoice(model, { ...where, at: 3 }, 'eng', null, false, '-')));
    expect(pageChange(seen, model)?.block).toEqual({ at: 3, language: 'eng' });
    seen = seenPages(model);
    commitTextEdit(model, history, made(removeBlock(model, { ...where, at: 3 })));
    expect(pageChange(seen, model)?.block).toEqual({ at: 3, language: null });
    seen = seenPages(model);
    commitTextEdit(model, history, made(addBlock(model, { ...where, page: 'pg2', at: 0 }, 'blank')));
    expect(pageChange(seen, model)?.block).toEqual({ at: 0, language: 'pol' });
  });

  it('is none for a change no page reads', () => {
    const { model, history } = opened();
    const seen = seenPages(model);
    commitTextEdit(model, history, setAuthor(model, 'Jarl'));
    expect(pageChange(seen, model)).toBeNull();
  });
});
