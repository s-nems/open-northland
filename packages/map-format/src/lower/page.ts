import type { AssetId, HypertextBlock, HypertextParagraph, HypertextPicture } from '@open-northland/data';
import {
  type BriefingViewTarget,
  briefingVoiceKey,
  LANGUAGES,
  type Language,
  textReadingOrder,
  viewCallback,
  voiceCallback,
} from '@open-northland/data';
import { type Asset, isPictureAsset } from '../assets.js';
import { MAX_LIST_ENTRIES } from '../bounded.js';
import { idNumber, type PageId, type TextId } from '../ids.js';
import type { Group } from '../script/document.js';
import {
  type BriefingDocument,
  bookPictureFile,
  type ConvertedBlock,
  type Page,
  viewIcon,
} from '../texts/briefing.js';
import type { TextsDocument } from '../texts/document.js';

/** A briefing page made in the editor: one layout, its texts in the texts document. */
export type LayoutPage = Extract<Page, { readonly layout: unknown }>;
/** A converted page: its blocks in each language it is written in. */
export type ConvertedPage = Extract<Page, { readonly converted: unknown }>;

/** The clips a briefing's voice blocks speak in the game, and the recording each plays. */
export interface BriefingVoices {
  /** The clip of each voice block of page `page` in block order: an editor page's for `language`
   *  null, a converted page's in `language`. */
  clips(page: PageId, language: Language | null): readonly number[];
  /** The recording each clip plays in each language, by `briefingVoiceKey`. */
  readonly recordings: ReadonlyMap<string, AssetId>;
}

/** A voice block of a converted page with no recording plays no clip a map holds, so the first clip
 *  number is the first above it. */
const SILENT_CLIPS = 0;

/**
 * The clip each voice block of `briefing` speaks, numbered from 1 in document order: one per
 * recording the converted pages play, which every block that plays it shares, and one for each other
 * voice block, a converted one without a recording or an editor page's, which plays its recording in
 * each language it holds one in.
 */
export function briefingVoices(briefing: Pick<BriefingDocument, 'pages'>): BriefingVoices {
  let last = SILENT_CLIPS;
  const byAsset = new Map<AssetId, number>();
  const clips = new Map<string, readonly number[]>();
  const recordings = new Map<string, AssetId>();
  const play = (lang: Language, clip: number, asset: AssetId): void => {
    recordings.set(briefingVoiceKey({ lang, id: clip }), asset);
  };
  for (const page of briefing.pages) {
    if ('layout' in page) {
      const numbered = page.layout.flatMap((block) => {
        if (block.kind !== 'voice') return [];
        const clip = ++last;
        for (const lang of LANGUAGES) {
          const asset = block.assets[lang];
          if (asset !== undefined) play(lang, clip, asset);
        }
        return [clip];
      });
      clips.set(clipsKey(page.id, null), numbered);
      continue;
    }
    for (const lang of LANGUAGES) {
      const blocks = page.converted[lang];
      if (blocks === undefined) continue;
      const numbered = blocks.flatMap((block) => {
        if (block.kind !== 'voice') return [];
        if (block.asset === undefined) return [++last];
        let clip = byAsset.get(block.asset);
        if (clip === undefined) {
          clip = ++last;
          byAsset.set(block.asset, clip);
        }
        play(lang, clip, block.asset);
        return [clip];
      });
      clips.set(clipsKey(page.id, lang), numbered);
    }
  }
  return { clips: (page, language) => clips.get(clipsKey(page, language)) ?? [], recordings };
}

const clipsKey = (page: PageId, language: Language | null): string => `${page}/${language ?? ''}`;

/** What a page reads beside its blocks: its scope's texts, the map's assets, the clips `briefingVoices`
 *  gives its scope's voice blocks, and its scope's groups, which a view and a move name. */
export interface PageSources {
  readonly texts: TextsDocument | null;
  readonly assets: readonly Asset[];
  readonly voices: BriefingVoices;
  readonly groups: readonly Pick<Group, 'id' | 'kind'>[];
}

/**
 * What an editor page states a paragraph is, so the book reads nothing from its words: prose, the
 * author's signature, or a speaker's line under the speaker's name, empty for one the author left
 * unnamed. A converted page states nothing, and the book reads its paragraphs from their words.
 */
export type ParagraphRole =
  | { readonly role: 'prose' }
  | { readonly role: 'signature' }
  | { readonly role: 'speech'; readonly speaker: string };

/** A paragraph as the mission book reads it: a converted page's without a role, an editor page's with
 *  the one its block states. */
export type BookParagraph = HypertextParagraph & (ParagraphRole | { readonly role?: undefined });
/** A picture as the mission book draws it; a film block's is the film's poster, with the film asset it
 *  opens. */
