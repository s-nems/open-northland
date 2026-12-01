import {
  type BriefingViewTarget,
  type BriefingVoice,
  callbackView,
  callbackVoice,
  decodeOriginalResult,
  type HypertextBlock,
  type HypertextUserIcon,
  iconSubject,
  type Language,
  MAP_TEXT_LANGUAGES,
  type MapOverlay,
  type MapScript,
  UNDRAWN_ICON,
} from '@open-northland/data';
import {
  Asset,
  type AssetId,
  type BriefingDocument,
  bookPictureAsset,
  type ConvertedBlock,
  type ConvertedView,
  clipText,
  type GroupId,
  MAP_FORMAT_VERSION,
  MAX_CONVERTED_BLANK_LINES,
  MAX_LABEL_CHARS,
  MAX_TEXT_CHARS,
  type Page,
  PageId,
  uniqueLabel,
  untitledPageLabel,
} from '@open-northland/data/map-format';
import {
  DEFAULT_HYPERTEXT_CHARACTERS,
  type HypertextBudget,
  type IncludeResolver,
  type PictureResolver,
  parseBriefingBlocks,
  renderHypertext,
} from '@open-northland/formats/hypertext';
import { errorMessage } from './errors.js';
import type { MapFolder } from './folder.js';
import {
  BRIEFINGS_DIR,
  BRIEFINGS_FILE,
  HYPERTEXT_GRAPHICS_DIR,
  hltPageFile,
  STRING_TABLE_DIR,
} from './layout.js';
import { collectPagePictures, type EncodedPicture, pictureAsset } from './pictures.js';
import { type PageGroup, pageGroupKey } from './script/lift.js';
import { isInt32 } from './script/values.js';
import { decodeMapText } from './text.js';

/** The cutscene ids the map's mission results play, ascending and deduplicated. Results decode as the
 *  sim decodes them, so every page it can open has a sidecar entry. */
