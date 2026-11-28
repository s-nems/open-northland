import {
  callbackClip,
  callbackView,
  type HypertextBlock,
  LANGUAGES,
  type Language,
  textReadingOrder,
} from '@open-northland/data';
import {
  type AssetId,
  type BriefingDocument,
  clipText,
  convertedPictureAsset,
  idNumber,
  type LayoutPage,
  MAX_LABEL_CHARS,
  type Page,
  type PageBlock,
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

/** A page of a converted map, which keeps the blocks it renders in each language. */
export type ConvertedPage = Extract<Page, { readonly converted: unknown }>;
type Voices = Readonly<Partial<Record<Language, AssetId>>>;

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
function withPage(briefing: BriefingDocument, id: PageId, next: Page | null): BriefingDocument {
  const pages = briefing.pages.flatMap((page) => (page.id !== id ? [page] : next === null ? [] : [next]));
  return { ...briefing, pages };
}

/** Two new texts of a scope's strings, the title's and the body's of one page; null once the text ids
 *  ran out. */
function pageTexts(strings: Parameters<typeof newTextId>[0]): readonly [TextId, TextId] | null {
  const title = newTextId(strings);
  const body = title === null ? null : freeId('t', [title]);
  return title === null || body === null ? null : [title, body];
}

/** The editor's one layout (MAP-FORMAT.md "Briefing document"): the title, the picture when set, the body,
 *  the voice when set. */
function layoutOf(title: TextId, body: TextId, picture: AssetId | undefined, voices: Voices): PageBlock[] {
  return [
    { kind: 'title', text: title },
    ...(picture === undefined ? [] : [{ kind: 'picture', asset: picture } as const]),
    { kind: 'body', text: body },
    ...(Object.keys(voices).length === 0 ? [] : [{ kind: 'voice', assets: voices } as const]),
  ];
}

/**
 * The map with a new page of the editor's layout at the end of scope `subMap`'s briefing, its title and
 * body new empty texts; null once the page or text ids ran out. It is labelled `label(n)` for the first
 * `n` from the scope's page count on that no page of the scope holds, so a label stays unique.
 */
export function addPage(
  map: MapContent,
  subMap: SubMapId | null,
  label: (n: number) => string,
): NewPage | null {
  const { briefing, strings } = scopeOf(map, subMap);
  const id = freeId(
    'pg',
    briefing.pages.map((page) => page.id),
  );
  const texts = pageTexts(strings);
  if (id === null || texts === null) return null;
  const [title, body] = texts;
  const page: LayoutPage = {
    id,
    label: freeLabel(briefing.pages, label),
    layout: layoutOf(title, body, undefined, {}),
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
        recordsSwap(subMap, strings, records),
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
 * refuses until the author fills it; its texts stay in the strings document, where nothing names them.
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
 * `language`, its ends trimmed and its line ends plain; an empty value leaves the paragraph in place
 * without text. Every other block, language and recording of the page keeps its object, so the page
 * keeps its layout, pictures, map views and colours. A value with an empty line inside is refused: one
 * paragraph is one block. Null where the page holds no paragraph there, as when it went meanwhile.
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
  if (blocks === undefined || held?.kind !== 'text') return null;
  const { briefing } = scope;
  const text = value.replace(LINE_END, '\n').trim();
  if (EMPTY_LINE_WITHIN.test(text)) return 'emptyLine';
  const written = blocks.map((each, at) => (at === block ? { ...held, text } : each));
  const next =
    text === held.text
      ? briefing
      : withPage(briefing, id, { ...page, converted: { ...page.converted, [language]: written } });
  return {
    step: textStep(language === map.meta.language ? 'pageText' : 'translation'),
    subMap,
    swaps: [{ document: 'briefing', subMap, base: briefing, next, parts: TEXT_PARTS }],
    clipped: false,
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
  const copied = blocks.map((block) => (block.kind === 'text' ? { ...block, text: '' } : block));
  const converted: Partial<Record<Language, HypertextBlock[]>> = {};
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
      block.kind === 'text' && (held === undefined || block.text === '')
        ? [{ page: page.id, block: at, absent: held === undefined }]
        : [],
    );
  });
}

