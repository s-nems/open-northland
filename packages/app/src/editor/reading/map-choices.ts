import type { MapsIndexEntry, MapTextLanguage } from '@open-northland/data';
import { listedIn, mapCategory, mapItem } from '../../entries/main-menu/map-select/model.js';
import { compareLabels } from '../../i18n/index.js';

/** A map the game lists, as the mode form offers it: its id and its title in the shown language. */
export interface MapChoice {
  readonly id: string;
  readonly title: string;
}

/** The order the mode form offers the menus' maps in: the multiplayer maps, the free single-player
 *  maps, then the tutorial. */
const MAP_ORDER: Readonly<Record<ReturnType<typeof mapCategory>, number>> = {
  multiplayer: 0,
  free: 1,
  tutorial: 2,
  scenes: 3,
};

/**
 * The maps of `entries` a map may be a mode of, titled in `language` (by id without a title): every
 * map a menu lists that is no mode itself, since a menu shows a mode only with such a map. The
 * multiplayer maps come first, then the free single-player maps and the tutorial, each by title.
 */
export function mapChoices(
  entries: readonly MapsIndexEntry[],
  language: MapTextLanguage,
): readonly MapChoice[] {
  const compare = compareLabels();
  return entries
    .map((entry) => mapItem(entry, language))
    .filter((item) => item.mode === undefined && (listedIn(item, 'single') || listedIn(item, 'multiplayer')))
    .map((item) => ({ id: item.id, title: item.title, order: MAP_ORDER[mapCategory(item)] }))
    .sort((a, b) => a.order - b.order || compare(a.title, b.title) || a.id.localeCompare(b.id))
    .map(({ id, title }) => ({ id, title }));
}
