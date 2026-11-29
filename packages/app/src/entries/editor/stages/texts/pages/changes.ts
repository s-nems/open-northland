import { LANGUAGES, type Language } from '@open-northland/data';
import {
  type BriefingDocument,
  blockTexts,
  type Page,
  type StringsDocument,
  type SubMapId,
} from '@open-northland/data/map-format';
import type { MapContent } from '@open-northland/editor/model';
import type { PagePlace } from './rows.js';

/** A scope's documents the pages read, as the tab last drew them. */
export interface SeenPages {
  readonly briefing: BriefingDocument;
  readonly strings: StringsDocument;
}

/** The page a change of the documents touched, and the block of it the change wrote; `place` is null
 *  when the change took the last page of the map away. */
export interface PageChange {
  readonly place: PagePlace | null;
  /** The first block that reads otherwise: its place among an editor page's blocks, or among a
   *  converted page's blocks in `language`. `language` is the one its words or its recording changed
   *  in, null for a change in no language, as of a picture or a new block. */
  readonly block?: { readonly at: number; readonly language: Language | null };
}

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
 * touched deciding: a page that came or changed, with the first of its blocks that reads otherwise,
 * else the page in the place of one that went, else an editor page one of whose texts changed, with
 * that text's block and the first language in registry order it changed in. Null when no page changed.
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
        const block = blockChange(held.get(changed.id), changed);
        return { place: { subMap, id: changed.id }, ...(block === undefined ? {} : { block }) };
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
      if (!('layout' in page)) continue;
      for (const [at, block] of page.layout.entries()) {
        for (const { id } of blockTexts(block)) {
          const was = before.strings.texts[id];
          const is = strings.texts[id];
          if (was === is) continue;
          const language = LANGUAGES.find((each) => was?.[each] !== is?.[each]) ?? null;
          return { place: { subMap, id: page.id }, block: { at, language } };
        }
      }
    }
  }
  return null;
}

/** The first place two lists of blocks differ at; none for equal ones. */
function firstDifference(was: readonly unknown[], is: readonly unknown[]): number | undefined {
  const at = is.findIndex((block, index) => block !== was[index]);
  if (at >= 0) return at;
  return was.length === is.length ? undefined : is.length;
}

/** The first block `after` holds otherwise than `before`: an editor page's, with the first language in
 *  registry order its recording changed in, or a converted page's in the first language in registry
 *  order its blocks changed in; none for a new page or one whose blocks stayed. */
function blockChange(before: Page | undefined, after: Page): PageChange['block'] {
  if (before === undefined) return undefined;
  if ('layout' in before && 'layout' in after) {
    const at = firstDifference(before.layout, after.layout);
    if (at === undefined) return undefined;
    const was = before.layout[at];
    const is = after.layout[at];
    const language =
      was?.kind === 'voice' && is?.kind === 'voice'
        ? (LANGUAGES.find((each) => was.assets[each] !== is.assets[each]) ?? null)
        : null;
    return { at, language };
  }
  if (!('converted' in before) || !('converted' in after)) return undefined;
  for (const language of LANGUAGES) {
    const was = before.converted[language] ?? [];
    const is = after.converted[language] ?? [];
    const at = firstDifference(was, is);
    if (at !== undefined) return { at, language };
  }
  return undefined;
}