/** What a converted page holds that the editor's layout has no place for, counted. A count over the
 *  page's text is the one of the language that loses most. */
export interface ConvertedLosses {
  /** Views of the map and figures of its people the page draws. */
  readonly views: number;
  /** Times the page moves the main view to a place or a group as it is read. */
  readonly moves: number;
  /** Pictures shown after the one that stays, a picture shown again counted again. */
  readonly pictures: number;
  /** Recordings after each language's first. */
  readonly recordings: number;
  /** Headings after the first, which read on as plain text. */
  readonly headings: number;
  /** The lines of a title set in several, which the layout joins into one; 0 for a title of one line. */
  readonly titleLines: number;
  /** Paragraphs set in a colour of their own. */
  readonly coloured: number;
  readonly centred: number;
  readonly justified: number;
  /** Paragraphs set to the right. */
  readonly right: number;
  /** Paragraphs that open another page. */
  readonly links: number;
}

/** What {@link replaceConvertedPage} makes of a page: what the editor's layout keeps of it and what
 *  it takes. */
export interface ConvertedReplacement {
  readonly keeps: {
    readonly title: boolean;
    readonly text: boolean;
    readonly picture: boolean;
    readonly recording: boolean;
  };
  readonly loses: ConvertedLosses;
}

const count = <Item>(items: readonly Item[], is: (item: Item) => boolean): number => items.filter(is).length;

export function convertedReplacement(page: ConvertedPage): ConvertedReplacement {
  const read = LANGUAGES.flatMap((language) => {
    const blocks = page.converted[language];
    return blocks === undefined ? [] : [{ language, blocks, kept: readConverted(blocks) }];
  });
  const picture = read.find(({ kept }) => kept.picture !== undefined)?.kept.picture;
  const loses = {
    views: 0,
    moves: 0,
    pictures: 0,
    recordings: 0,
    headings: 0,
    titleLines: 0,
    coloured: 0,
    centred: 0,
    justified: 0,
    right: 0,
    links: 0,
  };
  const most = (key: keyof ConvertedLosses, held: number): void => {
    loses[key] = Math.max(loses[key], held);
  };
  let recording = false;
  for (const { language, blocks, kept } of read) {
    const paragraphs = blocks.filter((block) => block.kind === 'text');
    const headings = count(paragraphs, (block) => block.style === 'title' && block.text.trim() !== '');
    const pictures = count(blocks, (block) => block.kind === 'picture');
    most('views', blocks.flatMap((block) => (block.kind === 'icons' ? block.icons : [])).length);
    most(
      'moves',
      count(blocks, (block) => block.kind === 'callback' && callbackView(block.args) !== null),
    );
    most('pictures', pictures - (kept.picture !== undefined && kept.picture === picture ? 1 : 0));
    most('headings', Math.max(0, headings - 1));
    const title = paragraphs.find((block) => block.style === 'title' && block.text.trim() !== '');
    const lines = count(title?.text.split('\n') ?? [], (line) => line.trim() !== '');
    most('titleLines', lines > 1 ? lines : 0);
    most(
      'coloured',
      count(paragraphs, (block) => block.color !== undefined),
    );
    most(
      'centred',
      count(paragraphs, (block) => block.align === 'center'),
    );
    most(
      'justified',
      count(paragraphs, (block) => block.align === 'justify'),
    );
    most(
      'right',
      count(paragraphs, (block) => block.align === 'right'),
    );
    most(
      'links',
      count(paragraphs, (block) => block.link !== undefined),
    );
    const clips = page.voices?.[language] ?? {};
    const stays = kept.clip !== undefined && clips[String(kept.clip)] !== undefined;
    recording ||= stays;
    loses.recordings += Object.keys(clips).length - (stays ? 1 : 0);
  }
  // A language that renders no block may still hold clips, which go with the page's own layout.
  for (const [language, clips] of Object.entries(page.voices ?? {})) {
    if (!read.some((each) => each.language === language)) loses.recordings += Object.keys(clips).length;
  }
  return {
    keeps: {
      title: read.some(({ kept }) => kept.title !== ''),
      text: read.some(({ kept }) => kept.body !== ''),
      picture: picture !== undefined,
      recording,
    },
    loses,
  };
}

