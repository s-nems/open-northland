import { LANGUAGES, type Language, textReadingOrder } from '@open-northland/data';
import {
  type BriefingDocument,
  type ConvertedBlock,
  type ConvertedPage,
  clipText,
  idNumber,
  type LayoutPage,
  MAX_LABEL_CHARS,
  MAX_TEXT_CHARS,
  type Page,
  type PageId,
  type SubMapId,
  type TextId,
  uniqueLabel,
  untitledPageLabel,
} from '@open-northland/data/map-format';
import type { RecordChange } from '../history/index.js';
import { freeId, freeLabel, type MapContent, scopeOf } from '../model/index.js';
import { clearPage } from '../rules/script/delete.js';
import { type TextEdit, textStep } from './edit.js';
import { BRIEFING_PARTS, newTextId, recordsSwap, TEXT_PARTS } from './records.js';

export type { ConvertedPage };

/** A page the editor made, and the edit that adds it. */
export interface NewPage {
  readonly edit: TextEdit;
  readonly page: PageId;
}

function pageOf(briefing: BriefingDocument, id: PageId): Page {
  const page = briefing.pages.find((each) => each.id === id);
  if (page === undefined) throw new Error(`texts: the briefing has no page ${id}`);
  return page;
}

/** `briefing` with page `id` replaced by `next`, or without it for null. */
export function withPage(briefing: BriefingDocument, id: PageId, next: Page | null): BriefingDocument {
  const pages = briefing.pages.flatMap((page) => (page.id !== id ? [page] : next === null ? [] : [next]));
  return { ...briefing, pages };
}

/** Two new texts of a scope's texts document, the title's and the body's of one page; null once the text ids
 *  ran out. */
function pageTexts(document: Parameters<typeof newTextId>[0]): readonly [TextId, TextId] | null {
  const title = newTextId(document);
  const body = title === null ? null : freeId('t', [title]);
  return title === null || body === null ? null : [title, body];
}

/**
 * The map with a new page at the end of scope `subMap`'s briefing, a heading and a paragraph whose texts
 * are new and empty; null once the page or text ids ran out. It is labelled `label(n)` for the first
 * `n` from the scope's page count on that no page of the scope holds, so a label stays unique.
 */
export function addPage(
  map: MapContent,
  subMap: SubMapId | null,
  label: (n: number) => string,
): NewPage | null {
  const { briefing, texts: document } = scopeOf(map, subMap);
  const id = freeId(
    'pg',
    briefing.pages.map((page) => page.id),
  );
  const texts = pageTexts(document);
  if (id === null || texts === null) return null;
  const [title, body] = texts;
  const page: LayoutPage = {
    id,
    label: freeLabel(briefing.pages, label),
    layout: [
      { kind: 'title', text: title },
      { kind: 'body', text: body },
    ],
  };
  const records = new Map<TextId, RecordChange>([
    [title, { before: undefined, after: {} }],
    [body, { before: undefined, after: {} }],
  ]);
  const next: BriefingDocument = { ...briefing, pages: [...briefing.pages, page] };
  return {
    page: id,
    edit: {
      step: textStep('newPage'),
      subMap,
      swaps: [
        recordsSwap(subMap, document, records),
        { document: 'briefing', subMap, base: briefing, next, parts: TEXT_PARTS },
      ],
      clipped: false,
    },
  };
}

/**
 * The map with page `id` of scope `subMap` labelled `wanted`, trimmed, cut to the format's length and
 * made unique among the scope's other pages with ` (2)`, ` (3)`. An empty label keeps the page's own.
 * A rule names a page by its id, so every rule that shows the page keeps showing it.
 */
export function renamePage(map: MapContent, subMap: SubMapId | null, id: PageId, wanted: string): TextEdit {
  const { briefing } = scopeOf(map, subMap);
  const page = pageOf(briefing, id);
  const trimmed = wanted.trim();
  const fitted = clipText(trimmed, MAX_LABEL_CHARS);
  const others = new Set(briefing.pages.filter((each) => each.id !== id).map((each) => each.label));
  const label = fitted === '' ? page.label : uniqueLabel(fitted, others);
  const next = label === page.label ? briefing : withPage(briefing, id, { ...page, label });
  return {
    step: textStep('pageLabel'),
    subMap,
    swaps: [{ document: 'briefing', subMap, base: briefing, next, parts: TEXT_PARTS }],
    clipped: fitted !== trimmed,
  };
}

/**
 * The map without page `id` of scope `subMap`. Every rule field that shows it is emptied, which the game
 * refuses until the author fills it; its texts stay in the texts document, where nothing names them.
 */
export function deletePage(map: MapContent, subMap: SubMapId | null, id: PageId): TextEdit {
  const { briefing, script } = scopeOf(map, subMap);
  pageOf(briefing, id);
  const cleared = clearPage(script, id);
  return {
    step: textStep('deletePage'),
    subMap,
    swaps: [
      {
        document: 'briefing',
        subMap,
        base: briefing,
        next: withPage(briefing, id, null),
        parts: BRIEFING_PARTS,
      },
      { document: 'script', subMap, base: script, next: cleared.script, parts: cleared.parts },
    ],
    clipped: false,
  };
}

/** A label's ` (2)`, ` (3)` that tells it from an equal one, as `uniqueLabel` writes it. */
const REPEAT_SUFFIX = / \(\d+\)$/u;

/**
 * Whether the label of `page` is one the conversion made up: the number of a page that shows no title,
 * or a title another page of `briefing` holds too, told apart by ` (2)`, ` (3)`. Such a label says
 * little, so the editor shows where the page is used beside it.
 */
