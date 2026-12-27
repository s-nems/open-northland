import { apiBaseUrl, type MapSource, playableMapSources } from '@open-northland/content/map-source/index';
import { type MapSelectItem, mapSourceItem } from '@open-northland/content/map-source/listing';

/** What the menu shows of the maps of `sources`, by their ids. */
export function mapItems(sources: readonly MapSource[]): ReadonlyMap<string, MapSelectItem> {
  const api = apiBaseUrl();
  return new Map(sources.map((source) => [source.entry.id, mapSourceItem(source, api)]));
}

/** The maps a menu may start. */
export async function playableMaps(): Promise<readonly MapSelectItem[]> {
  return [...mapItems(await playableMapSources()).values()];
}
