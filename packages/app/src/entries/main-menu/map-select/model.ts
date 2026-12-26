import { minimapUrl } from '@open-northland/content/map-source/files';
import {
  hasMapType,
  isUntypedMap,
  listedIn,
  type MapCategory,
  type MapListing,
  type MapSelectItem,
  mapCategory,
} from '@open-northland/content/map-source/listing';
import { isMultiplayerMapType, MAP_TYPE } from '@open-northland/data';
import { compareLabels } from '@open-northland/i18n';
import { hasWords, searchWords } from '@open-northland/ui/parts/name-search';
import { hasTraits, type TraitFilter } from './traits.js';

/**
 * Pure state for the map list over the rows `map-source/listing.ts` of `@open-northland/content` makes:
 * the segmented filter, the previews and the search predicate. DOM and fetches live in map-picker.ts.
 */

export type MapFilter = 'all' | MapCategory;

/** What a map's preview shows: the authored illustration or the terrain minimap. */
export type MapPreviewView = 'picture' | 'map';

/** Tabs whose own body stands in for the map list and details card. */
export type MapContentTab = 'campaign';

export type MapFilterTab =
  | { readonly kind: 'filter'; readonly filter: MapFilter }
  | { readonly kind: 'content'; readonly id: MapContentTab };

/** Test scenes are a developer tool: only a dev server lists them; web and desktop builds do not. */
export function singlePlayerTabs(): readonly MapFilterTab[] {
  return [
    { kind: 'filter', filter: 'all' },
    { kind: 'content', id: 'campaign' },
    { kind: 'filter', filter: 'tutorial' },
    { kind: 'filter', filter: 'free' },
    { kind: 'filter', filter: 'multiplayer' },
    ...(import.meta.env.DEV ? [{ kind: 'filter', filter: 'scenes' } as const] : []),
  ];
}
/** A room lists multiplayer maps only, so it shows no filter bar. */
export const ROOM_TABS: readonly MapFilterTab[] = [];

/**
 * The previews a map offers, the default first; the card shows a switch only when there are two.
 * An authored picture is the designer's chosen reveal, so only a multiplayer map, open to every
 * player anyway, also offers its terrain.
 */
export function mapPreviewViews(item: MapSelectItem): readonly MapPreviewView[] {
  if (item.kind === 'scene') return [];
  if (!item.picture) return item.minimap ? ['map'] : [];
  return item.minimap && mapCategory(item) === 'multiplayer' ? ['picture', 'map'] : ['picture'];
}

/** The preview a row, a room thumb and a freshly shown card open on, or null when there is none. */
export function defaultMapPreview(item: MapSelectItem): MapPreviewView | null {
  return mapPreviewViews(item)[0] ?? null;
}

/** The preview's URL; a map shows the picture `pictureUrl` names, else its terrain minimap. */
export function mapPreviewUrl(item: Pick<MapSelectItem, 'id' | 'pictureUrl'>, view: MapPreviewView): string {
  if (view === 'picture' && item.pictureUrl !== undefined) return item.pictureUrl;
  return minimapUrl(item.id);
}

/** Survives leaving the screen, so a lobby round trip re-enters with the same filter and selection. */
export interface MapSelectMemory {
  filter: MapFilter;
  /** The content tab shown in place of the map list, or `null` while a filter tab is. */
  content: MapContentTab | null;
  query: string;
  /** The labels chosen in the filter bar, which only a tab that shows the bar filters by. */
  traits: TraitFilter;
  selectedId: string | null;
}

/** New Game opens on free play; a room shows no tab bar, so it keeps every map under `all`. */
export function initialMapSelectMemory(filter: MapFilter): MapSelectMemory {
  return { filter, content: null, query: '', traits: {}, selectedId: null };
}

/** Lessons follow one course and scenes carry no labels, so their tabs show no label filters. */
export function filtersByTraits(filter: MapFilter): boolean {
  return filter !== 'tutorial' && filter !== 'scenes';
}

function matchesFilter(item: MapSelectItem, filter: MapFilter): boolean {
  switch (filter) {
    case 'all':
      return item.kind === 'map' && item.tutorialStep === undefined;
    case 'scenes':
      return item.kind === 'scene';
    case 'tutorial':
      return item.kind === 'map' && item.tutorialStep !== undefined;
    case 'free':
      return (
        isUntypedMap(item) ||
        hasMapType(item, MAP_TYPE.SINGLE_PLAYER_FREE) ||
        hasMapType(item, MAP_TYPE.USER_SINGLE_PLAYER_FREE)
      );
    case 'multiplayer':
      return isUntypedMap(item) || (isMultiplayerMapType(item.types) && !item.multiplayerOnly);
  }
}

function searchTextOf(item: MapSelectItem): string {
  const modes = item.modes.map((mode) => mode.mode?.name ?? mode.title);
  return [item.title, item.id, ...(item.mode === undefined ? [] : [item.mode.name]), ...modes].join('\n');
}

/**
 * The rows a menu shows: those the listing takes, under the chosen tab (`all` is every map but the
 * tutorial lessons, never a scene). Search finds every typed word in the title, the id stem or the
 * name of a mode the row offers, its own included. The chosen `traits` must all be those of the row's
 * map or of one of its modes.
 */
export function filterItems(
  items: readonly MapSelectItem[],
  listing: MapListing,
  filter: MapFilter,
  query: string,
  traits: TraitFilter = {},
): readonly MapSelectItem[] {
  const words = searchWords(query);
  const matches = items.filter(
    (item) =>
      listedIn(item, listing) &&
      matchesFilter(item, filter) &&
      hasWords(searchTextOf(item), words) &&
      (!filtersByTraits(filter) || hasTraits(item, traits)),
  );
  if (filter === 'scenes') return matches;
  if (filter === 'tutorial') return matches.sort((a, b) => (a.tutorialStep ?? 0) - (b.tutorialStep ?? 0));
  const compare = compareLabels();
  return matches.sort((a, b) => compare(a.title, b.title) || a.id.localeCompare(b.id));
}