type BookPicture = HypertextPicture & { readonly film?: AssetId };
export type BookBlock =
  | Exclude<HypertextBlock, HypertextParagraph | HypertextPicture>
  | BookParagraph
  | BookPicture;

/** A briefing page as the mission book reads it, and the language its text is shown in; null for a
 *  text written in the reader's own language. */
export interface PageText {
  readonly blocks: readonly BookBlock[];
  readonly lang: Language | null;
}

/** A line that holds no more than spaces separates paragraphs. */
const EMPTY_LINE = /^\s*$/u;
/** The most paragraphs a page's text holds, as many as a converted page holds blocks; validation
 *  refuses more and the book sets no more. */
export const MAX_PAGE_PARAGRAPHS = MAX_LIST_ENTRIES;

/** A paragraph of a page's text and the empty lines before it; the first has none. */
export interface PageParagraph {
  readonly text: string;
  readonly blanks: number;
}

/** The paragraphs of a page's text: its lines between empty ones, each with the empty lines before it. */
export function pageParagraphs(text: string): PageParagraph[] {
  const paragraphs: PageParagraph[] = [];
  let lines: string[] = [];
  let blanks = 0;
  const close = (): void => {
    if (lines.length === 0) return;
    paragraphs.push({ text: lines.join('\n').trim(), blanks: paragraphs.length === 0 ? 0 : blanks });
    lines = [];
    blanks = 0;
  };
  for (const line of text.split('\n')) {
    if (!EMPTY_LINE.test(line)) {
      lines.push(line);
      continue;
    }
    close();
    blanks += 1;
  }
  close();
  return paragraphs;
}

/** A text block's alignment and colour as a paragraph of the book carries them. */
type ParagraphSet = Pick<HypertextParagraph, 'align' | 'color'>;

function paragraphSet({ align, color }: ParagraphSet): ParagraphSet {
  return { ...(align === undefined ? {} : { align }), ...(color === undefined ? {} : { color }) };
}

/** Adds to `blocks` a body text's first {@link MAX_PAGE_PARAGRAPHS} paragraphs, each after the empty
 *  lines before it. */
function addBody(blocks: BookBlock[], text: string, set: ParagraphSet): void {
  for (const paragraph of pageParagraphs(text).slice(0, MAX_PAGE_PARAGRAPHS)) {
    if (paragraph.blanks > 0) blocks.push({ kind: 'blank', lines: paragraph.blanks });
    blocks.push({ kind: 'text', style: 'body', text: paragraph.text, ...set, role: 'prose' });
  }
}

/**
 * Editor page `page` rendered for a reader of `lang` (MAP-FORMAT.md "World build"): each text reads
 * along the reader's text order, a title and each paragraph of a body with its alignment and colour,
 * a signature and a spoken line as one paragraph each, the book told which; a picture by the asset
 * that holds it, a film by its poster with the film named beside it, each voice block a callback
 * speaking its clip of `sources.voices`, and each view a
 * centred row of one user icon, as the original pages hold them. The page reads
 * in the language its first paragraph is shown in, else its first title, else the reader's.
 */
export function lowerPage(
  page: LayoutPage,
  { texts, assets, voices, groups }: PageSources,
  lang: Language,
): PageText {
  const order = textReadingOrder(lang);
  const clips = voices.clips(page.id, null);
  const read = (id: TextId): { readonly text: string; readonly lang: Language } | null => {
    const words = texts?.texts[id];
    for (const code of order) {
      const text = words?.[code];
      if (text !== undefined && text.trim() !== '') return { text, lang: code };
    }
    return null;
  };
  const blocks: BookBlock[] = [];
  let titleLang: Language | null = null;
  let bodyLang: Language | null = null;
  let voice = 0;
  for (const block of page.layout) {
    switch (block.kind) {
      case 'title': {
        const found = read(block.text);
        if (found === null) break;
        titleLang ??= found.lang;
        blocks.push({ kind: 'text', style: 'title', text: found.text.trim(), ...paragraphSet(block) });
        break;
      }
      case 'body': {
        const found = read(block.text);
        if (found === null) break;
        bodyLang ??= found.lang;
        addBody(blocks, found.text, paragraphSet(block));
        break;
      }
      case 'signature':
      case 'speech': {
        const found = read(block.text);
        if (found === null) break;
        bodyLang ??= found.lang;
        const role: ParagraphRole =
          block.kind === 'signature'
            ? { role: 'signature' }
            : { role: 'speech', speaker: read(block.speaker)?.text.trim() ?? '' };
        blocks.push({ kind: 'text', style: 'body', text: found.text.trim(), ...role });
        break;
      }
      case 'picture': {
        const picture = pictureBlock(assets, block.asset);
        if (picture !== null) blocks.push(picture);
        break;
      }
      case 'film': {
        const poster = filmPoster(assets, block.asset);
        if (poster !== null) blocks.push(poster);
        break;
      }
      case 'voice': {
        const clip = clips[voice++];
        if (clip !== undefined) blocks.push({ kind: 'callback', args: voiceCallback(clip) });
        break;
      }
      case 'blank':
        blocks.push({ kind: 'blank', lines: block.lines });
        break;
      case 'view': {
        const icon = viewIcon(block.shows, groups);
        if (icon !== null) blocks.push({ kind: 'icons', icons: [icon], align: 'center' });
        break;
      }
    }
  }
  return { blocks, lang: bodyLang ?? titleLang ?? lang };
}

