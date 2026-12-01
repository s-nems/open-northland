import { LANGUAGES, type Language } from '@open-northland/data';
import {
  blockTexts,
  type ConvertedBlock,
  clipText,
  MAX_BLANK_LINES,
  MAX_TEXT_CHARS,
  type PageBlock,
  type TextId,
} from '@open-northland/data/map-format';
import type { RecordChange } from '../history/index.js';
import { freeId, type MapContent } from '../model/index.js';
import { type BlockAt, pageAt, relaid, textNamedOnlyByBlock } from './blocks.js';
import type { TextEdit, TextStep } from './edit.js';
import { withWords } from './records.js';
import { isTextBlock } from './uses.js';

/** What joins two paragraphs' words where one takes the other in. */
const JOINER = ' ';
/** The empty lines between two paragraphs a split or a paste makes: the book's plain paragraph gap. */
const PARAGRAPH_GAP = 1;

/**
 * A piece of a page's blocks as an edit of its sheet lays them out, top down: the block at `keep`,
 * with `text` its words in the page's lead language and with `absorbs` the words of another block
 * joined to its own in every other language; empty lines; or a new paragraph of words `paragraph`,
 * aligned and coloured like the block at `like`.
 */
export type SheetPiece =
  | { readonly keep: number; readonly text?: string; readonly absorbs?: number }
  | { readonly blank: number }
  | { readonly paragraph: string; readonly like?: number };

/** A page whose sheet an edit lays out, read in `lead`. */
export type SheetAt = Omit<BlockAt, 'at'>;

const blankOf = (lines: number) =>
  ({ kind: 'blank', lines: Math.min(MAX_BLANK_LINES, Math.max(1, Math.round(lines))) }) as const;

/** `own` with `other` after it, or the one that holds words. */
function joined(own: string, other: string): string {
  return own === '' || other === '' ? `${own}${other}` : `${own}${JOINER}${other}`;
}

/** A converted paragraph's words, trimmed and cut to the format's longest text. */
const paragraphWords = (words: string): string => clipText(words.trim(), MAX_TEXT_CHARS);
/** Whether `words` pass the format's longest text once trimmed. */
const tooLong = (words: string): boolean => words.trim().length > MAX_TEXT_CHARS;

/** Why a join of two paragraphs does not happen: their words together pass the format's longest text
 *  in some language. */
export type JoinRefusal = 'tooLong';

/** A sheet edit, and whether a piece that takes in another's words would hold more than the format
 *  does in some language. */
interface Reshaped {
  readonly edit: TextEdit | null;
  readonly overflows: boolean;
}

/**
 * The map with the page at `where` laid out as `pieces`, as one step `step`: a block no piece keeps
 * goes, an editor page's texts with it where nothing else names one and no words are left in it. A
 * converted page's languages laid out like its lead follow, a new paragraph empty in them. Words past
 * the format's longest text are cut, and the edit says so. Null without the page, for a piece that
 * names no block, and once the text ids ran out.
 */
export function reshapePage(
  map: MapContent,
  where: SheetAt,
  step: TextStep,
  pieces: readonly SheetPiece[],
): TextEdit | null {
  return reshaped(map, where, step, pieces).edit;
}

