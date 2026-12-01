import type { ConvertedPage } from '@open-northland/editor/texts';
import { describe, expect, it } from 'vitest';
import {
  type ConvertedRow,
  convertedView,
} from '../../../../../../src/entries/editor/stages/texts/pages/converted.js';

const text = (style: 'title' | 'body', words: string) => ({ kind: 'paragraph', style, words }) as const;
const picture = (id: string) => ({ kind: 'picture', asset: id }) as const;
const FIRST = '0123456789abcdef';
const SECOND = '1111111111111111';

/** A row as a test reads it: each cell's language and words, a paragraph of the second language alone,
 *  the empty lines, or the kind of another block. */
const read = (row: ConvertedRow) => {
  switch (row.kind) {
    case 'paragraph':
      return row.cells.map((cell) => `${cell.language}: ${cell.text}`);
    case 'alone':
      return `alone ${row.cell.language}: ${row.cell.text}`;
    case 'blank':
      return `blank ${row.lines}`;
    case 'picture':
      return 'picture';
    case 'mark':
      return row.mark.kind;
  }
};
const page = (converted: ConvertedPage['converted']): ConvertedPage => ({
  id: 'pg2',
  label: 'Stara strona',
  converted,
});

describe('a converted page as its block list shows it', () => {
  it('sets a translation beside each paragraph of a language laid out alike, every block in its row', () => {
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
      'blank 2',
      ['pol: Płyniemy.', 'eng: We sail.'],
      'picture',
      ['pol: Jutro.', 'eng: Tomorrow.'],
    ]);
    expect(view.rows.map((row) => (row.kind === 'alone' ? null : row.at))).toEqual([0, 1, 2, 3, 4]);
    // Laid out alike, a title stands beside a paragraph of the other style.
    const styled = convertedView(
      page({ pol: [text('title', 'Tytuł')], eng: [text('body', 'Plain')] }),
      'pol',
      'eng',
    );
    expect(styled.rows.map(read)).toEqual([['pol: Tytuł', 'eng: Plain']]);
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
      'alone eng: BAGHDAD',
      'alone eng: After.',
      'picture',
      ['pol: Legendy.', 'eng: Legends.'],
    ]);
    const [, title, body] = view.rows;
    expect(title?.kind === 'alone' ? title.cell : null).toMatchObject({
      style: 'title',
      number: 1,
      block: 0,
    });
    expect(body?.kind === 'alone' ? body.cell : null).toMatchObject({ style: 'body', number: 1, block: 1 });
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
      'alone eng: One.',
      'alone eng: Two.',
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
      'blank 1',
      ['pol: Dwa.', 'eng: Two.'],
    ]);
  });

  it('shows each picture`s file and marks the views, a recording, one the map lacks and the moves of the view', () => {
    const view = convertedView(
      page({
        pol: [
          picture(SECOND),
          text('body', 'Tekst'),
          picture(FIRST),
          picture(SECOND),
          {
            kind: 'views',
            views: [
              { kind: 'node', hx: 4, hy: 4 },
              { kind: 'portrait', group: 'g7' },
            ],
          },
          { kind: 'voice', asset: FIRST },
          { kind: 'voice' },
          { kind: 'lookAtGroup', group: 'g7' },
          { kind: 'lookAt', hx: 1, hy: 2 },
        ],
      }),
      'pol',
      null,
    );
    expect(
      view.rows.flatMap((row): unknown[] =>
        row.kind === 'mark' ? [row.mark] : row.kind === 'picture' ? [row.asset] : [],
      ),
    ).toEqual([
      SECOND,
      FIRST,
      SECOND,
      {
        kind: 'view',
        views: [
          { kind: 'node', hx: 4, hy: 4 },
          { kind: 'portrait', group: 'g7' },
        ],
      },
      { kind: 'voice', asset: FIRST },
      { kind: 'voice', asset: null },
      { kind: 'move', target: { kind: 'group', group: 'g7' } },
      { kind: 'move', target: { kind: 'node', hx: 1, hy: 2 } },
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
