import {
  type BriefingViewTarget,
  callbackClip,
  callbackView,
  type HypertextBlock,
  type Language,
} from '@open-northland/data';
import { type AssetId, convertedPictureAsset } from '@open-northland/data/map-format';
import type { ConvertedPage } from '@open-northland/editor/texts';

/** A paragraph of a converted page in one language: the block that holds it and its text. */
export interface ParagraphCell {
  readonly language: Language;
  /** The block's place among the page's blocks in that language. */
  readonly block: number;
  readonly text: string;
  readonly style: 'title' | 'body';
  /** Its place, from 1, among the paragraphs of its style in that language. */
  readonly number: number;
}

/** What a converted page holds between its paragraphs that the editor shows and does not edit. */
export type ConvertedMark =
  | {
      readonly kind: 'picture';
      readonly asset: AssetId;
      /** Its place, from 1, among the `of` pictures the page shows, each counted once. */
      readonly at: number;
      readonly of: number;
    }
  /** Views of the map and figures of its people, side by side. */
  | { readonly kind: 'view'; readonly count: number }
  /** A recording starts: the clip it speaks in `language`. */
  | { readonly kind: 'voice'; readonly language: Language; readonly clip: number }
  /** The main view moves as the page is read. */
  | { readonly kind: 'move'; readonly target: BriefingViewTarget };

/** A line of a converted page as its form shows it, top down. */
export type ConvertedRow =
  | {
      readonly kind: 'paragraph';
      /** The paragraph in one shown language and, where the page holds the same paragraph in the other
       *  one, that one beside it. */
      readonly cells: readonly [ParagraphCell] | readonly [ParagraphCell, ParagraphCell];
    }
  | { readonly kind: 'mark'; readonly mark: ConvertedMark };

/** A converted page as its form shows it in the shown languages. */
export interface ConvertedView {
  readonly rows: readonly ConvertedRow[];
  /** The shown languages the page holds no blocks in. */
  readonly absent: readonly Language[];
}

/** What tells one block that is no paragraph from another: two languages hold the same one where
 *  these are equal. Empty lines are one whatever their count. */
function anchorKey(block: HypertextBlock): string | null {
  switch (block.kind) {
    case 'text':
      return null;
    case 'blank':
      return 'blank';
    case 'picture':
      return `picture/${block.file}`;
    case 'icons':
      return `icons/${block.icons.join(';')}`;
    case 'callback':
      return `callback/${block.args.join(',')}`;
  }
}

/**
 * The blocks of `lead` and `other` that are the same block of the page, in order: the longest run of
 * equal blocks that are no paragraphs, as pairs of their places. Between two of them, and before the
 * first and after the last, each language holds a stretch of its own paragraphs.
 */
function sharedAnchors(
  lead: readonly HypertextBlock[],
  other: readonly HypertextBlock[],
): readonly (readonly [number, number])[] {
  const anchors = (blocks: readonly HypertextBlock[]) =>
    blocks.flatMap((block, at) => {
      const key = anchorKey(block);
      return key === null ? [] : [{ at, key }];
    });
  const a = anchors(lead);
  const b = anchors(other);
  const width = b.length + 1;
  // The longest common run from each pair of places on, filled from the end.
  const longest = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      longest[i * width + j] =
        a[i]?.key === b[j]?.key
          ? (longest[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(longest[(i + 1) * width + j] ?? 0, longest[i * width + j + 1] ?? 0);
    }
  }
  const pairs: (readonly [number, number])[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const left = a[i];
    const right = b[j];
    if (left === undefined || right === undefined) break;
    if (left.key === right.key) {
      pairs.push([left.at, right.at]);
      i++;
      j++;
    } else if ((longest[(i + 1) * width + j] ?? 0) >= (longest[i * width + j + 1] ?? 0)) i++;
    else j++;
  }
  return pairs;
}

