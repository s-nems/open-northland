import {
  type BriefingVoice,
  callbackVoice,
  decodeMissionResult,
  type HypertextBlock,
  type Language,
  MAP_TEXT_LANGUAGES,
  type MapOverlay,
  type MapScript,
} from '@open-northland/data';
import {
  Asset,
  type AssetId,
  type BriefingDocument,
  MAP_FORMAT_VERSION,
  MAX_LABEL_CHARS,
  type Page,
  PageId,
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
import { decodeMapText } from './text.js';

/** The cutscene ids the map's mission results play, ascending and deduplicated. Results decode as the
 *  sim decodes them, so every page it can open has a sidecar entry. */
export function cutsceneIdsOf(script: Pick<MapScript, 'missions'>): number[] {
  const ids = new Set<number>();
  for (const mission of script.missions) {
    for (const line of mission.results) {
      const result = decodeMissionResult(line);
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

/** The label of a page that shows no title, followed by its cutscene id. */
const UNTITLED_PAGE = 'Strona';
/** The first repeat of a label gets this number, the next one more. */
const FIRST_REPEAT = 2;

/**
 * The briefing document of the pages `ids` names, in that order: each page converted as `pages`
 * renders it per language, with the recording `recordingOf` gives each clip its callbacks speak. A
 * page no language renders stays, with no language, so a script that opens it still finds it. An id
 * no page id can hold is left out with a warning.
 */
export function briefingDocument(
  mapId: string,
  ids: readonly number[],
  pages: RenderedPages,
  recordingOf: (voice: BriefingVoice) => AssetId | undefined,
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
      const converted: Partial<Record<Language, HypertextBlock[]>> = {};
      const voices: Partial<Record<Language, Record<string, AssetId>>> = {};
      for (const lang of MAP_TEXT_LANGUAGES) {
        const blocks = pages[lang]?.[String(id)];
        if (blocks === undefined) continue;
        converted[lang] = blocks;
        for (const block of blocks) {
          const voice = block.kind === 'callback' ? callbackVoice(lang, block.args) : null;
          const recording = voice === null ? undefined : recordingOf(voice);
          if (voice === null || recording === undefined) continue;
          voices[lang] = { ...voices[lang], [String(voice.id)]: recording };
        }
      }
      const label = uniqueLabel(firstTitleLine(converted) ?? `${UNTITLED_PAGE} ${id}`, labels);
      return {
        id: `pg${id}`,
        label,
        converted,
        ...(Object.keys(voices).length === 0 ? {} : { voices }),
      };
    }),
  };
}

/** The first line a title paragraph of the page shows, in the first language it is written in. */
function firstTitleLine(converted: Partial<Record<Language, readonly HypertextBlock[]>>): string | undefined {
  const blocks = MAP_TEXT_LANGUAGES.map((lang) => converted[lang]).find((page) => page !== undefined);
  for (const block of blocks ?? []) {
    if (block.kind !== 'text' || block.style !== 'title') continue;
    const line = block.text
      .split('\n')
      .map((text) => text.trim())
      .find((text) => text !== '');
    if (line !== undefined) return line.slice(0, MAX_LABEL_CHARS);
  }
  return undefined;
}

/** `label`, or with ` (2)`, ` (3)` once a page already took it; the taken labels grow by the answer. */
function uniqueLabel(label: string, taken: Set<string>): string {
  let unique = label;
  for (let repeat = FIRST_REPEAT; taken.has(unique); repeat++) {
    const suffix = ` (${repeat})`;
    unique = `${label.slice(0, MAX_LABEL_CHARS - suffix.length)}${suffix}`;
  }
  taken.add(unique);
  return unique;
}

/** The languages the briefing's recordings speak, in registry order. */
export function narratedLanguages(briefing: BriefingDocument): Language[] {
  const spoken = new Set(
    briefing.pages.flatMap((page) => ('voices' in page ? Object.keys(page.voices ?? {}) : [])),
  );
  return MAP_TEXT_LANGUAGES.filter((lang) => spoken.has(lang));
}