export function hasMadeUpLabel(briefing: BriefingDocument, page: Page): boolean {
  if (!('converted' in page)) return false;
  if (page.label === untitledPageLabel(idNumber(page.id))) return true;
  const repeat = REPEAT_SUFFIX.exec(page.label);
  if (repeat === null) return false;
  const first = page.label.slice(0, repeat.index);
  // A title too long for a label with its number was cut to make room for it.
  const cut = page.label.length === MAX_LABEL_CHARS;
  return briefing.pages.some(
    (each) => each.id !== page.id && (each.label === first || (cut && each.label.startsWith(first))),
  );
}

/** The line ends a field or a pasted text may hold, which a page stores as `\n`. */
const LINE_END = /\r\n?/gu;
/** A line that holds no more than spaces between two lines of a text. */
const EMPTY_LINE_WITHIN = /\n[^\S\n]*\n/u;

/** Why a paragraph of a converted page does not take a text: it holds an empty line, which would
 *  read as two paragraphs while the page holds one block. */
export type ParagraphRefusal = 'emptyLine';

/**
 * The map with the paragraph at `block` of converted page `id` of scope `subMap` reading `value` in
 * `language`, its ends trimmed, its line ends plain and cut to the format's longest text; an empty
 * value leaves the paragraph in place without text. Every other block, language and recording of the
 * page keeps its object, so the page keeps its layout, pictures, map views and colours. A value with an
 * empty line inside is refused: one paragraph is one block. Null where the page holds no paragraph there, as when it went meanwhile.
 */
export function setConvertedText(
  map: MapContent,
  subMap: SubMapId | null,
  id: PageId,
  language: Language,
  block: number,
  value: string,
): TextEdit | ParagraphRefusal | null {
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  const page = scope?.briefing.pages.find((each) => each.id === id);
  if (scope === undefined || page === undefined || !('converted' in page)) return null;
  const blocks = page.converted[language];
  const held = blocks?.[block];
  if (blocks === undefined || held?.kind !== 'paragraph') return null;
  const { briefing } = scope;
  const typed = value.replace(LINE_END, '\n').trim();
  if (EMPTY_LINE_WITHIN.test(typed)) return 'emptyLine';
  const words = clipText(typed, MAX_TEXT_CHARS);
  const written = blocks.map((each, at) => (at === block ? { ...held, words } : each));
  const next =
    words === held.words
      ? briefing
      : withPage(briefing, id, { ...page, converted: { ...page.converted, [language]: written } });
  return {
    step: textStep(language === map.meta.language ? 'pageText' : 'translation'),
    subMap,
    swaps: [{ document: 'briefing', subMap, base: briefing, next, parts: TEXT_PARTS }],
    clipped: words !== typed,
  };
}

/**
 * The map with converted page `id` of scope `subMap` holding `language`, which it lacks, as a copy of
 * its blocks in `from` whose paragraphs hold no text yet: the layout, pictures, views of the map, moves
 * of the main view and the places of its recordings stay, so the author translates paragraph by
 * paragraph. The language plays no recording until the map holds one for it. The step names the
 * language `name`. Null where the page holds `language` already or holds no `from`.
 */
export function startPageTranslation(
  map: MapContent,
  subMap: SubMapId | null,
  id: PageId,
  language: Language,
  from: Language,
  name: string,
): TextEdit | null {
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  const page = scope?.briefing.pages.find((each) => each.id === id);
  if (scope === undefined || page === undefined || !('converted' in page)) return null;
  const blocks = page.converted[from];
  if (blocks === undefined || page.converted[language] !== undefined) return null;
  const copied = blocks.map((block): ConvertedBlock => {
    if (block.kind === 'paragraph') return { ...block, words: '' };
    // A language plays no recording until the map holds one for it.
    return block.kind === 'voice' ? { kind: 'voice' } : block;
  });
  const converted: Partial<Record<Language, ConvertedBlock[]>> = {};
  for (const each of LANGUAGES) {
    const held = each === language ? copied : page.converted[each];
    if (held !== undefined) converted[each] = held;
  }
  const { briefing } = scope;
  return {
    step: textStep('startTranslation', { language: name }),
    subMap,
    swaps: [
      {
        document: 'briefing',
        subMap,
        base: briefing,
        next: withPage(briefing, id, { ...page, converted }),
        parts: BRIEFING_PARTS,
      },
    ],
    clipped: false,
  };
}

/** A paragraph of a converted page a reader of some language does not read in that language. */
export interface MissingParagraph {
  readonly page: PageId;
  /** The paragraph's block in the language, or for a page that lacks the language its block in the
   *  language the reader gets instead. */
  readonly block: number;
  /** The page holds no blocks in the language. */
  readonly absent: boolean;
}

/**
 * The paragraphs of the converted pages of `briefing` a reader of `language` does not read in it, in
 * page order: those a page holds in it without text, where the book shows nothing, and every
 * paragraph of a page that lacks the language, which the reader gets in another one. A translation
 * started from that one's layout holds as many empty paragraphs, so the count stays as the author
 * begins. A page no language holds has none.
 */
export function missingParagraphs(briefing: BriefingDocument, language: Language): MissingParagraph[] {
  return briefing.pages.flatMap((page) => {
    if (!('converted' in page)) return [];
    const held = page.converted[language];
    const from = textReadingOrder(language).find((each) => (page.converted[each]?.length ?? 0) > 0);
    const blocks = held ?? (from === undefined ? [] : (page.converted[from] ?? []));
    return blocks.flatMap((block, at) =>
      block.kind === 'paragraph' && (held === undefined || block.words === '')
        ? [{ page: page.id, block: at, absent: held === undefined }]
        : [],
    );
  });
}
