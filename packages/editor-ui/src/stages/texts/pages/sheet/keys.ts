import type { Caret } from './caret.js';

/** The most empty lines the book tells apart before a paragraph: more set it no further off. */
export const WIDEST_GAP = 2;

/** A key press as the sheet reads it. */
export interface SheetKey {
  readonly key: string;
  readonly shift: boolean;
  readonly alt: boolean;
  /** Ctrl, or Cmd on a Mac. */
  readonly whole: boolean;
}

/** Where a key finds the caret in a paragraph of the base sheet. */
export interface TextKeyContext {
  readonly caret: Caret;
  /** The words of the field the caret is in. */
  readonly length: number;
  /** The caret stands on the field's first and last line. */
  readonly lines: { readonly first: boolean; readonly last: boolean };
  /** The caret is in the speaker's name of a spoken line. */
  readonly inWho: boolean;
  /** The row is the page's title, which joins nothing and splits into nothing. */
  readonly title: boolean;
  /** The row holds no words. */
  readonly empty: boolean;
  /** The empty lines before the row, and whether the book sets a row there apart by them. */
  readonly gap: number;
  readonly gapped: boolean;
  /** The row is of the second sheet, which takes words alone. */
  readonly translation: boolean;
  /** The field takes a line break of its own, as a plain paragraph does. */
  readonly breaks: boolean;
}

/** What a key asks of the sheet; null for a key the field keeps. */
export type KeyIntent =
  | { readonly do: 'split' }
  /** A new empty paragraph under the row. */
  | { readonly do: 'add' }
  | { readonly do: 'gap'; readonly lines: number }
  /** Join the row to the one above it, or the one under it to the row. */
  | { readonly do: 'join'; readonly with: 'above' | 'below' }
  /** Walk to the stop before or after, the caret at its near end. */
  | { readonly do: 'walk'; readonly by: -1 | 1 }
  | { readonly do: 'edge'; readonly to: 'first' | 'last' }
  | { readonly do: 'move'; readonly by: -1 | 1 }
  | { readonly do: 'extend'; readonly by: -1 | 1 }
  | { readonly do: 'all' }
  | { readonly do: 'escape' }
  | { readonly do: 'remove' }
  /** Swallow the key: it would do what the page cannot hold. */
  | { readonly do: 'nothing' };

const ARROWS: Readonly<Record<string, -1 | 1>> = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 };
const SELECT_ALL = 'a';

/** What `key` asks with the caret in a paragraph as `context` says. */
export function textKeyIntent(key: SheetKey, context: TextKeyContext): KeyIntent | null {
  const { caret, length } = context;
  const collapsed = caret.start === caret.end;
  const atStart = collapsed && caret.start === 0;
  const atEnd = collapsed && caret.start >= length;
  if (key.key === 'Escape') return { do: 'escape' };
  if (key.whole && key.key.toLowerCase() === SELECT_ALL) return { do: 'all' };
  const arrow = ARROWS[key.key];
  if (arrow !== undefined) {
    const vertical = key.key === 'ArrowUp' || key.key === 'ArrowDown';
    if (key.alt) return vertical && !context.translation ? { do: 'move', by: arrow } : null;
    if (key.whole) return null;
    const leaves = vertical
      ? arrow < 0
        ? context.lines.first
        : context.lines.last
      : arrow < 0
        ? atStart
        : atEnd;
    if (!leaves) return null;
    if (key.shift) return vertical && !context.translation ? { do: 'extend', by: arrow } : null;
    return { do: 'walk', by: arrow };
  }
  if (key.whole && (key.key === 'Home' || key.key === 'End'))
    return { do: 'edge', to: key.key === 'Home' ? 'first' : 'last' };
  if (key.alt || key.whole) return null;
  if (key.key === 'Enter') {
    if (context.inWho || context.translation) return { do: 'walk', by: 1 };
    if (key.shift) return context.breaks ? null : { do: 'nothing' };
    if (context.title) return { do: 'add' };
    if (context.empty || atStart) {
      const wider = context.gapped && context.gap < WIDEST_GAP;
      return wider ? { do: 'gap', lines: context.gap + 1 } : { do: 'nothing' };
    }
    return atEnd ? { do: 'add' } : { do: 'split' };
  }
  if (context.translation || context.inWho) return null;
  if (key.key === 'Backspace' && atStart) {
    if (context.gapped && context.gap >= WIDEST_GAP) return { do: 'gap', lines: WIDEST_GAP - 1 };
    return { do: 'join', with: 'above' };
  }
  if (key.key === 'Delete' && atEnd) return { do: 'join', with: 'below' };
  return null;
}

/** What `key` asks while a picture, a recording or a chip holds the keyboard. */
export function objectKeyIntent(key: SheetKey): KeyIntent | null {
  if (key.key === 'Escape') return { do: 'escape' };
  if (key.whole && key.key.toLowerCase() === SELECT_ALL) return { do: 'all' };
  const arrow = ARROWS[key.key];
  if (arrow !== undefined) {
    if (key.alt) return { do: 'move', by: arrow };
    if (key.shift) return { do: 'extend', by: arrow };
    return key.whole ? null : { do: 'walk', by: arrow };
  }
  if (key.alt || key.whole) return null;
  if (key.key === 'Delete' || key.key === 'Backspace') return { do: 'remove' };
  if (key.key === 'Enter') return { do: 'add' };
  return null;
}

/** The lines a paste holds as paragraphs: each line with words, trimmed. */
export function pastedParagraphs(text: string): string[] {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}
