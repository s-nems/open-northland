import { briefingVoiceKey, callbackVoice, type HypertextBlock, type Language } from '@open-northland/data';
import {
  type AssetId,
  lowerPage,
  type Page,
  type PageSources,
  type StringsDocument,
} from '@open-northland/data/map-format';
import { type MapContent, scopeOf } from '@open-northland/editor/model';
import { type MissionPage, pageText } from '../../../../../game/map/mission-brief.js';
import { localizedMapText } from '../../../../../game/map/strings.js';
import { centresProse, pageSegments } from '../../../../../hud/dom/mission-book/page-segments.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import type { FileMedia } from '../files/media.js';
import type { BlockTarget } from './block-rows.js';
import type { PageBookView } from './book.js';
import { type PageRow, pageTextIds } from './rows.js';

const EMPTY_PAGE: MissionPage = { title: '', blocks: [], lang: null };

/** What a text field of a page reads while the author types, which the book shows before it is
 *  written. */
export interface TypedText {
  /** The page's key. */
  readonly page: string;
  readonly target: BlockTarget;
  readonly language: Language;
  readonly text: string;
}

export interface BookViewContext {
  readonly model: MapContent;
  readonly words: EditorMessages['texts'];
  readonly names: Readonly<Record<Language, string>>;
  readonly media: FileMedia;
  /** The URL of a page's picture file, null where the session holds no such picture. */
  readonly pictureUrl: (file: string) => string | null;
  /** The clips the scope's editor pages speak and the recording each clip plays. */
  readonly voicing: {
    readonly clips: PageSources['clips'];
    readonly recordings: ReadonlyMap<string, AssetId>;
  };
  /** The required language, the second one, and the one the book reads. */
  readonly languages: { readonly main: Language; readonly beside: Language | null; readonly shown: Language };
  /** What is typed into a field of the page, not written yet. */
  readonly typed: TypedText | null;
}

/** `strings` with an editor page's text being typed as typed. */
function typedStrings(strings: StringsDocument, typed: TypedText | null): StringsDocument {
  if (typed === null || typed.target.kind !== 'record') return strings;
  const { text } = typed.target;
  return {
    ...strings,
    texts: { ...strings.texts, [text]: { ...strings.texts[text], [typed.language]: typed.text } },
  };
}

/** `blocks` with a converted page's paragraph being typed as typed, where the book reads `lang`. */
function typedBlocks(
  blocks: readonly HypertextBlock[],
  lang: Language | null,
  typed: TypedText | null,
): readonly HypertextBlock[] {
  if (typed === null || typed.target.kind !== 'converted' || typed.language !== lang) return blocks;
  const cell = typed.target.cells[typed.language];
  return blocks.map((block, at) =>
    at === cell && block.kind === 'text' ? { ...block, text: typed.text } : block,
  );
}

/**
 * Page `row` in the preview's book as the game draws it in the shown language, a text being typed as
 * typed, with what the book shows otherwise than the game will over it and what else to say under it.
 */
