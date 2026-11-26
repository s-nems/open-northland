import { callbackClip, type HypertextBlock, LANGUAGES, type Language } from '@open-northland/data';
import {
  type AssetId,
  type BriefingDocument,
  clipText,
  convertedPictureAsset,
  type LayoutPage,
  MAX_LABEL_CHARS,
  type Page,
  type PageBlock,
  type PageId,
  type SubMapId,
  type TextId,
  uniqueLabel,
} from '@open-northland/data/map-format';
import type { RecordChange } from '../history/index.js';
import { type MapContent, nextId, scopeOf } from '../model/index.js';
import { clearPage } from '../rules/script/delete.js';
import { type TextEdit, textStep } from './edit.js';
import { BRIEFING_PARTS, newTextId, recordsSwap, TEXT_PARTS } from './records.js';

type ConvertedPage = Extract<Page, { readonly converted: unknown }>;
type TextBlock = Extract<PageBlock, { readonly kind: 'title' | 'body' }>;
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

/** Two new texts of a scope's strings, the title's and the body's of one page. */
function pageTexts(strings: Parameters<typeof newTextId>[0]): readonly [TextId, TextId] {
  const title = newTextId(strings);
  return [title, nextId('t', [title])];
}

/** What the editor's one layout holds of a page: its first title and body, its first picture and the
 *  recordings of its first voice block. */
interface Layout {
  readonly title: TextBlock | undefined;
  readonly body: TextBlock | undefined;
  readonly picture: AssetId | undefined;
  readonly voices: Voices;
}

const textBlock = (kind: TextBlock['kind'], text: TextId): TextBlock => ({ kind, text });

/** The editor's one layout (FORMAT.md "Briefing document"): the title, the picture when set, the body,
 *  the voice when set. */
function layoutOf({ title, picture, body, voices }: Layout): PageBlock[] {
  return [
    ...(title === undefined ? [] : [title]),
    ...(picture === undefined ? [] : [{ kind: 'picture', asset: picture } as const]),
    ...(body === undefined ? [] : [body]),
    ...(Object.keys(voices).length === 0 ? [] : [{ kind: 'voice', assets: voices } as const]),
  ];
}

/** What `page`'s blocks, in whatever order they stand, give the editor's one layout. */
function readLayout(page: LayoutPage): Layout {
  let title: TextBlock | undefined;
  let body: TextBlock | undefined;
  let picture: AssetId | undefined;
  let voices: Voices | undefined;
  for (const block of page.layout) {
    if (block.kind === 'title') title ??= block;
    else if (block.kind === 'body') body ??= block;
    else if (block.kind === 'picture') picture ??= block.asset;
    else if (block.kind === 'voice') voices ??= block.assets;
  }
  return { title, body, picture, voices: voices ?? {} };
}

/**
 * The map with a new page of the editor's layout at the end of scope `subMap`'s briefing, its title and
 * body new empty texts. It is labelled `label(n)` for the first `n` from the scope's page count on that
 * no page of the scope holds, so a label stays unique.
 */
export function addPage(map: MapContent, subMap: SubMapId | null, label: (n: number) => string): NewPage {
  const { briefing, strings } = scopeOf(map, subMap);
  const taken = new Set(briefing.pages.map((page) => page.label));
  let n = briefing.pages.length + 1;
  while (taken.has(label(n))) n++;
  const id = nextId(
    'pg',
    briefing.pages.map((page) => page.id),
  );
  const [title, body] = pageTexts(strings);
  const layout = layoutOf({
    title: textBlock('title', title),
    body: textBlock('body', body),
    picture: undefined,
    voices: {},
  });
  const page: LayoutPage = { id, label: label(n), layout };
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
        picture ??= convertedPictureAsset(block.file);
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
 * each language's first recording stay. What the layout holds no place for goes: further pictures and
 * recordings, views of the map, colours and alignment.
 */
export function replaceConvertedPage(map: MapContent, subMap: SubMapId | null, id: PageId): TextEdit {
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
  const [title, body] = pageTexts(strings);
  const layout = layoutOf({
    title: textBlock('title', title),
    body: textBlock('body', body),
    picture,
    voices,
  });
  const made: LayoutPage = { id, label: page.label, layout };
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

/** The picture an editor page shows and the recording it plays in each language, as the editor's one
 *  layout reads them; none for a converted page. */
export function pageFiles(page: Page): { readonly picture: AssetId | undefined; readonly voices: Voices } {
  if (!('layout' in page)) return { picture: undefined, voices: {} };
  const { picture, voices } = readLayout(page);
  return { picture, voices };
}

/**
 * The map with editor page `id` of scope `subMap` showing `picture`, one of the map's pictures, or none
 * for null, written in the editor's one layout; the step names the picture `name`. Null when the scope
 * holds no editor page `id`, as when it went while a file for it converted.
 */
export function setPagePicture(
  map: MapContent,
  subMap: SubMapId | null,
  id: PageId,
  picture: AssetId | null,
  name: string,
): TextEdit | null {
  return relaid(map, subMap, id, textStep('pagePicture', { name }), (layout) => ({
    ...layout,
    picture: picture ?? undefined,
  }));
}

/**
 * The map with editor page `id` of scope `subMap` playing `voice`, one of the map's recordings, in
 * `language`, or no recording there for null, written as {@link setPagePicture} writes; a page left
 * with no recording loses its voice block.
 */
export function setPageVoice(
  map: MapContent,
  subMap: SubMapId | null,
  id: PageId,
  language: Language,
  voice: AssetId | null,
  name: string,
): TextEdit | null {
  return relaid(map, subMap, id, textStep('pageVoice', { name }), (layout) => ({
    ...layout,
    voices: withVoice(layout.voices, language, voice),
  }));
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

/** The edit that writes editor page `id` of scope `subMap` as `change` makes its layout, or keeps the
 *  briefing when the picture and the recordings stay; null without such a page. */
function relaid(
  map: MapContent,
  subMap: SubMapId | null,
  id: PageId,
  step: TextEdit['step'],
  change: (layout: Layout) => Layout,
): TextEdit | null {
  const scope = subMap === null ? map.main : map.subMaps.get(subMap);
  const page = scope?.briefing.pages.find((each) => each.id === id);
  if (scope === undefined || page === undefined || !('layout' in page)) return null;
  const { briefing } = scope;
  const held = readLayout(page);
  const wanted = change(held);
  const kept = wanted.picture === held.picture && wanted.voices === held.voices;
  const next = kept ? briefing : withPage(briefing, id, { ...page, layout: layoutOf(wanted) });
  return {
    step,
    subMap,
    swaps: [{ document: 'briefing', subMap, base: briefing, next, parts: BRIEFING_PARTS }],
    clipped: false,
  };
}
