import {
  type BriefingViewTarget,
  callbackClip,
  callbackView,
  type HypertextAlign,
  type HypertextBlock,
  type HypertextColor,
  type HypertextUserIcon,
  type Language,
} from '@open-northland/data';
import { type AssetId, convertedPictureAsset } from '@open-northland/data/map-format';
import { type ConvertedPage, laidLike } from '@open-northland/editor/texts';

/** A paragraph of a converted page in one language: the block that holds it and its text. */
export interface ParagraphCell {
  readonly language: Language;
  /** The block's place among the page's blocks in that language. */
  readonly block: number;
  readonly text: string;
  readonly style: 'title' | 'body';
  readonly align: HypertextAlign | null;
  readonly color: HypertextColor | null;
  /** Its place, from 1, among the paragraphs of its style in that language. */
  readonly number: number;
}

/** A block of a converted page the editor shows and does not edit. */
export type ConvertedMark =
  /** Views of the map and figures of its people, side by side. */
  | { readonly kind: 'view'; readonly icons: readonly HypertextUserIcon[] }
  /** A recording starts: the clip it speaks in `language`. */
  | { readonly kind: 'voice'; readonly language: Language; readonly clip: number }
  /** The main view moves as the page is read. */
  | { readonly kind: 'move'; readonly target: BriefingViewTarget }
  /** Another call to the game. */
  | { readonly kind: 'other' };

/** A line of a converted page as its block list shows it, top down: a block of the language it is read
 *  in, at its place `at` among that language's blocks, or a paragraph of the other shown language that
 *  no paragraph of the first one pairs. */
export type ConvertedRow =
  | {
      readonly kind: 'paragraph';
      readonly at: number;
      /** The paragraph and, where the page holds the same paragraph in the other shown language, that
       *  one beside it. */
      readonly cells: readonly [ParagraphCell] | readonly [ParagraphCell, ParagraphCell];
    }
  | { readonly kind: 'alone'; readonly cell: ParagraphCell }
  | { readonly kind: 'blank'; readonly at: number; readonly lines: number }
  | { readonly kind: 'picture'; readonly at: number; readonly asset: AssetId }
  | { readonly kind: 'mark'; readonly at: number; readonly mark: ConvertedMark };

/** A converted page as its block list shows it in the shown languages. */
export interface ConvertedView {
  readonly rows: readonly ConvertedRow[];
  /** The shown languages the page holds blocks in, in the order they are shown: the first is the one
   *  its blocks are read in. */
  readonly languages: readonly Language[];
  /** The shown languages the page holds no blocks in. */
  readonly absent: readonly Language[];
}

/** What tells one block that stands between paragraphs from another: two languages hold the same one
 *  where these are equal. Empty lines tell nothing apart, so they are no such block. */
function anchorKey(block: HypertextBlock): string | null {
  switch (block.kind) {
    case 'text':
    case 'blank':
      return null;
    case 'picture':
      return `picture/${block.file}`;
    case 'icons':
      return `icons/${block.icons.join(';')}`;
    case 'callback':
      return `callback/${block.args.join(',')}`;
  }
}

/** A block both languages surely hold as the same block of the page: its place in each, and its place,
 *  from 1, in every longest run of blocks the two hold in common. */
interface SharedAnchor {
  readonly at: number;
  readonly otherAt: number;
  readonly rank: number;
}

/**
 * The pictures, views and callbacks of `lead` and `other` that are the same block of the page whichever
 * way the two are laid beside each other: those every longest common run of such blocks holds at the
 * same places, in order, and how long such a run is. A block some longest run matches otherwise is
 * left out, since the page does not say which block of the other language it is.
 */
function sharedAnchors(
  lead: readonly HypertextBlock[],
  other: readonly HypertextBlock[],
): { readonly anchors: readonly SharedAnchor[]; readonly length: number } {
  const anchors = (blocks: readonly HypertextBlock[]) =>
    blocks.flatMap((block, at) => {
      const key = anchorKey(block);
      return key === null ? [] : [{ at, key }];
    });
  const a = anchors(lead);
  const b = anchors(other);
  const width = b.length + 1;
  const cell = (i: number, j: number): number => i * width + j;
  // The longest common run of the blocks before each pair of places, and of those from it on.
  const before = new Uint16Array((a.length + 1) * width);
  const after = new Uint16Array((a.length + 1) * width);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      before[cell(i, j)] =
        a[i - 1]?.key === b[j - 1]?.key
          ? (before[cell(i - 1, j - 1)] ?? 0) + 1
          : Math.max(before[cell(i - 1, j)] ?? 0, before[cell(i, j - 1)] ?? 0);
    }
  }
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      after[cell(i, j)] =
        a[i]?.key === b[j]?.key
          ? (after[cell(i + 1, j + 1)] ?? 0) + 1
          : Math.max(after[cell(i + 1, j)] ?? 0, after[cell(i, j + 1)] ?? 0);
    }
  }
  const length = after[cell(0, 0)] ?? 0;
  // The pairs some longest run holds, by their place in it: a place one pair alone can take is sure.
  const ranked = new Map<number, SharedAnchor | null>();
  for (const [i, left] of a.entries()) {
    for (const [j, right] of b.entries()) {
      if (left.key !== right.key) continue;
      const rank = (before[cell(i, j)] ?? 0) + 1;
      if (rank + (after[cell(i + 1, j + 1)] ?? 0) !== length) continue;
      ranked.set(rank, ranked.has(rank) ? null : { at: left.at, otherAt: right.at, rank });
    }
  }
  const sure = [...ranked.values()].filter((anchor) => anchor !== null);
  return { anchors: sure.sort((x, y) => x.rank - y.rank), length };
}