export function pageBookView(row: PageRow, context: BookViewContext): PageBookView {
  const { model, words, names, media, voicing } = context;
  const own = words.pages;
  const { main, beside, shown } = context.languages;
  const scope = scopeOf(model, row.subMap);
  const strings = typedStrings(scope.strings, context.typed);
  const stored = pageText(row.page, { strings, assets: model.meta.assets, clips: voicing.clips }, shown);
  const read =
    stored === null ? null : { ...stored, blocks: typedBlocks(stored.blocks, stored.lang, context.typed) };
  const blocks = read?.blocks ?? [];
  const spoken = blocks.flatMap((block) => {
    const voice = block.kind === 'callback' ? callbackVoice(read?.lang ?? null, block.args) : null;
    const asset = voice === null ? undefined : voicing.recordings.get(briefingVoiceKey(voice));
    return asset === undefined ? [] : [asset];
  });
  const voiceMissing = spoken.some((asset) => media.url(asset) === null);
  const pictureMissing = blocks.some(
    (block) => block.kind === 'picture' && context.pictureUrl(block.file) === null,
  );
  const texted = blocks.some((block) => block.kind === 'text' && block.style === 'body');
  // A text written in some language of the map but not the one shown reads in another, as for a player.
  const fallsBack = pageTextIds(row.page).some((id) => {
    const held = scope.strings.texts[id];
    return held !== undefined && Object.keys(held).length > 0 && held[shown] === undefined;
  });
  const shownIn = read?.lang ?? main;
  const gaps = [
    ...(row.made && !texted ? [own.emptyText] : []),
    ...(fallsBack && shownIn !== shown
      ? [
          formatMessage(own.fallbackShown, {
            missing: words.inLanguage[shown],
            shown: words.inLanguage[shownIn],
          }),
        ]
      : []),
    // The book sets a page's prose flush left once most of it is centred, whatever the author set.
    ...(row.made && centresProse(blocks) ? [own.centredLeft] : []),
    ...(pictureMissing ? [own.pictureMissing] : []),
    ...(voiceMissing ? [own.voiceMissing] : []),
  ];
  // A page that speaks in some language says whether it speaks in the one it reads in.
  const voicedSomewhere =
    'layout' in row.page
      ? row.page.layout.some((block) => block.kind === 'voice')
      : Object.keys(row.page.voices ?? {}).length > 0;
  const inLanguage = words.inLanguage[shownIn];
  const voiceLine =
    spoken.length > 0
      ? voiceMissing
        ? []
        : [formatMessage(own.voiceShown, { inLanguage })]
      : voicedSomewhere
        ? [formatMessage(own.voiceSilent, { inLanguage })]
        : [];
  // The book draws no view of the map, so a page that shows one reads otherwise than here.
  const viewed = blocks.some((block) => block.kind === 'icons');
  const notes = [...(row.made ? [own.previewNote] : viewed ? [own.convertedPreview] : []), ...voiceLine];
  return {
    key: row.key,
    mission: localizedMapText(model.meta.title, shown) ?? '',
    page: read === null ? EMPTY_PAGE : { title: '', ...read },
    recordings: voicing.recordings,
    languages: {
      required: { language: main, name: names[main] },
      beside: beside === null ? null : { language: beside, name: names[beside] },
      shown,
    },
    gaps,
    notes,
  };
}

/**
 * The block of `page` as the book reads it in `shown` that `target`'s block makes: of an editor page
 * the last one its first blocks render to, of a converted page `target`'s own in `shown`, which a
 * block of `lead` is where `shown` is `lead`. Null where the book reads no such block.
 */
export function bookBlock(
  page: Page,
  target: BlockTarget,
  sources: PageSources,
  shown: Language,
  lead: Language | null,
): number | null {
  if ('layout' in page) {
    if (target.at === null) return null;
    const prefix = { ...page, layout: page.layout.slice(0, target.at + 1) };
    return Math.max(0, lowerPage(prefix, sources, shown).blocks.length - 1);
  }
  if (target.kind === 'converted') return target.cells[shown] ?? null;
  return lead === shown ? target.at : null;
}

/** The first of `blocks`, a page as the book reads it, that the book sets as segment `segment`; null
 *  for a segment none sets. */
function renderedBlockOf(blocks: readonly HypertextBlock[], segment: number): number | null {
  const at = blocks.findIndex(
    (_, end) => pageSegments(blocks.slice(0, end + 1)).segments.length - 1 === segment,
  );
  return at < 0 ? null : at;
}

/**
 * The block of `page` that the book's segment `segment` shows, `read` the page as the book reads it:
 * an editor page's place among its blocks, the first whose blocks render past it, or a converted
 * page's place among its blocks in the language the book reads. Null for a segment no block sets.
 */
export function segmentBlock(
  page: Page,
  read: MissionPage,
  segment: number,
  sources: PageSources,
  shown: Language,
): number | null {
  const rendered = renderedBlockOf(read.blocks, segment);
  if (rendered === null || !('layout' in page)) return rendered;
  const at = page.layout.findIndex(
    (_, end) =>
      lowerPage({ ...page, layout: page.layout.slice(0, end + 1) }, sources, shown).blocks.length > rendered,
  );
  return at < 0 ? null : at;
}
