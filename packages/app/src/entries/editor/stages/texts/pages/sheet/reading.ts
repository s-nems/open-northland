import type { BookBlock } from '@open-northland/data/map-format';
import { opensWithInitial } from '../../../../../../hud/dom/mission-book/markup.js';
import {
  type BookSegment,
  centresProse,
  pageSegments,
  type SegmentSpace,
  type SegmentTone,
} from '../../../../../../hud/dom/mission-book/page-segments.js';

/** A row of the sheet as the book reads it: the empty lines before it and the block it holds, null for
 *  a row the book draws nothing for. */
export interface ReadRow {
  readonly gap: number;
  readonly block: BookBlock | null;
}

/** How the book sets a row of the sheet. */
export type RowLook = (
  | { readonly kind: 'title' }
  /** A later heading; `solemn` for the red one, set large between two rules. */
  | { readonly kind: 'heading'; readonly solemn: boolean }
  | {
      readonly kind: 'para';
      readonly align: 'left' | 'center' | 'right' | 'justify';
      readonly tone: SegmentTone | null;
      readonly initial: boolean;
      readonly link: boolean;
    }
  /** A spoken line: its speaker, or null for a quote set beside the picture before it. */
  | { readonly kind: 'speech'; readonly speaker: string | null; readonly text: string }
  | { readonly kind: 'signature'; readonly text: string }
  | { readonly kind: 'picture' }
  /** A picture the book sets as the portrait of the quote after it. */
  | { readonly kind: 'face' }
  | { readonly kind: 'views' }
  /** A row that takes no room in the book: a paragraph without words, a callback. */
  | { readonly kind: 'none' }
) & { readonly space?: SegmentSpace };

export interface SheetReading {
  /** Each row's look, in the rows' order. */
  readonly looks: readonly RowLook[];
  /** The book sets the page's centred prose flush left, since most of it is centred. */
  readonly centredLeft: boolean;
}

const NONE: RowLook = { kind: 'none' };

function lookOf(segment: BookSegment, first: boolean): RowLook {
  const spaced = segment.space === undefined ? {} : { space: segment.space };
  switch (segment.kind) {
    case 'heading':
      return { kind: 'heading', solemn: segment.tone === 'red', ...spaced };
    case 'para':
      return {
        kind: 'para',
        align: segment.align,
        tone: segment.tone,
        initial: first && opensWithInitial(segment),
        link: segment.link !== null,
        ...spaced,
      };
    case 'speech':
      return { kind: 'speech', speaker: segment.speaker, text: segment.text, ...spaced };
    case 'signature':
      return { kind: 'signature', text: segment.text, ...spaced };
    case 'picture':
      return { kind: 'picture' };
    case 'icons':
      return { kind: 'views' };
  }
}

/** `rows` as the game's book sets them, read by the book's own reading of the page in one pass. */
export function readSheet(rows: readonly ReadRow[]): SheetReading {
  const blocks: BookBlock[] = [];
  /** The row each block came from. */
  const rowOf: number[] = [];
  for (const [at, row] of rows.entries()) {
    if (row.gap > 0) {
      blocks.push({ kind: 'blank', lines: row.gap });
      rowOf.push(at);
    }
    if (row.block === null) continue;
    blocks.push(row.block);
    rowOf.push(at);
  }
  const page = pageSegments(blocks);
  const looks: RowLook[] = rows.map(() => NONE);
  const titleRow = page.titleFrom === null ? undefined : rowOf[page.titleFrom];
  if (titleRow !== undefined) looks[titleRow] = { kind: 'title' };
  /** The first narration takes the drop capital. */
  let first = true;
  for (const [at, segment] of page.segments.entries()) {
    const row = rowOf[page.from[at] ?? -1];
    if (row === undefined) continue;
    looks[row] = lookOf(segment, first);
    if (segment.kind === 'para' || segment.kind === 'speech') first = false;
    if (segment.kind !== 'speech' || segment.portrait === null) continue;
    // The quote took its picture's segment: the nearest picture above it is its portrait.
    for (let above = row - 1; above >= 0; above--) {
      if (rows[above]?.block?.kind !== 'picture') continue;
      looks[above] = { kind: 'face' };
      break;
    }
  }
  const centred = blocks.some((block) => block.kind === 'text' && block.align === 'center');
  return { looks, centredLeft: centred && centresProse(blocks) };
}