/** What one language of a converted page keeps in the editor's layout. */
interface ConvertedReading {
  /** The first title paragraph's lines joined into one. */
  readonly title: string;
  /** Every other paragraph, a line apart, or as many empty lines apart as the page set between them. */
  readonly body: string;
  readonly picture: AssetId | undefined;
  /** The clip of its first voice callback. */
  readonly clip: number | undefined;
}

function readConverted(blocks: readonly HypertextBlock[]): ConvertedReading {
  let title: string | null = null;
  let body = '';
  let blanks = 0;
  let picture: AssetId | undefined;
  let clip: number | undefined;
  for (const block of blocks) {
    switch (block.kind) {
      case 'text': {
        const lines = block.text.split('\n').map((line) => line.trim());
        if (block.style === 'title' && title === null && lines.some((line) => line !== '')) {
          title = lines.filter((line) => line !== '').join(' ');
          break;
        }
        body = body === '' ? block.text : `${body}${'\n'.repeat(blanks + 1)}${block.text}`;
        blanks = 0;
        break;
      }
      case 'blank':
        blanks += block.lines;
        break;
      case 'picture':
        picture ??= convertedPictureAsset(block.file).id;
        break;
      case 'callback':
        clip ??= callbackClip(block.args) ?? undefined;
        break;
      case 'icons':
        break;
    }
  }
  return { title: title ?? '', body: body.trim(), picture, clip };
}

/**
 * The map with converted page `id` of scope `subMap` made a page of the editor's layout, under its own
 * label: its title and text in each language it renders become two new texts, its first picture and
 * each language's first recording stay; null once the text ids ran out. What the layout holds no place
 * for goes: further pictures and recordings, views of the map, colours and alignment.
 */
export function replaceConvertedPage(map: MapContent, subMap: SubMapId | null, id: PageId): TextEdit | null {
  const { briefing, strings } = scopeOf(map, subMap);
  const page = pageOf(briefing, id);
  if (!('converted' in page)) throw new Error(`texts: page ${id} is no converted page`);
  const converted: ConvertedPage = page;
  const titleWords: Partial<Record<Language, string>> = {};
  const bodyWords: Partial<Record<Language, string>> = {};
  const voices: Partial<Record<Language, AssetId>> = {};
  let picture: AssetId | undefined;
  for (const language of LANGUAGES) {
    const blocks = converted.converted[language];
    if (blocks === undefined) continue;
    const read = readConverted(blocks);
    if (read.title !== '') titleWords[language] = read.title;
    if (read.body !== '') bodyWords[language] = read.body;
    picture ??= read.picture;
    const recording = read.clip === undefined ? undefined : converted.voices?.[language]?.[String(read.clip)];
    if (recording !== undefined) voices[language] = recording;
  }
  const texts = pageTexts(strings);
  if (texts === null) return null;
  const [title, body] = texts;
  const made: LayoutPage = { id, label: page.label, layout: layoutOf(title, body, picture, voices) };
  const records = new Map<TextId, RecordChange>([
    [title, { before: undefined, after: titleWords }],
    [body, { before: undefined, after: bodyWords }],
  ]);
  return {
    step: textStep('replacePage'),
    subMap,
    swaps: [
      recordsSwap(subMap, strings, records),
      {
        document: 'briefing',
        subMap,
        base: briefing,
        next: withPage(briefing, id, made),
        parts: BRIEFING_PARTS,
      },
    ],
    clipped: false,
  };
}

/** The picture an editor page shows and the recording it plays in each language: its first picture
 *  block and its first voice block, wherever they stand; none for a converted page. */
