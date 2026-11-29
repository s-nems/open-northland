import { type Language, textReadingOrder } from '../../languages.js';
import type { HypertextBlock, HypertextParagraph } from '../../schema/gui/hypertext.js';
import { callbackClip, voiceCallback } from '../../schema/maps/briefing.js';
import { type Asset, isPictureAsset } from '../assets.js';
import { MAX_LIST_ENTRIES } from '../bounded.js';
import { type BriefingDocument, convertedPictureFile, type Page, viewIcon } from '../briefing.js';
import type { PageId, TextId } from '../ids.js';
import type { Group } from '../script.js';
import type { StringsDocument } from '../strings.js';

/** A briefing page made in the editor: one layout, its texts in the strings document. */
export type LayoutPage = Extract<Page, { readonly layout: unknown }>;

/**
 * The clip each voice block of an editor page speaks in the game, per page in block order. They are
 * numbered on from the largest clip a converted page names, page by page in document order, so one table
 * of the map's recordings by language and clip serves every page.
 */
export function editorPageClips(briefing: BriefingDocument): ReadonlyMap<PageId, readonly number[]> {
  let last = 0;
  for (const page of briefing.pages) {
    if ('layout' in page) continue;
    for (const blocks of Object.values(page.converted)) {
      for (const block of blocks) {
        const clip = block.kind === 'callback' ? callbackClip(block.args) : null;
        if (clip !== null) last = Math.max(last, clip);
      }
    }
    for (const clips of Object.values(page.voices ?? {})) {
      for (const key of Object.keys(clips)) {
        // A clip number no callback can name is left out, so it cannot push the numbering past use.
        const clip = Number(key);
        if (Number.isSafeInteger(clip)) last = Math.max(last, clip);
      }
    }
  }
  const clips = new Map<PageId, readonly number[]>();
  for (const page of briefing.pages) {
    if (!('layout' in page)) continue;
    const voices = page.layout.filter((block) => block.kind === 'voice');
    if (voices.length > 0)
      clips.set(
        page.id,
        voices.map(() => ++last),
      );
  }
  return clips;
}

/** What an editor page reads beside its layout: its scope's texts, the map's assets, the clips
 *  `editorPageClips` gives its scope's voice blocks, and its scope's groups, which a view of a person
 *  names. */
export interface PageSources {
  readonly strings: StringsDocument | null;
  readonly assets: readonly Asset[];
  readonly clips: ReadonlyMap<PageId, readonly number[]>;
  readonly groups: readonly Pick<Group, 'id' | 'kind' | 'number'>[];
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
export type BookBlock = Exclude<HypertextBlock, HypertextParagraph> | BookParagraph;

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
 * that holds it, each voice block a callback speaking its clip of `sources.clips`, and each view a
 * centred row of one user icon, as the original pages hold them. The page reads
 * in the language its first paragraph is shown in, else its first title, else the reader's.
 */
export function lowerPage(
  page: LayoutPage,
  { strings, assets, clips: scopeClips, groups }: PageSources,
  lang: Language,
): PageText {
  const order = textReadingOrder(lang);
  const clips = scopeClips.get(page.id) ?? [];
  const read = (id: TextId): { readonly text: string; readonly lang: Language } | null => {
    const words = strings?.texts[id];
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
        const asset = assets.find((each) => each.id === block.asset);
        if (asset === undefined || !isPictureAsset(asset)) break;
        const file = convertedPictureFile(asset);
        blocks.push({ kind: 'picture', file, width: asset.width, height: asset.height });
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
