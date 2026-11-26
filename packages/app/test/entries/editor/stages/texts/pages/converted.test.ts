import type { ConvertedPage } from '@open-northland/editor/texts';
import { describe, expect, it } from 'vitest';
import {
  type ConvertedRow,
  convertedView,
} from '../../../../../../src/entries/editor/stages/texts/pages/converted.js';

const text = (style: 'title' | 'body', words: string) => ({ kind: 'text', style, text: words }) as const;
const picture = (id: string) => ({ kind: 'picture', file: `${id}.png`, width: 64, height: 64 }) as const;
const FIRST = '0123456789abcdef';
const SECOND = '1111111111111111';

/** A row as a test reads it: a mark's kind, or each cell's language and words. */
const read = (row: ConvertedRow) =>
  row.kind === 'mark' ? row.mark.kind : row.cells.map((cell) => `${cell.language}: ${cell.text}`);
const page = (converted: ConvertedPage['converted']): ConvertedPage => ({
  id: 'pg2',
  label: 'Stara strona',
  converted,
});

describe('a converted page as its form shows it', () => {
  it('sets a translation beside its paragraph between the blocks both languages hold', () => {
    const view = convertedView(
      page({
        pol: [
          text('title', 'Wyprawa'),
          { kind: 'blank', lines: 2 },
          text('body', 'Płyniemy.'),
          picture(FIRST),
          text('body', 'Jutro.'),
        ],
        eng: [
          text('title', 'Voyage'),
          { kind: 'blank', lines: 1 },
          text('body', 'We sail.'),
          picture(FIRST),
          text('body', 'Tomorrow.'),
        ],
      }),
      'pol',
      'eng',
    );
    expect(view.absent).toEqual([]);
    expect(view.rows.map(read)).toEqual([
      ['pol: Wyprawa', 'eng: Voyage'],
      ['pol: Płyniemy.', 'eng: We sail.'],
      'picture',
      ['pol: Jutro.', 'eng: Tomorrow.'],
    ]);
  });

  it('pairs no paragraph of a stretch whose languages hold other counts or styles, and pairs the next stretch again', () => {
    // English opens with a title Polish lacks: by order alone every Polish paragraph would stand
    // beside the translation of the one before it.
    const view = convertedView(
      page({
        pol: [text('body', 'Przedzieranie.'), picture(FIRST), text('body', 'Legendy.')],
        eng: [text('title', 'BAGHDAD'), text('body', 'After.'), picture(FIRST), text('body', 'Legends.')],
      }),
      'pol',
      'eng',
    );
    expect(view.rows.map(read)).toEqual([
      ['pol: Przedzieranie.'],
      ['eng: BAGHDAD'],
      ['eng: After.'],
      'picture',
      ['pol: Legendy.', 'eng: Legends.'],
    ]);
    const [, title, body] = view.rows;
    expect(title?.kind === 'paragraph' ? title.cells[0] : null).toMatchObject({ style: 'title', number: 1 });
    expect(body?.kind === 'paragraph' ? body.cells[0] : null).toMatchObject({ style: 'body', number: 1 });
    const styled = convertedView(
      page({ pol: [text('title', 'Tytuł')], eng: [text('body', 'Plain')] }),
      'pol',
      'eng',
    );
    expect(styled.rows.map(read)).toEqual([['pol: Tytuł'], ['eng: Plain']]);
  });

  it('pairs nothing around a block the two languages could share in more than one way', () => {
    // The one English picture may be either Polish one, so no stretch has sure ends.
    const doubted = convertedView(
      page({
        pol: [picture(FIRST), text('body', 'Jeden.'), picture(FIRST), text('body', 'Dwa.')],
        eng: [picture(FIRST), text('body', 'One.'), text('body', 'Two.')],
      }),
      'pol',
      'eng',
    );
    expect(doubted.rows.map(read)).toEqual([
      'picture',
      ['pol: Jeden.'],
      'picture',
      ['pol: Dwa.'],
      ['eng: One.'],
      ['eng: Two.'],
    ]);
  });

  it('takes no empty line for a block both languages share', () => {
    // An empty line stands after the first paragraph in Polish and after the second in English: it
    // bounds no stretch, so the two paragraphs pair in order.
    const spaced = convertedView(
      page({
        pol: [text('body', 'Jeden.'), { kind: 'blank', lines: 1 }, text('body', 'Dwa.')],
        eng: [text('body', 'One.'), text('body', 'Two.'), { kind: 'blank', lines: 1 }],
      }),
      'pol',
      'eng',
    );
    expect(spaced.rows.map(read)).toEqual([
      ['pol: Jeden.', 'eng: One.'],
      ['pol: Dwa.', 'eng: Two.'],
    ]);
  });

  it('marks each picture by its place among the page`s, the views, a recording and a move of the view', () => {
    const view = convertedView(
      page({
        pol: [
          picture(SECOND),
          text('body', 'Tekst'),
          picture(FIRST),
          picture(SECOND),
          {
            kind: 'icons',
            icons: [
              [1, 4, 4, 0],
              [0, 7, 0, 0],
            ],
          },
          { kind: 'callback', args: [2000, 3, 0] },
          { kind: 'callback', args: [1001, 7, 0] },
          { kind: 'callback', args: [5, 0, 0] },
        ],
      }),
      'pol',
      null,
    );
    expect(view.rows.flatMap((row) => (row.kind === 'mark' ? [row.mark] : []))).toEqual([
      { kind: 'picture', asset: SECOND, at: 1, of: 2 },
      { kind: 'picture', asset: FIRST, at: 2, of: 2 },
      { kind: 'picture', asset: SECOND, at: 1, of: 2 },
      {
        kind: 'view',
        icons: [
          [1, 4, 4, 0],
          [0, 7, 0, 0],
        ],
      },
      { kind: 'voice', language: 'pol', clip: 3 },
      { kind: 'move', target: { kind: 'group', group: 'human', id: 7 } },
    ]);
  });

  it('shows the one language the page holds and names the shown one it lacks', () => {
    const held = page({ eng: [text('title', 'Voyage'), text('body', 'We sail.')] });
    const view = convertedView(held, 'ger', 'eng');
    expect(view.absent).toEqual(['ger']);
    expect(view.rows.map(read)).toEqual([['eng: Voyage'], ['eng: We sail.']]);
    expect(convertedView(held, 'ger', null)).toEqual({ rows: [], languages: [], absent: ['ger'] });
  });
});