/** The paragraphs of `language` with their numbers, by the place of their block. */
function cellsOf(page: ConvertedPage, language: Language): ReadonlyMap<number, ParagraphCell> {
  const cells = new Map<number, ParagraphCell>();
  const counts = { title: 0, body: 0 };
  for (const [block, held] of (page.converted[language] ?? []).entries()) {
    if (held.kind !== 'text') continue;
    const number = ++counts[held.style];
    cells.set(block, { language, block, text: held.text, style: held.style, number });
  }
  return cells;
}

/** Each picture the page shows with its place, from 1, among them: every language's in the order the
 *  page holds its languages, a picture shown again counted once. */
function pictureNumbers(page: ConvertedPage): ReadonlyMap<AssetId, number> {
  const numbers = new Map<AssetId, number>();
  for (const blocks of Object.values(page.converted)) {
    for (const block of blocks) {
      if (block.kind !== 'picture') continue;
      const asset = convertedPictureAsset(block.file);
      if (!numbers.has(asset)) numbers.set(asset, numbers.size + 1);
    }
  }
  return numbers;
}

/**
 * `page` as its form shows it in `required` and `beside`: the paragraphs of the first of them the page
 * holds, top down, with a mark where that language shows a picture or views of the map, starts a
 * recording or moves the main view. The other language's paragraph stands beside one only where the
 * page's own blocks say it is the same paragraph: within a stretch between two blocks both languages
 * hold, where both hold as many paragraphs of the same styles. In any other stretch the other
 * language's paragraphs follow the first one's, each alone.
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
  if (lead === undefined) return { rows, absent: shown };
  const blocks = page.converted[lead] ?? [];
  const otherBlocks = other === undefined ? [] : (page.converted[other] ?? []);
  const leadCells = cellsOf(page, lead);
  const otherCells = other === undefined ? new Map<number, ParagraphCell>() : cellsOf(page, other);
  const pictures = pictureNumbers(page);

  const mark = (block: HypertextBlock): void => {
    if (block.kind === 'picture') {
      const asset = convertedPictureAsset(block.file);
      rows.push({
        kind: 'mark',
        mark: { kind: 'picture', asset, at: pictures.get(asset) ?? 1, of: pictures.size },
      });
    } else if (block.kind === 'icons') {
      rows.push({ kind: 'mark', mark: { kind: 'view', count: block.icons.length } });
    } else if (block.kind === 'callback') {
      const clip = callbackClip(block.args);
      const target = callbackView(block.args);
      if (clip !== null) rows.push({ kind: 'mark', mark: { kind: 'voice', language: lead, clip } });
      else if (target !== null) rows.push({ kind: 'mark', mark: { kind: 'move', target } });
    }
  };
  /** The rows of one stretch: the lead's blocks from `from` to before `to`, the other's alike. */
  const stretch = (from: number, to: number, otherFrom: number, otherTo: number): void => {
    const mine = blocks.slice(from, to).flatMap((_, at) => leadCells.get(from + at) ?? []);
    const theirs = otherBlocks
      .slice(otherFrom, otherTo)
      .flatMap((_, at) => otherCells.get(otherFrom + at) ?? []);
    const same = mine.length === theirs.length && mine.every((cell, at) => cell.style === theirs[at]?.style);
    let paragraphs = 0;
    for (let at = from; at < to; at++) {
      const block = blocks[at];
      const cell = leadCells.get(at);
      if (block === undefined) continue;
      if (cell === undefined) {
        mark(block);
        continue;
      }
      const pair = same ? theirs[paragraphs++] : undefined;
      rows.push({ kind: 'paragraph', cells: pair === undefined ? [cell] : [cell, pair] });
    }
    if (!same) for (const cell of theirs) rows.push({ kind: 'paragraph', cells: [cell] });
  };

  let at = 0;
  let otherAt = 0;
  for (const [anchor, otherAnchor] of sharedAnchors(blocks, otherBlocks)) {
    stretch(at, anchor, otherAt, otherAnchor);
    const block = blocks[anchor];
    if (block !== undefined) mark(block);
    at = anchor + 1;
    otherAt = otherAnchor + 1;
  }
  stretch(at, blocks.length, otherAt, otherBlocks.length);
  return { rows, absent: shown.filter((language) => !held.includes(language)) };
}
