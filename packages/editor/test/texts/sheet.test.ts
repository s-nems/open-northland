import { MAX_TEXT_CHARS } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, openMapModel } from '../../src/model/index.js';
import {
  type BlockAt,
  commitTextEdit,
  type JoinRefusal,
  joinParagraph,
  moveRowTo,
  removeRows,
  setConvertedText,
  setGapBefore,
  setTextLook,
  swapRows,
  type TextEdit,
  writeParagraphs,
} from '../../src/texts/index.js';
import { textsFixture } from '../fixtures/texts.js';

function opened() {
  const model = openMapModel(textsFixture().map);
  const history = createHistory();
  const run = (edit: TextEdit | JoinRefusal | null): void => {
    if (edit === null || edit === 'tooLong') throw new Error('nothing made');
    commitTextEdit(model, history, edit);
  };
  return { model, history, run };
}

/** Block `at` of page `page` of the main map, read in Polish. */
const at = (block: number, page: 'pg1' | 'pg2' = 'pg1'): BlockAt => ({
  subMap: null,
  page,
  at: block,
  lead: 'pol',
});
const pageOf = (model: MapModel, id: string) => model.main.briefing.pages.find((each) => each.id === id);
/** The editor page `pg1` as its sheet reads: each block's kind, a text's Polish words after it. */
const sheet = (model: MapModel) => {
  const page = pageOf(model, 'pg1');
  return (page !== undefined && 'layout' in page ? page.layout : []).map((block) =>
    block.kind === 'title' || block.kind === 'body'
      ? `${block.kind}:${model.main.texts.texts[block.text]?.pol ?? ''}`
      : block.kind === 'blank'
        ? `blank:${block.lines}`
        : block.kind,
  );
};
const converted = (model: MapModel) => {
  const page = pageOf(model, 'pg2');
  return page !== undefined && 'converted' in page ? page.converted : {};
};

