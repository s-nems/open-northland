import type { HypertextBlock } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  type ReadRow,
  readSheet,
} from '../../../../../../../src/entries/editor/stages/texts/pages/sheet/reading.js';

const text = (
  words: string,
  more: Partial<Extract<HypertextBlock, { kind: 'text' }>> = {},
): HypertextBlock => ({
  kind: 'text',
  style: 'body',
  text: words,
  ...more,
});
const row = (block: HypertextBlock | null, gap = 0): ReadRow => ({ gap, block });
const PORTRAIT: HypertextBlock = { kind: 'picture', file: 'aa.png', width: 164, height: 136 };
const LONG = 'Eryk stanął na brzegu i długo patrzył na morze, bo wiedział, że za horyzontem czeka ziemia.';

describe('the sheet as the book reads it', () => {
  it('sets each row as the book does: the first heading as the title, a tilde line as the signature, a named line as speech', () => {
    const { looks } = readSheet([
      row(text('Wyprawa', { style: 'title', color: 'red' })),
      row(text(LONG)),
      row(text('Dalej', { style: 'title' }), 1),
      row(text('Koniec', { style: 'title', color: 'red' }), 2),
      row(text('Ares: Idziemy.')),
      row(PORTRAIT),
      row(text('„Witajcie!”')),
      row(text('~~ Stworzone przez Jaymer ~~'), 1),
    ]);
    expect(looks).toEqual([
      { kind: 'title' },
      { kind: 'para', align: 'left', tone: null, initial: true, link: false },
      { kind: 'heading', solemn: false },
      { kind: 'heading', solemn: true, space: 'wide' },
      { kind: 'speech', speaker: 'Ares', text: 'Idziemy.', space: 'tight' },
      { kind: 'face' },
      { kind: 'speech', speaker: null, text: 'Witajcie!' },
      { kind: 'signature', text: 'Stworzone przez Jaymer' },
    ]);
  });

  it('says when the book sets a mostly centred page to the left, and gives a row without words no look', () => {
    const centred = readSheet([row(text('Jeden.', { align: 'center' })), row(null), row(text(' '), 1)]);
    expect(centred.centredLeft).toBe(false);
    expect(centred.looks[0]).toMatchObject({ align: 'center' });
    const alone = readSheet([row(text('Jeden.', { align: 'center' })), row(null)]);
    expect(alone.centredLeft).toBe(true);
    expect(alone.looks).toEqual([
      { kind: 'para', align: 'left', tone: null, initial: false, link: false },
      { kind: 'none' },
    ]);
    const mixed = readSheet([
      row(text('Jeden.', { align: 'center' })),
      row(text('Dwa.')),
      row(text('Trzy.')),
    ]);
    expect([mixed.centredLeft, mixed.looks[0]]).toEqual([
      false,
      { kind: 'para', align: 'center', tone: null, initial: false, link: false },
    ]);
  });
});
