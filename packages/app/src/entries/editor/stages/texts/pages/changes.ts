import { LANGUAGES, type Language } from '@open-northland/data';
import type { BriefingDocument, Page, StringsDocument, SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '@open-northland/editor/model';
import { pageFiles } from '@open-northland/editor/texts';
import type { PagePart } from './editor.js';
import { type PagePlace, pageTexts } from './rows.js';

/** A scope's documents the pages read, as the tab last drew them. */
export interface SeenPages {
  readonly briefing: BriefingDocument;
  readonly strings: StringsDocument;
}

/** The page a change of the documents touched, and the text or the file of it the change wrote;
 *  `place` is null when the change took the last page of the map away. */
export interface PageChange {
  readonly place: PagePlace | null;
  /** `language` is null where the text changed in no language, as a new empty one. */
  readonly text?: { readonly part: PagePart; readonly language: Language | null };
  /** The page's picture for a null `language`, else its recording in `language`. */
  readonly file?: { readonly language: Language | null };
  /** The paragraph of a converted page that reads otherwise: its block in `language`. */
  readonly paragraph?: { readonly language: Language; readonly block: number };
}

const PAGE_PARTS: readonly PagePart[] = ['title', 'body'];

/** The documents each scope of `map` holds now, to tell a later change against. */
export function seenPages(map: MapContent): ReadonlyMap<SubMapId | null, SeenPages> {
  return new Map(
    [map.main, ...map.subMaps.values()].map(({ subMap, briefing, strings }) => [
      subMap,
      { briefing, strings },
    ]),
  );
}

/**
 * What a change from `seen` to the documents `map` holds now did to the pages, the first scope it
 * touched deciding: a page that came or changed, with its picture or the first language in registry
 * order its recording changed in or the first paragraph of a converted page that reads otherwise,
 * else the page in the place of one that went, else an editor page
 * whose title or text changed, with the first language in registry order it changed in. Null when no
 * page changed.
 */
export function pageChange(
  seen: ReadonlyMap<SubMapId | null, SeenPages>,
  map: MapContent,
): PageChange | null {
  for (const { subMap, briefing, strings } of [map.main, ...map.subMaps.values()]) {
    const before = seen.get(subMap);
    if (before === undefined) continue;
    if (before.briefing !== briefing) {
      const held = new Map(before.briefing.pages.map((page) => [page.id, page]));
      const changed = briefing.pages.find((page) => held.get(page.id) !== page);
      if (changed !== undefined) {
        const file = fileChange(held.get(changed.id), changed);
        const paragraph = paragraphChange(held.get(changed.id), changed);
        return {
          place: { subMap, id: changed.id },
          ...(file === undefined ? {} : { file }),
          ...(paragraph === undefined ? {} : { paragraph }),
        };
      }
      const kept = new Set(briefing.pages.map((page) => page.id));
      const gone = before.briefing.pages.findIndex((page) => !kept.has(page.id));
      if (gone >= 0) {
        const neighbour = briefing.pages[Math.min(gone, briefing.pages.length - 1)];
        return { place: neighbour === undefined ? null : { subMap, id: neighbour.id } };
      }
    }
    if (before.strings === strings) continue;
    for (const page of briefing.pages) {
      const texts = pageTexts(page);
      for (const part of PAGE_PARTS) {
        const id = texts[part];
        const was = id === undefined ? undefined : before.strings.texts[id];
        const is = id === undefined ? undefined : strings.texts[id];
        if (was === is) continue;
        const language = LANGUAGES.find((each) => was?.[each] !== is?.[each]) ?? null;
        return { place: { subMap, id: page.id }, text: { part, language } };
      }
    }
  }
  return null;
}

/** The file `after` holds otherwise than `before`: its picture, else its recording in the first
 *  language in registry order; none for a new page or a page whose files stayed. */
function fileChange(before: Page | undefined, after: Page): PageChange['file'] {
  if (before === undefined) return undefined;
  const was = pageFiles(before);
  const is = pageFiles(after);
  if (was.picture !== is.picture) return { language: null };
  const language = LANGUAGES.find((each) => was.voices[each] !== is.voices[each]);
  return language === undefined ? undefined : { language };
}

/** The first paragraph `after` reads otherwise than `before`, both converted with the same blocks in a
 *  language: the first language in registry order, then the first block; none for any other change. */
function paragraphChange(before: Page | undefined, after: Page): PageChange['paragraph'] {
  if (before === undefined || !('converted' in before) || !('converted' in after)) return undefined;
  for (const language of LANGUAGES) {
    const was = before.converted[language];
    const is = after.converted[language];
    if (was === is || was === undefined || is === undefined || was.length !== is.length) continue;
    const block = is.findIndex((each, at) => {
      const held = was[at];
      return each !== held && each.kind === 'text' && held?.kind === 'text' && each.text !== held.text;
    });
    if (block >= 0) return { language, block };
  }
  return undefined;
}
