import { describe, expect, it } from 'vitest';
import {
  objectKeyIntent,
  pastedParagraphs,
  type SheetKey,
  type TextKeyContext,
  textKeyIntent,
} from '../../../../../../../src/entries/editor/stages/texts/pages/sheet/keys.js';

const key = (pressed: string, more: Partial<SheetKey> = {}): SheetKey => ({
  key: pressed,
  shift: false,
  alt: false,
  whole: false,
  ...more,
});
/** The caret at `at` of a ten-letter paragraph of one line, a gap of one line before it. */
const at = (caret: number, more: Partial<TextKeyContext> = {}): TextKeyContext => ({
  caret: { start: caret, end: caret },
  length: 10,
  lines: { first: true, last: true },
  inWho: false,
  title: false,
  empty: false,
  gap: 1,
  gapped: true,
  translation: false,
  breaks: true,
  ...more,
});

describe('the keys of the sheet', () => {
  it('reads Enter by where the caret stands: a split inside, a new paragraph at the end, a wider gap at the start', () => {
    expect(textKeyIntent(key('Enter'), at(4))).toEqual({ do: 'split' });
    expect(textKeyIntent(key('Enter'), at(10))).toEqual({ do: 'add' });
    expect(textKeyIntent(key('Enter'), at(0))).toEqual({ do: 'gap', lines: 2 });
    expect(textKeyIntent(key('Enter'), at(0, { gap: 2 }))).toEqual({ do: 'nothing' });
    expect(textKeyIntent(key('Enter'), at(0, { empty: true, length: 0, gapped: false }))).toEqual({
      do: 'nothing',
    });
    expect(textKeyIntent(key('Enter'), at(3, { title: true }))).toEqual({ do: 'add' });
    // A line break of its own is a plain paragraph's alone.
    expect(textKeyIntent(key('Enter', { shift: true }), at(4))).toBeNull();
    expect(textKeyIntent(key('Enter', { shift: true }), at(4, { breaks: false }))).toEqual({ do: 'nothing' });
  });

  it('joins with Backspace at the start and Delete at the end, after a wide gap narrowed first', () => {
    expect(textKeyIntent(key('Backspace'), at(0))).toEqual({ do: 'join', with: 'above' });
    expect(textKeyIntent(key('Backspace'), at(0, { gap: 2 }))).toEqual({ do: 'gap', lines: 1 });
    expect(textKeyIntent(key('Backspace'), at(3))).toBeNull();
    expect(textKeyIntent(key('Delete'), at(10))).toEqual({ do: 'join', with: 'below' });
    expect(textKeyIntent(key('Backspace'), { ...at(0), caret: { start: 0, end: 4 } })).toBeNull();
  });

  it('walks out of a paragraph only from its edge, moves it with Alt, and keeps a translation to its words', () => {
    expect(textKeyIntent(key('ArrowUp'), at(4))).toEqual({ do: 'walk', by: -1 });
    expect(textKeyIntent(key('ArrowUp'), at(4, { lines: { first: false, last: true } }))).toBeNull();
    expect(textKeyIntent(key('ArrowRight'), at(10))).toEqual({ do: 'walk', by: 1 });
    expect(textKeyIntent(key('ArrowRight'), at(4))).toBeNull();
    expect(textKeyIntent(key('ArrowDown', { alt: true }), at(4))).toEqual({ do: 'move', by: 1 });
    expect(textKeyIntent(key('ArrowDown', { shift: true }), at(4))).toEqual({ do: 'extend', by: 1 });
    expect(textKeyIntent(key('a', { whole: true }), at(4))).toEqual({ do: 'all' });
    const translation = at(0, { translation: true });
    expect(textKeyIntent(key('Enter'), translation)).toEqual({ do: 'walk', by: 1 });
    expect(textKeyIntent(key('Backspace'), translation)).toBeNull();
    expect(textKeyIntent(key('ArrowUp', { alt: true }), translation)).toBeNull();
  });

  it('removes, moves and walks past a picture that holds the keyboard', () => {
    expect(objectKeyIntent(key('Delete'))).toEqual({ do: 'remove' });
    expect(objectKeyIntent(key('ArrowUp', { alt: true }))).toEqual({ do: 'move', by: -1 });
    expect(objectKeyIntent(key('ArrowDown'))).toEqual({ do: 'walk', by: 1 });
    expect(objectKeyIntent(key('Enter'))).toEqual({ do: 'add' });
    expect(objectKeyIntent(key('x'))).toBeNull();
  });

  it('reads a paste as its lines with words', () => {
    expect(pastedParagraphs(' Raz. \r\n\r\nDwa.\n \nTrzy.')).toEqual(['Raz.', 'Dwa.', 'Trzy.']);
  });
});
