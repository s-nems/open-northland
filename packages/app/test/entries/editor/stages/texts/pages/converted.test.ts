import type { ConvertedPage } from '@open-northland/editor/texts';
import { describe, expect, it } from 'vitest';
import { convertedView } from '../../../../../../src/entries/editor/stages/texts/pages/converted.js';

const text = (style: 'title' | 'body', words: string) => ({ kind: 'text', style, text: words }) as const;

describe('a converted page as its form shows it', () => {
  const page: ConvertedPage = {
    id: 'pg2',
    label: 'Stara strona',
    converted: {
      pol: [
        text('title', 'Wyprawa'),
        { kind: 'blank', lines: 2 },
        { kind: 'callback', args: [2000, 1, 0] },
        { kind: 'callback', args: [1000, 0, 0] },
        text('body', 'Płyniemy.'),
      ],
      eng: [
        { kind: 'icons', icons: [[1, 4, 4, 0]] },
        text('title', 'Voyage'),
        text('body', 'We sail.'),
        text('body', 'Soon.'),
      ],
    },
  };

  it('pairs the paragraphs of two languages in order and marks what the first one sets between them', () => {
    expect(convertedView(page, 'pol', 'eng')).toEqual({
      absent: [],
      rows: [
        {
          kind: 'paragraph',
          style: 'title',
          cells: [
            { language: 'pol', block: 0, text: 'Wyprawa' },
            { language: 'eng', block: 1, text: 'Voyage' },
          ],
        },
        { kind: 'mark', mark: 'voice' },
        {
          kind: 'paragraph',
          style: 'body',
          cells: [
            { language: 'pol', block: 4, text: 'Płyniemy.' },
            { language: 'eng', block: 2, text: 'We sail.' },
          ],
        },
        { kind: 'paragraph', style: 'body', cells: [{ language: 'eng', block: 3, text: 'Soon.' }] },
      ],
    });
  });

  it('shows the one language the page holds and names the shown one it lacks', () => {
    const view = convertedView(page, 'ger', 'eng');
    expect(view.absent).toEqual(['ger']);
    expect(
      view.rows.map((row) => (row.kind === 'mark' ? row.mark : row.cells.map((cell) => cell.text))),
    ).toEqual(['view', ['Voyage'], ['We sail.'], ['Soon.']]);
    expect(convertedView(page, 'ger', null)).toEqual({ rows: [], absent: ['ger'] });
  });
});