describe('the sheet of an editor page', () => {
  it('splits a paragraph in two with a paragraph gap between, one undo step', () => {
    const { model, history, run } = opened();
    run(writeParagraphs(model, at(2), ['Eryk przybił', 'do brzegu.']));
    expect(sheet(model)).toEqual([
      'title:Wstęp',
      'picture',
      'body:Eryk przybił',
      'blank:1',
      'body:do brzegu.',
      'voice',
    ]);
    history.undo();
    expect(sheet(model)).toEqual(['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice']);
    expect(model.main.texts.texts.t14).toBeUndefined();
  });

  it('makes a paragraph of each pasted line', () => {
    const { model, run } = opened();
    run(writeParagraphs(model, at(2), ['Raz.', 'Dwa.', 'Trzy.']));
    expect(sheet(model).slice(2, 7)).toEqual(['body:Raz.', 'blank:1', 'body:Dwa.', 'blank:1', 'body:Trzy.']);
  });

  it('cuts a pasted paragraph past the format`s longest text and says so', () => {
    const { model } = opened();
    const edit = writeParagraphs(model, at(2), ['Raz.', 'x'.repeat(MAX_TEXT_CHARS + 1)]);
    expect(edit?.clipped).toBe(true);
    expect(writeParagraphs(model, at(2), ['Raz.', 'Dwa.'])?.clipped).toBe(false);
  });

  it('refuses a join whose words would pass the format`s longest text, changing nothing', () => {
    const { model, run } = opened();
    const half = 'x'.repeat(MAX_TEXT_CHARS / 2);
    run(writeParagraphs(model, at(2), [half, half]));
    const before = sheet(model);
    const lower = before.indexOf(`body:${half}`, before.indexOf(`body:${half}`) + 1);
    expect(joinParagraph(model, at(lower), `${half} ${half}`)).toBe('tooLong');
    expect(sheet(model)).toEqual(before);
    // The words of the two fit together.
    expect(joinParagraph(model, at(lower), `${half}${half}`)).not.toBe('tooLong');
  });

  it('joins a paragraph to the one above with its translation, and drops its text', () => {
    const { model, history, run } = opened();
    run(writeParagraphs(model, at(2), ['Eryk przybił', 'do brzegu.']));
    const lower = sheet(model).indexOf('body:do brzegu.');
    run(joinParagraph(model, at(lower), 'Eryk przybił do brzegu.'));
    expect(sheet(model)).toEqual(['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice']);
    expect(model.main.texts.texts.t14).toBeUndefined();
    history.undo();
    expect(sheet(model)).toContain('body:do brzegu.');
    // A picture stands above the first paragraph: nothing to join.
    expect(joinParagraph(model, at(2), 'x')).toBeNull();
  });

  it('holds the gap before a row as one run of empty lines, and none', () => {
    const { model, run } = opened();
    run(setGapBefore(model, at(2), 2));
    expect(sheet(model)).toEqual([
      'title:Wstęp',
      'picture',
      'blank:2',
      'body:Eryk przybił do brzegu.',
      'voice',
    ]);
    run(setGapBefore(model, at(3), 1));
    expect(sheet(model)[2]).toBe('blank:1');
    run(setGapBefore(model, at(3), 0));
    expect(sheet(model)).toEqual(['title:Wstęp', 'picture', 'body:Eryk przybił do brzegu.', 'voice']);
  });

  it('moves a row past its neighbour with the empty lines before it', () => {
    const { model, run } = opened();
    run(setGapBefore(model, at(2), 1));
    run(swapRows(model, at(3), -1));
    expect(sheet(model)).toEqual([
      'title:Wstęp',
      'blank:1',
      'body:Eryk przybił do brzegu.',
      'picture',
      'voice',
    ]);
    expect(swapRows(model, at(0), -1)).toBeNull();
    run(moveRowTo(model, at(2), 5));
    expect(sheet(model)).toEqual([
      'title:Wstęp',
      'picture',
      'voice',
      'blank:1',
      'body:Eryk przybił do brzegu.',
    ]);
    run(moveRowTo(model, at(4), 0));
    expect(sheet(model)).toEqual([
      'blank:1',
      'body:Eryk przybił do brzegu.',
      'title:Wstęp',
      'picture',
      'voice',
    ]);
    expect(moveRowTo(model, at(1), 0)).toBeNull();
    expect(moveRowTo(model, at(1), 2)).toBeNull();
  });

  it('removes a row with the empty lines before it', () => {
    const { model, run } = opened();
    run(setGapBefore(model, at(2), 2));
    run(removeRows(model, at(3), [3]));
    expect(sheet(model)).toEqual(['title:Wstęp', 'picture', 'voice']);
    // The paragraph's words stay as an unused text of the map.
    expect(model.main.texts.texts.t11).toEqual({ pol: 'Eryk przybił do brzegu.' });
  });

  it('goes on from a spoken line in prose, and takes its unnamed speaker`s text along when it goes', () => {
    const { model, run } = opened();
    run(setTextLook(model, at(0), [2], { style: 'speech' }));
    const layout = () => {
      const page = pageOf(model, 'pg1');
      return page !== undefined && 'layout' in page ? page.layout : [];
    };
    const spoken = layout()[2];
    const speaker = spoken?.kind === 'speech' ? spoken.speaker : 't0';
    run(writeParagraphs(model, at(2), ['Eryk przybił', 'do brzegu.']));
    expect(layout()[2]).toEqual({ kind: 'speech', speaker, text: 't11' });
    expect(layout()[4]).toMatchObject({ kind: 'body' });
    expect(Object.keys(layout()[4] ?? {})).toEqual(['kind', 'text']);
    run(removeRows(model, at(2), [2]));
    expect(model.main.texts.texts[speaker]).toBeUndefined();
    expect(model.main.texts.texts.t11).toEqual({ pol: 'Eryk przybił' });
  });
});

describe('the sheet of a converted page', () => {
  it('splits a paragraph in the language it is read in and gives the other an empty one', () => {
    const { model, run } = opened();
    run(writeParagraphs(model, at(0, 'pg2'), ['Stara', 'strona']));
    expect(
      converted(model).pol?.map((block) => (block.kind === 'paragraph' ? block.words : block.kind)),
    ).toEqual(['Stara', 'blank', 'strona', 'voice']);
    expect(
      converted(model).eng?.map((block) => (block.kind === 'paragraph' ? block.words : block.kind)),
    ).toEqual(['Old page', 'blank', '', 'voice']);
    run(joinParagraph(model, at(2, 'pg2'), 'Stara strona'));
    expect(converted(model).pol).toHaveLength(2);
    expect(converted(model).eng?.[0]).toMatchObject({ words: 'Old page' });
  });

  it('refuses a join whose words pass the format`s longest text in a language laid out alike', () => {
    const { model, run } = opened();
    run(writeParagraphs(model, at(0, 'pg2'), ['Stara', 'strona']));
    const long = 'x'.repeat(MAX_TEXT_CHARS / 2 + 1);
    for (const block of [0, 2]) {
      const edit = setConvertedText(model, null, 'pg2', 'eng', block, long);
      if (edit === 'emptyLine') throw new Error('no paragraph');
      run(edit);
    }
    expect(joinParagraph(model, at(2, 'pg2'), 'Stara strona')).toBe('tooLong');
    expect(converted(model).pol).toHaveLength(4);
  });
});
