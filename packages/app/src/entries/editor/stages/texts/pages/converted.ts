import {
  type BriefingViewTarget,
  callbackClip,
  callbackView,
  type HypertextBlock,
  type HypertextUserIcon,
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
  | { readonly kind: 'view'; readonly icons: readonly HypertextUserIcon[] }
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
  /** The shown languages the page holds blocks in, in the order they are shown. */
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
      const asset = convertedPictureAsset(block.file).id;
      if (!numbers.has(asset)) numbers.set(asset, numbers.size + 1);
    }
  }
  return numbers;
}

/**
 * `page` as its form shows it in `required` and `beside`: the paragraphs of the first of them the page
 * holds, top down, with a mark where that language shows a picture or views of the map, starts a
 * recording or moves the main view. The other language's paragraph stands beside one only where the
 * page's own blocks say it is the same paragraph: within a stretch between two pictures, views or
 * callbacks both languages surely hold as the same blocks, with no such block in doubt between them,
 * where both hold as many paragraphs of the same styles. In any other stretch the other language's
 * paragraphs follow the first one's, each alone.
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
  const pictures = pictureNumbers(page);

  const mark = (block: HypertextBlock): void => {
    if (block.kind === 'picture') {
      const asset = convertedPictureAsset(block.file).id;
      rows.push({
        kind: 'mark',
        mark: { kind: 'picture', asset, at: pictures.get(asset) ?? 1, of: pictures.size },
      });
    } else if (block.kind === 'icons') {
      rows.push({ kind: 'mark', mark: { kind: 'view', icons: block.icons } });
    } else if (block.kind === 'callback') {
      const clip = callbackClip(block.args);
      const target = callbackView(block.args);
      if (clip !== null) rows.push({ kind: 'mark', mark: { kind: 'voice', language: lead, clip } });
      else if (target !== null) rows.push({ kind: 'mark', mark: { kind: 'move', target } });
    }
  };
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

  const { anchors, length } = sharedAnchors(blocks, otherBlocks);
  let at = 0;
  let otherAt = 0;
  let rank = 0;
  for (const anchor of anchors) {
    stretch(at, anchor.at, otherAt, anchor.otherAt, anchor.rank === rank + 1);
    const block = blocks[anchor.at];
    if (block !== undefined) mark(block);
    at = anchor.at + 1;
    otherAt = anchor.otherAt + 1;
    rank = anchor.rank;
  }
  stretch(at, blocks.length, otherAt, otherBlocks.length, rank === length);
  return { rows, languages: held, absent: shown.filter((language) => !held.includes(language)) };
}
