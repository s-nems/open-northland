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
    };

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
  for (const { at, path, id, type } of assetReferences(map, briefings)) {
    let use: AssetUse = { kind: 'mapPicture' };
    if (at.document === 'briefing') {
      const scope = scopes.find((each) => each.subMap === at.subMap);
      const index = path[PAGE_INDEX_AT];
      const page = typeof index === 'number' ? scope?.briefing.pages[index] : undefined;
      if (scope === undefined || page === undefined) continue;
      const language = type === 'audio/ogg' ? (path.find(isLanguage) ?? null) : null;
      use = { kind: 'page', subMap: scope.subMap, page: page.id, label: page.label, language };
    }
    const key = use.kind === 'page' ? `${id}/${use.subMap ?? ''}/${use.page}/${use.language ?? ''}` : id;
    if (seen.has(key)) continue;
    seen.add(key);
    const list = uses.get(id);
    if (list === undefined) uses.set(id, [use]);
    else list.push(use);
  }
  return uses;
}