/** The book's picture block of asset `id` among `assets`, or null for an id that names no picture. */
function pictureBlock(assets: readonly Asset[], id: AssetId): HypertextPicture | null {
  const asset = assets.find((each) => each.id === id);
  if (asset === undefined || !isPictureAsset(asset)) return null;
  return { kind: 'picture', file: bookPictureFile(asset), width: asset.width, height: asset.height };
}

/** The picture block of film `id`'s poster among `assets`, naming the film; null for an id that names
 *  no film or a film whose poster is no picture. */
function filmPoster(assets: readonly Asset[], id: AssetId): BookPicture | null {
  const film = assets.find((each) => each.id === id);
  if (film?.type !== 'video/webm') return null;
  const poster = pictureBlock(assets, film.poster);
  return poster === null ? null : { ...poster, film: film.id };
}

/** The game's view a group of each kind moves to; an animal group's none. */
const LOOKED_AT_GROUPS: Readonly<Record<Group['kind'], CentredGroup | null>> = {
  people: 'human',
  vehicles: 'vehicle',
  buildings: 'house',
  animals: null,
};
type CentredGroup = Extract<BriefingViewTarget, { kind: 'group' }>['group'];

/**
 * Block `block` of a converted page as the book reads it: a paragraph as a hypertext one, a picture by
 * the asset that holds it, a voice as a callback speaking `clip`, a move of the game's view as the
 * callback that makes it, a group's by its number, and a row of views as a row of user icons. Null
 * for a voice without a clip, and for a block that names an asset or a group the scope lacks.
 */
export function lowerConvertedBlock(
  block: ConvertedBlock,
  { assets, groups }: Pick<PageSources, 'assets' | 'groups'>,
  clip: number | undefined,
): HypertextBlock | null {
  switch (block.kind) {
    case 'paragraph': {
      const { style, words, align, color } = block;
      return {
        kind: 'text',
        style,
        text: words,
        ...(align === undefined ? {} : { align }),
        ...(color === undefined ? {} : { color }),
      };
    }
    case 'blank':
      return block;
    case 'picture':
      return pictureBlock(assets, block.asset);
    case 'voice':
      return clip === undefined ? null : { kind: 'callback', args: voiceCallback(clip) };
    case 'lookAt':
      return { kind: 'callback', args: viewCallback({ kind: 'node', hx: block.hx, hy: block.hy }) };
    case 'lookAtGroup': {
      const group = groups.find((each) => each.id === block.group);
      const centred = group === undefined ? null : LOOKED_AT_GROUPS[group.kind];
      if (group === undefined || centred === null) return null;
      return {
        kind: 'callback',
        args: viewCallback({ kind: 'group', group: centred, id: idNumber(group.id) }),
      };
    }
    case 'views': {
      const icons = block.views.flatMap((view) => {
        const icon = viewIcon(view, groups);
        return icon === null ? [] : [icon];
      });
      if (icons.length === 0) return null;
      return { kind: 'icons', icons, ...(block.align === undefined ? {} : { align: block.align }) };
    }
  }
}

/** Converted page `page`'s blocks in `language` as the book reads them, each voice speaking its clip
 *  of `sources.voices`. */
function lowerConvertedBlocks(
  page: ConvertedPage,
  language: Language,
  sources: PageSources,
): HypertextBlock[] {
  const clips = sources.voices.clips(page.id, language);
  let voice = 0;
  return (page.converted[language] ?? []).flatMap((block) => {
    const lowered = lowerConvertedBlock(block, sources, block.kind === 'voice' ? clips[voice++] : undefined);
    return lowered === null ? [] : [lowered];
  });
}

/** Page `page` for a reader of `lang`: an editor page rendered from its texts, a converted page in the
 *  first language along the reader's text order that holds blocks; null for a converted page with
 *  none. */
export function lowerBriefingPage(page: Page, sources: PageSources, lang: Language): PageText | null {
  if ('layout' in page) return lowerPage(page, sources, lang);
  for (const candidate of textReadingOrder(lang)) {
    if ((page.converted[candidate]?.length ?? 0) === 0) continue;
    return { blocks: lowerConvertedBlocks(page, candidate, sources), lang: candidate };
  }
  return null;
}