/** The paragraphs of `language` with their numbers, by the place of their block. */
function cellsOf(page: ConvertedPage, language: Language): ReadonlyMap<number, ParagraphCell> {
  const cells = new Map<number, ParagraphCell>();
  const counts = { title: 0, body: 0 };
  for (const [block, held] of (page.converted[language] ?? []).entries()) {
    if (held.kind !== 'text') continue;
    const number = ++counts[held.style];
    const { text, style } = held;
    cells.set(block, {
      language,
      block,
      text,
      style,
      align: held.align ?? null,
      color: held.color ?? null,
      number,
    });
  }
  return cells;
}

/** The row of block `at` of the language the page is read in, `lead`; null for a paragraph, whose row
 *  pairs it. */
function blockRow(block: HypertextBlock, at: number, lead: Language): ConvertedRow | null {
  switch (block.kind) {
    case 'text':
      return null;
    case 'blank':
      return { kind: 'blank', at, lines: block.lines };
    case 'picture':
      return { kind: 'picture', at, asset: convertedPictureAsset(block.file).id };
    case 'icons':
      return { kind: 'mark', at, mark: { kind: 'view', icons: block.icons } };
    case 'callback': {
      const clip = callbackClip(block.args);
      const target = callbackView(block.args);
      const mark: ConvertedMark =
        clip !== null
          ? { kind: 'voice', language: lead, clip }
          : target !== null
            ? { kind: 'move', target }
            : { kind: 'other' };
      return { kind: 'mark', at, mark };
    }
  }
}

/**
 * `page` as its block list shows it in `required` and `beside`: every block of the first of them the
 * page holds, top down. The other language's paragraph stands beside one where the page's own blocks
 * say it is the same paragraph: everywhere when both languages hold blocks of the same kinds in the
 * same order, else within a stretch between two pictures, views or callbacks both languages surely hold
 * as the same blocks, with no such block in doubt between them, where both hold as many paragraphs of
 * the same styles. In any other stretch the other language's paragraphs follow the first one's, alone.
 */
export function convertedView(
  page: ConvertedPage,
  required: Language,
  beside: Language | null,
): ConvertedView {
  const shown = [required, ...(beside === null ? [] : [beside])];
  const held = shown.filter((language) => page.converted[language] !== undefined);
  const [lead, other] = held;
  const rows: ConvertedRow[] = [];
  if (lead === undefined) return { rows, languages: held, absent: shown };
  const blocks = page.converted[lead] ?? [];
  const otherBlocks = other === undefined ? [] : (page.converted[other] ?? []);
  const leadCells = cellsOf(page, lead);
  const otherCells = other === undefined ? new Map<number, ParagraphCell>() : cellsOf(page, other);
  const done = { rows, languages: held, absent: shown.filter((language) => !held.includes(language)) };

  /** The row of block `at`, its paragraph beside `pair` where the other language holds that one. */
  const row = (at: number, pair: ParagraphCell | undefined): ConvertedRow | null => {
    const block = blocks[at];
    const cell = leadCells.get(at);
    if (block === undefined) return null;
    if (cell === undefined) return blockRow(block, at, lead);
    return { kind: 'paragraph', at, cells: pair === undefined ? [cell] : [cell, pair] };
  };
  const push = (made: ConvertedRow | null): void => {
    if (made !== null) rows.push(made);
  };
  if (other !== undefined && laidLike(page, lead).includes(other)) {
    for (const at of blocks.keys()) push(row(at, otherCells.get(at)));
    return done;
  }
  /** The rows of one stretch: the lead's blocks from `from` to before `to`, the other's alike. `sure`
   *  says both ends are blocks the two languages surely share, with none in doubt between them. */
  const stretch = (from: number, to: number, otherFrom: number, otherTo: number, sure: boolean): void => {
    const mine = blocks.slice(from, to).flatMap((_, at) => leadCells.get(from + at) ?? []);
    const theirs = otherBlocks
      .slice(otherFrom, otherTo)
      .flatMap((_, at) => otherCells.get(otherFrom + at) ?? []);
    const same =
      sure && mine.length === theirs.length && mine.every((cell, at) => cell.style === theirs[at]?.style);
    let paragraphs = 0;
    for (let at = from; at < to; at++)
      push(row(at, same && leadCells.has(at) ? theirs[paragraphs++] : undefined));
    if (!same) for (const cell of theirs) rows.push({ kind: 'alone', cell });
  };

  const { anchors, length } = sharedAnchors(blocks, otherBlocks);
  let at = 0;
  let otherAt = 0;
  let rank = 0;
  for (const anchor of anchors) {
    stretch(at, anchor.at, otherAt, anchor.otherAt, anchor.rank === rank + 1);
    push(row(anchor.at, undefined));
    at = anchor.at + 1;
    otherAt = anchor.otherAt + 1;
    rank = anchor.rank;
  }
  stretch(at, blocks.length, otherAt, otherBlocks.length, rank === length);
  return done;
}