export function pageFiles(page: Page): { readonly picture: AssetId | undefined; readonly voices: Voices } {
  const layout = 'layout' in page ? page.layout : [];
  const picture = layout.find((block) => block.kind === 'picture');
  const voice = layout.find((block) => block.kind === 'voice');
  return {
    picture: picture?.kind === 'picture' ? picture.asset : undefined,
    voices: voice?.kind === 'voice' ? voice.assets : {},
  };
}

/**
 * The map with editor page `id` of scope `subMap` showing `picture`, one of the map's pictures, or none
 * for null: its first picture block takes the picture or leaves, and a page without one takes it after
 * its first title. Every other block stays. The step names the picture `name`. Null when the scope holds
 * no editor page `id`, as when it went while a file for it converted.
 */
export function setPagePicture(
  map: MapContent,
  subMap: SubMapId | null,
  id: PageId,
  picture: AssetId | null,
  name: string,
): TextEdit | null {
  return relaid(map, subMap, id, textStep('pagePicture', { name }), (layout) => {
    const at = layout.findIndex((block) => block.kind === 'picture');
    const held = layout[at];
    if (held?.kind === 'picture' && held.asset === picture) return layout;
    const block: PageBlock[] = picture === null ? [] : [{ kind: 'picture', asset: picture }];
    if (at >= 0) return [...layout.slice(0, at), ...block, ...layout.slice(at + 1)];
    const after = layout.findIndex((each) => each.kind === 'title') + 1;
    return block.length === 0 ? layout : [...layout.slice(0, after), ...block, ...layout.slice(after)];
  });
}

/**
 * The map with editor page `id` of scope `subMap` playing `voice`, one of the map's recordings, in
 * `language`, or no recording there for null: its first voice block takes the recording and leaves
 * when it holds none, and a page without one takes a voice block at its end. Every other block stays,
 * as {@link setPagePicture} keeps them.
 */
export function setPageVoice(
  map: MapContent,
  subMap: SubMapId | null,
  id: PageId,
  language: Language,
  voice: AssetId | null,
  name: string,
): TextEdit | null {
  return relaid(map, subMap, id, textStep('pageVoice', { name }), (layout) => {
    const at = layout.findIndex((block) => block.kind === 'voice');
    const held = layout[at];
    const voices = held?.kind === 'voice' ? held.assets : {};
    const assets = withVoice(voices, language, voice);
    if (assets === voices) return layout;
    const block: PageBlock[] = Object.keys(assets).length === 0 ? [] : [{ kind: 'voice', assets }];
    if (at >= 0) return [...layout.slice(0, at), ...block, ...layout.slice(at + 1)];
    return [...layout, ...block];
  });
}

/** `voices` with `voice` in `language`, the languages in registry order, or without it for null;
 *  `voices` itself when that changes nothing. */
function withVoice(voices: Voices, language: Language, voice: AssetId | null): Voices {
  if ((voices[language] ?? null) === voice) return voices;
  const next: Partial<Record<Language, AssetId>> = {};
  for (const each of LANGUAGES) {
    const kept = each === language ? voice : voices[each];
    if (kept !== undefined && kept !== null) next[each] = kept;
  }
  return next;
}

/** The edit that writes editor page `id` of scope `subMap` with the blocks `change` makes of its
 *  layout, which hands back the same blocks to keep the briefing; null without such a page. */
function relaid(
  map: MapContent,
  subMap: SubMapId | null,
  id: PageId,
  step: TextEdit['step'],
  change: (layout: readonly PageBlock[]) => readonly PageBlock[],
): TextEdit | null {
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  const page = scope?.briefing.pages.find((each) => each.id === id);
  if (scope === undefined || page === undefined || !('layout' in page)) return null;
  const { briefing } = scope;
  const layout = change(page.layout);
  const next = layout === page.layout ? briefing : withPage(briefing, id, { ...page, layout: [...layout] });
  return {
    step,
    subMap,
    swaps: [{ document: 'briefing', subMap, base: briefing, next, parts: BRIEFING_PARTS }],
    clipped: false,
  };
}