function reshaped(map: MapContent, where: SheetAt, step: TextStep, pieces: readonly SheetPiece[]): Reshaped {
  const none: Reshaped = { edit: null, overflows: false };
  const { lead } = where;
  let clipped = false;
  let overflows = false;
  /** `words` as written, noting a cut the format's length makes of them. */
  const typed = (words: string): string => {
    if (tooLong(words)) clipped = true;
    return words;
  };
  /** `own` with `other` after it in `language`, noting a join the format's length cannot hold; the
   *  lead language takes the piece's own text where it has one, which the caller checks. */
  const joinedIn = (language: Language, piece: SheetPiece, own: string, other: string): string => {
    const words = joined(own, other);
    const written = language === lead && 'text' in piece && piece.text !== undefined;
    if (!written && tooLong(words)) overflows = true;
    return words;
  };
  const scope = where.subMap === null ? map.main : map.subMaps.get(where.subMap);
  const page = pageAt(map, { ...where, at: 0 });
  if (scope === undefined || page === undefined) return none;
  const records = new Map<TextId, RecordChange>();
  const texts = scope.texts.texts;
  const taken = Object.keys(texts);
  /** The words a text holds as the pieces read so far leave them. */
  const wordsOf = (id: TextId) => records.get(id)?.after ?? texts[id] ?? {};
  const write = (id: TextId, after: Partial<Record<Language, string>>): void => {
    if (after !== wordsOf(id)) records.set(id, { before: texts[id], after });
  };

  const layout = (blocks: readonly PageBlock[]): readonly PageBlock[] | null => {
    const next: PageBlock[] = [];
    const kept = new Set<number>();
    for (const piece of pieces) {
      if ('blank' in piece) {
        if (piece.blank > 0) next.push(blankOf(piece.blank));
        continue;
      }
      if ('paragraph' in piece) {
        const id = freeId('t', taken);
        if (id === null) return null;
        taken.push(id);
        const like = piece.like === undefined ? undefined : blocks[piece.like];
        // A paragraph after a signature or a spoken line is prose, as the book sets them their own way.
        const { align, color } = like?.kind === 'title' || like?.kind === 'body' ? like : {};
        records.set(id, { before: undefined, after: withWords({}, lead, typed(piece.paragraph)) });
        next.push({
          kind: 'body',
          text: id,
          ...(align === undefined ? {} : { align }),
          ...(color === undefined ? {} : { color }),
        });
        continue;
      }
      const block = blocks[piece.keep];
      if (block === undefined) return null;
      kept.add(piece.keep);
      next.push(block);
      if (!isTextBlock(block)) continue;
      const taking = piece.absorbs === undefined ? undefined : blocks[piece.absorbs];
      let words = wordsOf(block.text);
      if (isTextBlock(taking)) {
        const other = wordsOf(taking.text);
        for (const language of LANGUAGES)
          words = withWords(
            words,
            language,
            joinedIn(language, piece, words[language] ?? '', other[language] ?? ''),
          );
        if (textNamedOnlyByBlock(map, { ...where, at: piece.absorbs ?? 0 }) !== null)
          records.set(taking.text, { before: texts[taking.text], after: undefined });
      }
      if (piece.text !== undefined) words = withWords(words, lead, typed(piece.text));
      write(block.text, words);
    }
    for (const [at, block] of blocks.entries()) {
      if (kept.has(at)) continue;
      for (const { field, id } of blockTexts(block)) {
        if (records.has(id)) continue;
        const alone = textNamedOnlyByBlock(map, { ...where, at }, field) !== null;
        if (alone && Object.keys(wordsOf(id)).length === 0)
          records.set(id, { before: texts[id], after: undefined });
      }
    }
    return next;
  };

  const converted = (blocks: readonly ConvertedBlock[], language: Language) => {
    const next: ConvertedBlock[] = [];
    for (const piece of pieces) {
      if ('blank' in piece) {
        if (piece.blank > 0) next.push(blankOf(piece.blank));
        continue;
      }
      if ('paragraph' in piece) {
        const like = piece.like === undefined ? undefined : blocks[piece.like];
        const { align, color } = like?.kind === 'paragraph' ? like : {};
        next.push({
          kind: 'paragraph',
          style: 'body',
          words: language === lead ? paragraphWords(typed(piece.paragraph)) : '',
          ...(align === undefined ? {} : { align }),
          ...(color === undefined ? {} : { color }),
        });
        continue;
      }
      const block = blocks[piece.keep];
      if (block === undefined) return null;
      if (block.kind !== 'paragraph') {
        next.push(block);
        continue;
      }
      const taking = piece.absorbs === undefined ? undefined : blocks[piece.absorbs];
      let words =
        taking?.kind === 'paragraph'
          ? paragraphWords(joinedIn(language, piece, block.words, taking.words))
          : block.words;
      if (language === lead && piece.text !== undefined) words = paragraphWords(typed(piece.text));
      next.push(words === block.words ? block : { ...block, words });
    }
    return next;
  };
  const edit = relaid(map, { ...where, at: 0 }, step, { layout, converted }, records);
  return { edit: edit === null ? null : { ...edit, clipped }, overflows };
}

/** The blocks of the page at `where` in its lead language, by kind: what a sheet edit counts. */
function kindsAt(map: MapContent, where: SheetAt): readonly string[] | null {
  const page = pageAt(map, { ...where, at: 0 });
  if (page === undefined) return null;
  const blocks = 'layout' in page ? page.layout : (page.converted[where.lead] ?? []);
  return blocks.map((block) => block.kind);
}

const WORDS: ReadonlySet<string | undefined> = new Set(['title', 'body', 'signature', 'speech', 'paragraph']);
const isWords = (kind: string | undefined): boolean => WORDS.has(kind);
const keeps = (from: number, to: number): SheetPiece[] =>
  Array.from({ length: Math.max(0, to - from) }, (_, at) => ({ keep: from + at }));

/** The first block of the run of empty lines that ends right before block `at`; `at` without one. */
function gapStart(kinds: readonly string[], at: number): number {
  let from = at;
  while (kinds[from - 1] === 'blank') from--;
  return from;
}

/** The nearest block from `at` towards `by` that is no empty line; -1 for none. */
function neighbour(kinds: readonly string[], at: number, by: -1 | 1): number {
  for (let other = at + by; other >= 0 && other < kinds.length; other += by)
    if (kinds[other] !== 'blank') return other;
  return -1;
}

/**
 * The map with the heading or paragraph at `where` holding `texts[0]` and a new paragraph after it for
 * each further text, a paragraph gap between them: what Enter in the middle of a paragraph and a paste
 * of several lines make. Null for another block.
 */
