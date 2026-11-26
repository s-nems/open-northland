import { isLanguage, type Language } from '@open-northland/data';
import { type AssetId, assetReferences, type PageId, type SubMapId } from '@open-northland/data/map-format';
import type { MapContent } from '../model/index.js';

/** A place that shows or plays an asset: the map's menu picture, or a briefing page, a recording in
 *  the language it speaks. */
export type AssetUse =
  | { readonly kind: 'mapPicture' }
  | {
      readonly kind: 'page';
      readonly subMap: SubMapId | null;
      readonly page: PageId;
      readonly label: string;
      /** The language a recording speaks; null for a picture. */
      readonly language: Language | null;
      /** Its place, from 1, among the `of` pictures the page shows, or among the recordings the page
       *  plays in `language`, each counted once in the order the page holds them. */
      readonly at: number;
      readonly of: number;
    };

/** A page's use while its page is still read: `of` is set once every file of the page is known. */
type Placed = { -readonly [Key in keyof PageUse]: PageUse[Key] };
type PageUse = Extract<AssetUse, { readonly kind: 'page' }>;

/** Where a reference into a briefing document finds its page: `['pages', <index>, ...]`. */
const PAGE_INDEX_AT = 1;

/**
 * The places that use each asset the map names, in the order the format reads them: the menu
 * picture, then the pages of the main map and of each sub-map. A page that shows the same picture in
 * several languages uses it once; a recording is a use per language. An asset nothing names has no
 * entry.
 */
export function assetUses(map: MapContent): ReadonlyMap<AssetId, readonly AssetUse[]> {
  const scopes = [map.main, ...map.subMaps.values()];
  const briefings = scopes.map((scope) => ({
    subMap: scope.subMap,
    documents: { briefing: scope.briefing },
  }));
  const uses = new Map<AssetId, AssetUse[]>();
  const seen = new Set<string>();
  /** The uses of each page's pictures and of its recordings in each language, in the page's order. */
  const shown = new Map<string, Placed[]>();
  for (const { at, path, id, type } of assetReferences(map, briefings)) {
    if (at.document !== 'briefing') {
      // The menu picture is the first reference the format reads.
      uses.set(id, [{ kind: 'mapPicture' }]);
      continue;
    }
    const scope = scopes.find((each) => each.subMap === at.subMap);
    const index = path[PAGE_INDEX_AT];
    const page = typeof index === 'number' ? scope?.briefing.pages[index] : undefined;
    if (scope === undefined || page === undefined) continue;
    const language = type === 'audio/ogg' ? (path.find(isLanguage) ?? null) : null;
    const place = `${scope.subMap ?? ''}/${page.id}/${language ?? ''}`;
    if (seen.has(`${id}/${place}`)) continue;
    seen.add(`${id}/${place}`);
    const together = shown.get(place) ?? [];
    shown.set(place, together);
    const use: Placed = {
      kind: 'page',
      subMap: scope.subMap,
      page: page.id,
      label: page.label,
      language,
      at: together.length + 1,
      of: 0,
    };
    together.push(use);
    const list = uses.get(id);
    if (list === undefined) uses.set(id, [use]);
    else list.push(use);
  }
  for (const together of shown.values()) for (const use of together) use.of = together.length;
  return uses;
}