export function cutsceneIdsOf(script: Pick<MapScript, 'missions'>): number[] {
  const ids = new Set<number>();
  for (const mission of script.missions) {
    for (const line of mission.results) {
      const result = decodeOriginalResult(line);
      if (result.opcode === 'PlayCutscene' && result.cutscene >= 0) ids.add(result.cutscene);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

/** A briefing's pages as the mission window renders them, per language, by cutscene id. */
export type RenderedPages = Partial<Record<Language, Readonly<Record<string, HypertextBlock[]>>>>;

/** A map's mission-window pages and the pictures they show, by emitted file name. */
export interface ResolvedBriefing {
  readonly pages: RenderedPages;
  readonly pictures: ReadonlyMap<string, EncodedPicture>;
}

/**
 * Resolves one map folder's briefing pages: every cutscene id in `ids` rendered per language from
 * `<folder>/text/<lang>/briefings/`, with the pictures those pages name. A language folder without
 * the file is skipped, an unreadable page warns and is skipped, and a map resolving no page at all
 * yields undefined. A picture over `maxPixels` throws the decoder's `DecodeLimitError`.
 *
 * A language with an overlay that carries briefing blocks renders the pages of the overlay's basis
 * language, else of the first language the folder ships pages in, with each included block taken from
 * the overlay when it has the label; the pages, pictures and other blocks stay the folder's.
 */
export async function resolveMapBriefing(
  folder: MapFolder,
  ids: readonly number[],
  maxPixels = Number.POSITIVE_INFINITY,
  budget: HypertextBudget = { remaining: DEFAULT_HYPERTEXT_CHARACTERS },
  overlays: ReadonlyMap<Language, MapOverlay> = new Map(),
): Promise<ResolvedBriefing | undefined> {
  if (ids.length === 0) return undefined;
  const pages: Partial<Record<Language, Record<string, HypertextBlock[]>>> = {};
  const pictures = new Map<string, EncodedPicture>();
  for (const lang of MAP_TEXT_LANGUAGES) {
    const overlay = overlays.get(lang);
    const overlaid = overlay !== undefined && Object.keys(overlay.briefings).length > 0 ? overlay : undefined;
    const pagesLang = overlaid === undefined ? lang : pagesLanguage(folder, overlaid.basis.lang);
    if (pagesLang === undefined) continue;
    const rendered = await renderLanguage(
      folder,
      pagesLang,
      ids,
      pictures,
      maxPixels,
      budget,
      overlaid?.briefings,
    );
    if (rendered !== undefined) pages[lang] = rendered;
  }
  return Object.keys(pages).length === 0 ? undefined : { pages, pictures };
}

/** `preferred` when the folder ships its `briefings.txt`, else the first language that does. */
function pagesLanguage(folder: MapFolder, preferred: Language): Language | undefined {
  const ships = (lang: Language): boolean =>
    folder.read([STRING_TABLE_DIR, lang, BRIEFINGS_DIR, BRIEFINGS_FILE]) !== undefined;
  return ships(preferred) ? preferred : MAP_TEXT_LANGUAGES.find(ships);
}

/** One language's `briefings.txt` blocks by label, or undefined when the folder lacks the file. */
export function readBriefingBlocks(folder: MapFolder, lang: string): Map<string, string> | undefined {
  const bytes = folder.read([STRING_TABLE_DIR, lang, BRIEFINGS_DIR, BRIEFINGS_FILE]);
  return bytes === undefined ? undefined : parseBriefingBlocks(decodeMapText(bytes, lang));
}

/** `lang`'s pages with their includes resolved through `overlay` first, then `lang`'s own blocks. */
async function renderLanguage(
  folder: MapFolder,
  lang: string,
  ids: readonly number[],
  pictures: Map<string, EncodedPicture>,
  maxPixels: number,
  budget?: HypertextBudget,
  overlay?: Readonly<Record<string, string>>,
): Promise<Record<string, HypertextBlock[]> | undefined> {
  const dir = [STRING_TABLE_DIR, lang, BRIEFINGS_DIR];
  let blocks: Map<string, string> | undefined;
  try {
    blocks = readBriefingBlocks(folder, lang);
  } catch (err) {
    folder.warn(`text/${lang}/${BRIEFINGS_DIR}/${BRIEFINGS_FILE} unreadable: ${errorMessage(err)}`);
    return undefined;
  }
  if (blocks === undefined) return undefined;
  const include: IncludeResolver = (_file, label) =>
    overlay !== undefined && Object.hasOwn(overlay, label) ? overlay[label] : blocks.get(label);
  const texts = new Map<number, string>();
  for (const id of ids) {
    const page = readPage(folder, lang, id);
    if (page !== undefined) texts.set(id, page);
  }
  const collected = await collectPagePictures(
    (name) => folder.read([...dir, HYPERTEXT_GRAPHICS_DIR, name]),
    texts.values(),
    include,
    (message) => folder.warn(message),
    maxPixels,
    budget,
  );
  for (const [file, encoded] of collected.files) {
    if (Asset.safeParse(pictureAsset(encoded)).success) pictures.set(file, encoded);
    else folder.warn(`picture ${file} is over a map picture's caps; its page shows none`);
  }
  const picture: PictureResolver = (name) => {
    const found = collected.picture(name);
    return found !== undefined && pictures.has(found.file) ? found : undefined;
  };
  const pages: Record<string, HypertextBlock[]> = {};
  for (const [id, page] of texts) {
    const blocksOfPage = renderHypertext(page, {
      include,
      picture,
      ...(budget === undefined ? {} : { budget }),
    });
    if (blocksOfPage.length > 0) pages[String(id)] = blocksOfPage;
  }
  return Object.keys(pages).length === 0 ? undefined : pages;
}

/** One `NNNN.hlt` page's text, or undefined when it is absent or unreadable. */
function readPage(folder: MapFolder, lang: string, id: number): string | undefined {
  const file = hltPageFile(id);
  const bytes = folder.read([STRING_TABLE_DIR, lang, BRIEFINGS_DIR, file]);
  if (bytes === undefined) return undefined;
  try {
    return decodeMapText(bytes, lang);
  } catch (err) {
    folder.warn(`text/${lang}/${BRIEFINGS_DIR}/${file} unreadable: ${errorMessage(err)}`);
    return undefined;
  }
}

/** The group kind each view move of the original looks at by number. */
const LOOKED_AT_KINDS: Readonly<
  Record<Extract<BriefingViewTarget, { kind: 'group' }>['group'], PageGroup['kind']>
> = { human: 'people', vehicle: 'vehicles', house: 'buildings' };

/** The group a page's view move or user icon names by number, or null for one that names none. */
function blockGroups(block: HypertextBlock): PageGroup[] {
  if (block.kind === 'callback') {
    const target = callbackView(block.args);
    return target?.kind === 'group' ? [{ kind: LOOKED_AT_KINDS[target.group], number: target.id }] : [];
  }
  if (block.kind !== 'icons') return [];
  return block.icons.flatMap((icon) => {
    const subject = iconSubject(icon);
    return subject === null || subject.kind === 'node'
      ? []
      : [{ kind: 'people' as const, number: subject.id }];
  });
}

/** Every group the pages name by number, once each, in language then page order. */
export function pageGroupsOf(pages: RenderedPages): PageGroup[] {
  const groups = new Map<string, PageGroup>();
  for (const lang of MAP_TEXT_LANGUAGES) {
    for (const blocks of Object.values(pages[lang] ?? {})) {
      for (const block of blocks)
        for (const group of blockGroups(block)) groups.set(pageGroupKey(group), group);
    }
  }
  return [...groups.values()];
}

/** What the briefing's blocks name beside themselves: the recording of a clip and the group of a
 *  number; undefined for one the map does not hold. */
export interface PageNames {
  readonly recordingOf: (voice: BriefingVoice) => AssetId | undefined;
  readonly groupOf: (group: PageGroup) => GroupId | undefined;
}

const sameIcon = (a: HypertextUserIcon, b: HypertextUserIcon): boolean => a.every((n, at) => n === b[at]);

/** The view a user icon draws, or null for one the book draws nothing for that is not the original's
 *  one undrawn icon, or one of a group the map does not hold. */
function iconView(icon: HypertextUserIcon, names: PageNames): ConvertedView | null {
  if (sameIcon(icon, UNDRAWN_ICON)) return { kind: 'empty' };
  const subject = iconSubject(icon);
  if (subject === null) return null;
  if (subject.kind === 'node')
    return isInt32(subject.hx) && isInt32(subject.hy)
      ? { kind: 'node', hx: subject.hx, hy: subject.hy }
      : null;
  const group = names.groupOf({ kind: 'people', number: subject.id });
  return group === undefined ? null : { kind: subject.kind, group };
}

/**
 * A rendered page's block in `lang` as the format's block: a paragraph by its words, a picture by the
 * asset its file names, a callback as the voice or the move of the game's view it makes, a row of
 * user icons as a row of views. Null, with a warning, for a block the format holds no form of: a
 * callback or an icon of a kind the game does nothing for, a move to or a view of a group number the
 * map's groups of other kinds hold or of a node past the game's numbers, and a link, which no
 * converted map page holds. Words past the format's length are cut and empty lines past its count
 * held to it, with a warning.
 */
function convertedBlock(
  block: HypertextBlock,
  lang: Language,
  names: PageNames,
  warn: (message: string) => void,
): ConvertedBlock | null {
  switch (block.kind) {
    case 'text': {
      const { style, text, align, color, link } = block;
      if (link !== undefined) warn(`a page paragraph links to ${link}; the link is left out`);
      const words = clipText(text, MAX_TEXT_CHARS);
      if (words !== text) warn(`a page paragraph of ${text.length} characters is cut to ${MAX_TEXT_CHARS}`);
      return {
        kind: 'paragraph',
        style,
        words,
        ...(align === undefined ? {} : { align }),
        ...(color === undefined ? {} : { color }),
      };
    }
    case 'blank':
      if (block.lines <= MAX_CONVERTED_BLANK_LINES) return block;
      warn(`${block.lines} empty page lines are held to ${MAX_CONVERTED_BLANK_LINES}`);
      return { kind: 'blank', lines: MAX_CONVERTED_BLANK_LINES };
    case 'picture':
      return { kind: 'picture', asset: bookPictureAsset(block.file).id };
    case 'callback': {
      const voice = callbackVoice(lang, block.args);
      if (voice !== null) {
        const asset = names.recordingOf(voice);
        return asset === undefined ? { kind: 'voice' } : { kind: 'voice', asset };
      }
      const target = callbackView(block.args);
      if (target?.kind === 'node' && isInt32(target.hx) && isInt32(target.hy))
        return { kind: 'lookAt', hx: target.hx, hy: target.hy };
      const group =
        target === null || target.kind === 'node'
          ? undefined
          : names.groupOf({ kind: LOOKED_AT_KINDS[target.group], number: target.id });
      if (group === undefined) warn(`a page callback ${block.args.join(',')} is left out`);
      return group === undefined ? null : { kind: 'lookAtGroup', group };
    }
    case 'icons': {
      const views = block.icons.flatMap((icon) => {
        const view = iconView(icon, names);
        if (view === null) warn(`a page picture ${icon.join(',')} is left out`);
        return view === null ? [] : [view];
      });
      if (views.length === 0) return null;
      return { kind: 'views', views, ...(block.align === undefined ? {} : { align: block.align }) };
    }
  }
}

/**
 * The briefing document of the pages `ids` names, in that order: each page converted as `pages`
 * renders it per language, its voices, pictures and groups named as `names` gives them. A page no
 * language renders stays, with no language, so a script that opens it still finds it. An id no page
 * id can hold is left out with a warning.
 */
export function briefingDocument(
  mapId: string,
  ids: readonly number[],
  pages: RenderedPages,
  names: PageNames,
  warn: (message: string) => void,
): BriefingDocument {
  const labels = new Set<string>();
  const pageIds = ids.filter((id) => {
    const fits = PageId.safeParse(`pg${id}`).success;
    if (!fits) warn(`cutscene ${id} is past the page ids a map holds; its page is left out`);
    return fits;
  });
  return {
    header: { document: 'briefing', format: MAP_FORMAT_VERSION, map: mapId },
    pages: pageIds.map((id): Page => {
      const converted: Partial<Record<Language, ConvertedBlock[]>> = {};
      for (const lang of MAP_TEXT_LANGUAGES) {
        const blocks = pages[lang]?.[String(id)];
        if (blocks === undefined) continue;
        converted[lang] = blocks.flatMap((block) => convertedBlock(block, lang, names, warn) ?? []);
      }
      const label = uniqueLabel(firstTitleLine(converted) ?? untitledPageLabel(id), labels);
      return { id: `pg${id}`, label, converted };
    }),
  };
}

/** The first line a title paragraph of the page shows, in the first language it is written in. */
function firstTitleLine(converted: Partial<Record<Language, readonly ConvertedBlock[]>>): string | undefined {
  const blocks = MAP_TEXT_LANGUAGES.map((lang) => converted[lang]).find((page) => page !== undefined);
  for (const block of blocks ?? []) {
    if (block.kind !== 'paragraph' || block.style !== 'title') continue;
    const line = block.words
      .split('\n')
      .map((text) => text.trim())
      .find((text) => text !== '');
    if (line !== undefined) return line.slice(0, MAX_LABEL_CHARS);
  }
  return undefined;
}

/** The languages the briefing's recordings speak, in registry order. */
export function narratedLanguages(briefing: BriefingDocument): Language[] {
  const spoken = new Set<string>();
  for (const page of briefing.pages) {
    if ('layout' in page) continue;
    for (const [lang, blocks] of Object.entries(page.converted))
      if (blocks?.some((block) => block.kind === 'voice' && block.asset !== undefined) === true)
        spoken.add(lang);
  }
  return MAP_TEXT_LANGUAGES.filter((lang) => spoken.has(lang));
}