export function writeParagraphs(map: MapContent, where: BlockAt, texts: readonly string[]): TextEdit | null {
  const kinds = kindsAt(map, where);
  const [first, ...rest] = texts;
  if (kinds === null || first === undefined || !isWords(kinds[where.at])) return null;
  return reshapePage(map, where, rest.length === 0 ? 'pageText' : 'newBlock', [
    ...keeps(0, where.at),
    { keep: where.at, text: first },
    ...rest.flatMap((text): SheetPiece[] => [{ blank: PARAGRAPH_GAP }, { paragraph: text, like: where.at }]),
    ...keeps(where.at + 1, kinds.length),
  ]);
}

/**
 * The map with the heading or paragraph at `where` joined to the one above it, which then holds `text`
 * in the lead language and both their words in every other; the empty lines between them go. Refused,
 * nothing changed, where the joined words pass the format's longest text in some language. Null where
 * the block above is none of words.
 */
export function joinParagraph(map: MapContent, where: BlockAt, text: string): TextEdit | JoinRefusal | null {
  const kinds = kindsAt(map, where);
  if (kinds === null || !isWords(kinds[where.at])) return null;
  const above = neighbour(kinds, where.at, -1);
  if (!isWords(kinds[above])) return null;
  if (tooLong(text)) return 'tooLong';
  const { edit, overflows } = reshaped(map, where, 'removeBlock', [
    ...keeps(0, above),
    { keep: above, text, absorbs: where.at },
    ...keeps(where.at + 1, kinds.length),
  ]);
  return overflows ? 'tooLong' : edit;
}

/** The map with a new paragraph without words before the block at `where`, or at the page's end for
 *  its length. Null without the page or the place, and once the text ids ran out. */
export function addParagraph(map: MapContent, where: BlockAt): TextEdit | null {
  const kinds = kindsAt(map, where);
  if (kinds === null || where.at < 0 || where.at > kinds.length) return null;
  return reshapePage(map, where, 'newBlock', [
    ...keeps(0, where.at),
    { paragraph: '' },
    ...keeps(where.at, kinds.length),
  ]);
}

/** The map with `lines` empty lines right before the block at `where`, none for 0, in place of those
 *  it holds there. */
export function setGapBefore(map: MapContent, where: BlockAt, lines: number): TextEdit | null {
  const kinds = kindsAt(map, where);
  if (kinds === null || kinds[where.at] === undefined) return null;
  return reshapePage(map, where, 'blankLines', [
    ...keeps(0, gapStart(kinds, where.at)),
    { blank: lines },
    ...keeps(where.at, kinds.length),
  ]);
}

/** The map without the blocks `rows` of the page at `where` and the empty lines right before each. */
export function removeRows(map: MapContent, where: SheetAt, rows: readonly number[]): TextEdit | null {
  const kinds = kindsAt(map, where);
  if (kinds === null || rows.length === 0 || rows.some((at) => kinds[at] === undefined)) return null;
  const gone = new Set(
    rows.flatMap((at) => Array.from({ length: at - gapStart(kinds, at) + 1 }, (_, n) => at - n)),
  );
  return reshapePage(
    map,
    where,
    'removeBlock',
    kinds.flatMap((_, keep) => (gone.has(keep) ? [] : [{ keep }])),
  );
}

/** A block of the page with the empty lines right before it, which move with it. */
const unitOf = (kinds: readonly string[], at: number): SheetPiece[] => keeps(gapStart(kinds, at), at + 1);

/** The map with the block at `where` and the nearest one towards `by` that is no empty line in each
 *  other's place, each taking the empty lines before it along. Null at the page's edge. */
export function swapRows(map: MapContent, where: BlockAt, by: -1 | 1): TextEdit | null {
  const kinds = kindsAt(map, where);
  if (kinds === null || kinds[where.at] === undefined) return null;
  const other = neighbour(kinds, where.at, by);
  if (other < 0) return null;
  const upper = Math.min(where.at, other);
  const lower = Math.max(where.at, other);
  return reshapePage(map, where, 'moveBlock', [
    ...keeps(0, gapStart(kinds, upper)),
    ...unitOf(kinds, lower),
    ...unitOf(kinds, upper),
    ...keeps(lower + 1, kinds.length),
  ]);
}

/** The map with the block at `where` and the empty lines before it moved to stand before the block at
 *  `to` and its empty lines, or at the page's end for its length. Null for a place that moves nothing. */
export function moveRowTo(map: MapContent, where: BlockAt, to: number): TextEdit | null {
  const kinds = kindsAt(map, where);
  if (kinds === null || kinds[where.at] === undefined || to < 0 || to > kinds.length) return null;
  const from = gapStart(kinds, where.at);
  const before = to === kinds.length ? to : gapStart(kinds, to);
  if (before >= from && before <= where.at + 1) return null;
  return reshapePage(map, where, 'moveBlock', [
    ...keeps(0, Math.min(from, before)),
    ...(before < from ? [...unitOf(kinds, where.at), ...keeps(before, from)] : []),
    ...(before > from ? [...keeps(where.at + 1, before), ...unitOf(kinds, where.at)] : []),
    ...keeps(Math.max(where.at + 1, before), kinds.length),
  ]);
}
