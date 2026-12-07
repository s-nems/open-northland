import type {
  MapListedVersion,
  MapProvenance,
  MapSeatRelation,
  MapsIndexEntry,
  MapsIndexPlayerSlot,
  MapTextLanguage,
  OriginalGame,
  RoomDefaults,
} from '@open-northland/data';
import { isMultiplayerMapType, MAP_TYPE } from '@open-northland/data';
import { assetFileSuffix, mapFilePath, minimapUrl } from '../../../content/map-source/files.js';
import {
  catalogEntryThumbnailUrl,
  type ListedRefusal,
  type MapSource,
} from '../../../content/map-source/index.js';
import { contentUrl } from '../../../content/url.js';
import {
  type LocalizedMapString,
  localizedMapText,
  localizedMapTextWithLang,
} from '../../../game/map/strings.js';
import { tutorialStepOf } from '../../../game/map/tutorial.js';
import { hasWords, searchWords } from '../../../hud/dom/parts/name-search.js';
import { compareLabels, currentLocale } from '../../../i18n/index.js';

/**
 * Pure state for the map list: the row items it renders, which menu lists a map, the segmented
 * filter, and the search predicate. DOM and fetches live in map-picker.ts.
 */

/** The two menus of the original, each with its own reading of a map's `maptype` codes. */
export type MapListing = 'single' | 'multiplayer';

export type MapFilter = 'all' | 'tutorial' | 'free' | 'multiplayer' | 'scenes';

/** What a map's preview shows: the authored illustration or the terrain minimap. */
export type MapPreviewView = 'picture' | 'map';

/** Tabs whose own body stands in for the map list and details card. */
export type MapContentTab = 'campaign';

export type MapFilterTab =
  | { readonly kind: 'filter'; readonly filter: MapFilter }
  | { readonly kind: 'content'; readonly id: MapContentTab };

/** Test scenes are a developer tool: only a dev server lists them; web and desktop builds do not. */
export function singlePlayerTabs(devServer: boolean = import.meta.env.DEV): readonly MapFilterTab[] {
  return [
    { kind: 'filter', filter: 'all' },
    { kind: 'content', id: 'campaign' },
    { kind: 'filter', filter: 'tutorial' },
    { kind: 'filter', filter: 'free' },
    { kind: 'filter', filter: 'multiplayer' },
    ...(devServer ? [{ kind: 'filter', filter: 'scenes' } as const] : []),
  ];
}
/** A room lists multiplayer maps only, so it shows no filter bar. */
export const ROOM_TABS: readonly MapFilterTab[] = [];

export interface MapSeat {
  readonly tribeId: number;
  readonly colorId: number;
}

export interface MapSelectItem {
  /** A decoded map (tutorials start directly) or a registered test scene. */
  readonly kind: 'map' | 'scene';
  readonly id: string;
  readonly title: string;
  /** `[misc_maptype]` codes; empty for a scene and for a map whose header declares none. */
  readonly types: readonly number[];
  /** `[misc_maptype]` `mapmultiplayeronly`. */
  readonly multiplayerOnly: boolean;
  /** Listed (non-hidden) roster slots in authored order; empty when the map ships no roster. */
  readonly seats: readonly MapSeat[];
  /** The full authored roster the lobby negotiates (hidden slots included); scenes carry none. */
  readonly players: readonly MapsIndexPlayerSlot[];
  /** The roster's start relations that are not neutral. */
  readonly relations: readonly MapSeatRelation[];
  /** `[multiplayer]` `playerfixcolors` - the lobby locks its team-colour pickers. */
  readonly fixedColors: boolean;
  /** Mission number inside the authored tutorial campaign; absent for every other map and scene. */
  readonly tutorialStep?: number;
  /** The description and the language it reads in, which decides whether it translates. */
  readonly description?: LocalizedMapString;
  /** The map has a picture, which `pictureUrl` names. */
  readonly picture: boolean;
  /** Where the picture shows from: the map's served menu picture, an installed map's own store, or
   *  the catalogue's screenshot for a catalogue map without an authored picture. */
  readonly pictureUrl?: string;
  /** The terrain minimap `/maps/<id>.map.png` exists. */
  readonly minimap: boolean;
  /** The languages the map's briefing narrator speaks; empty when it ships no voices. */
  readonly narration: readonly MapTextLanguage[];
  /** Where the map came from; `unknown` for a scene and for an entry that does not say. */
  readonly provenance: MapProvenance['kind'];
  /** The author saved the map in the editor: it is one of „Moje mapy”. */
  readonly editor: boolean;
  /** Why the game will not play the map, which the list still shows; absent for one it plays. */
  readonly refused?: ListedRefusal;
  /** The map is another map (`of`, its id) played by other rules: the mode's name and one-line
   *  description in the item's language. Without `of`, the name of a base map's own rules. */
  readonly mode?: MapSelectMode;
  /** The original game the map ships with, for a map the data pack takes from it; another source's
   *  claim is not shown. */
  readonly game?: OriginalGame;
  /** Who made the map, when its folder says. */
  readonly author?: string;
  /** The version its author named, shown beside the title. */
  readonly version?: MapListedVersion;
  /** The room settings a lobby starts at when this map is chosen. */
  readonly roomDefaults?: RoomDefaults;
  /** The modes {@link foldMapModes} attached to this base map, by name. */
  readonly modes: readonly MapSelectItem[];
}

export interface MapSelectMode {
  readonly of?: string;
  readonly name: string;
  readonly detail?: string;
}

/** The row a map lists as, its title and description read in `lang`. */
export function mapItem(entry: MapsIndexEntry, lang: MapTextLanguage = currentLocale()): MapSelectItem {
  const description = localizedMapTextWithLang(entry.description, lang);
  const listed = entry.players?.filter((slot) => !slot.hidden) ?? [];
  const tutorialStep = tutorialStepOf(entry.campaign);
  const mode = entry.mode === undefined ? undefined : mapSelectMode(entry.mode, entry.id, lang);
  return {
    kind: 'map',
    id: entry.id,
    title: localizedMapText(entry.name, lang) ?? entry.id,
    types: entry.mapTypes ?? [],
    multiplayerOnly: entry.multiplayerOnly === true,
    seats: listed.map((slot) => ({ tribeId: slot.tribeId, colorId: slot.colorId })),
    players: entry.players ?? [],
    relations: entry.relations ?? [],
    fixedColors: entry.fixedColors === true,
    ...(tutorialStep !== undefined ? { tutorialStep } : {}),
    ...(description !== undefined ? { description } : {}),
    picture: entry.picture !== undefined,
    // A shipped map's picture is served beside it; `mapSourceItem` shows an installed map's own.
    ...(entry.picture === undefined
      ? {}
      : {
          pictureUrl: contentUrl(
            mapFilePath(
              entry.id,
              assetFileSuffix({ id: entry.picture, type: entry.pictureType ?? 'image/png' }),
            ),
          ),
        }),
    minimap: entry.minimap,
    narration: entry.narration ?? [],
    provenance: entry.provenance?.kind ?? 'unknown',
    editor: false,
    ...(mode === undefined ? {} : { mode }),
    ...(entry.game === undefined || entry.provenance?.kind !== 'mod' ? {} : { game: entry.game }),
    ...(entry.author === undefined ? {} : { author: entry.author }),
    ...(entry.version === undefined ? {} : { version: entry.version }),
    ...(entry.roomDefaults === undefined ? {} : { roomDefaults: entry.roomDefaults }),
    modes: [],
  };
}

function mapSelectMode(
  mode: NonNullable<MapsIndexEntry['mode']>,
  id: string,
  lang: MapTextLanguage,
): MapSelectMode {
  const detail = localizedMapText(mode.detail, lang);
  return {
    ...(mode.of === undefined ? {} : { of: mode.of }),
    name: localizedMapText(mode.name, lang) ?? id,
    ...(detail === undefined ? {} : { detail }),
  };
}

/**
 * The list with each mode attached to its base map: a mode whose base is in `items` and came from the
 * same kind of source leaves the list and joins the base's `modes`, sorted by name. A mode whose base
 * is absent or came from elsewhere, such as a locally imported copy, stays a row of its own.
 */
export function foldMapModes(items: readonly MapSelectItem[]): readonly MapSelectItem[] {
  const bases = new Map(items.map((item) => [item.id, item]));
  const modesOf = new Map<string, MapSelectItem[]>();
  for (const item of items) {
    const base = item.mode?.of === undefined ? undefined : bases.get(item.mode.of);
    if (base === undefined || base.mode?.of !== undefined || base.provenance !== item.provenance) continue;
    modesOf.set(base.id, [...(modesOf.get(base.id) ?? []), item]);
  }
  if (modesOf.size === 0) return items;
  const folded = new Set([...modesOf.values()].flat());
  const compare = compareLabels();
  return items.flatMap((item) => {
    if (folded.has(item)) return [];
    const modes = modesOf.get(item.id);
    if (modes === undefined) return [item];
    const byName = [...modes].sort(
      (a, b) => compare(a.mode?.name ?? a.title, b.mode?.name ?? b.title) || a.id.localeCompare(b.id),
    );
    return [{ ...item, modes: byName }];
  });
}

/**
 * The row of a map from the source layer. A catalogue map shows its authored picture from wherever
 * it is installed, else the catalogue server's screenshot of its entry; it has no terrain minimap.
 * Any other installed map shows the picture its store holds, PNG or WebP, and none without one.
 */
export function mapSourceItem(
  source: MapSource,
  api: string,
  lang: MapTextLanguage = currentLocale(),
): MapSelectItem {
  const item: MapSelectItem = {
    ...mapItem(source.entry, lang),
    editor: source.editor === true,
    ...(source.refused === undefined ? {} : { refused: source.refused }),
  };
  if (source.catalog !== undefined) {
    const pictureUrl = source.pictureUrl ?? catalogEntryThumbnailUrl(api, source.catalog.entryId);
    return { ...item, picture: true, pictureUrl, minimap: false };
  }
  // A shipped map's picture is served beside the page; an installed one's never is.
  if (source.local === undefined) return item;
  const { pictureUrl: _served, ...rest } = item;
  return source.pictureUrl === undefined
    ? { ...rest, picture: false }
    : { ...rest, picture: true, pictureUrl: source.pictureUrl };
}

/** The row the lobby opens on for map `mapId` of `sources`, as New Game lists it for a local game;
 *  null for a map it does not list there or does not play. */
export function lobbyItemOf(
  sources: readonly MapSource[],
  mapId: string,
  api: string,
  lang: MapTextLanguage = currentLocale(),
): MapSelectItem | null {
  const source = sources.find((each) => each.entry.id === mapId);
  if (source === undefined) return null;
  const item = mapSourceItem(source, api, lang);
  return item.refused === undefined && item.tutorialStep === undefined && listedIn(item, 'single')
    ? item
    : null;
}

export function sceneItem(id: string, title: string, summary: string): MapSelectItem {
  return {
    kind: 'scene',
    id,
    title,
    types: [],
    multiplayerOnly: false,
    seats: [],
    players: [],
    relations: [],
    fixedColors: false,
    description: { text: summary, lang: null },
    picture: false,
    minimap: false,
    narration: [],
    provenance: 'unknown',
    editor: false,
    modes: [],
  };
}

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
  selectedId: string | null;
}

/** New Game opens on free play; a room shows no tab bar, so it keeps every map under `all`. */
export function initialMapSelectMemory(filter: MapFilter): MapSelectMemory {
  return { filter, content: null, query: '', selectedId: null };
}

const has = (item: MapSelectItem, code: number): boolean => item.types.includes(code);
const untyped = (item: MapSelectItem): boolean => item.kind === 'map' && item.types.length === 0;

/** The label a map row and card carry; the highest-ranking of its codes names it. */
export function mapCategory(item: MapSelectItem): Exclude<MapFilter, 'all'> {
  if (item.kind === 'scene') return 'scenes';
  if (item.tutorialStep !== undefined) return 'tutorial';
  if (isMultiplayerMapType(item.types)) return 'multiplayer';
  return 'free';
}

/**
 * Whether a menu lists the map at all. Source basis: the original's multiplayer map-list build takes a
 * map whose type flags are empty or carry `MULTI_PLAYER_FREE`, then, from the user-map root, empty or
 * `USER_MULTI_PLAYER_FREE`; the two sections are one list here, since an item does not carry its root.
 * Its single-player free-game list takes the free types plus a multiplayer map without
 * `mapmultiplayeronly` (the untyped case is carried over from the
 * multiplayer rule). This menu also allows user multiplayer maps in local matches under the same
 * multiplayer-only restriction. Neither list takes `SINGLE_PLAYER_CAMPAIGN`: the original reaches such a map only
 * through its `mapcampaignid` pair, and that lookup's one caller is the sub-map start reached from
 * mission-goal evaluation, so a sub-mission starts from its parent map's script and never from a menu.
 * Approximation: `SINGLE_PLAYER_DEMO` is listed nowhere, its menu being unobserved.
 */
export function listedIn(item: MapSelectItem, listing: MapListing): boolean {
  if (item.kind === 'scene') return listing === 'single';
  if (item.tutorialStep !== undefined) return listing === 'single';
  if (untyped(item)) return true;
  if (listing === 'multiplayer') return isMultiplayerMapType(item.types);
  return (
    has(item, MAP_TYPE.SINGLE_PLAYER_FREE) ||
    has(item, MAP_TYPE.USER_SINGLE_PLAYER_FREE) ||
    (isMultiplayerMapType(item.types) && !item.multiplayerOnly)
  );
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
        untyped(item) || has(item, MAP_TYPE.SINGLE_PLAYER_FREE) || has(item, MAP_TYPE.USER_SINGLE_PLAYER_FREE)
      );
    case 'multiplayer':
      return untyped(item) || (isMultiplayerMapType(item.types) && !item.multiplayerOnly);
  }
}

function searchTextOf(item: MapSelectItem): string {
  const modes = item.modes.map((mode) => mode.mode?.name ?? mode.title);
  return [item.title, item.id, ...(item.mode === undefined ? [] : [item.mode.name]), ...modes].join('\n');
}

/**
 * The rows a menu shows: those the listing takes, under the chosen tab (`all` is every map but the
 * tutorial lessons, never a scene). Search finds every typed word in the title, the id stem or the
 * name of a mode the row offers, its own included.
 */
export function filterItems(
  items: readonly MapSelectItem[],
  listing: MapListing,
  filter: MapFilter,
  query: string,
): readonly MapSelectItem[] {
  const words = searchWords(query);
  const matches = items.filter(
    (item) => listedIn(item, listing) && matchesFilter(item, filter) && hasWords(searchTextOf(item), words),
  );
  if (filter === 'scenes') return matches;
  if (filter === 'tutorial') return matches.sort((a, b) => (a.tutorialStep ?? 0) - (b.tutorialStep ?? 0));
  const compare = compareLabels();
  return matches.sort((a, b) => compare(a.title, b.title) || a.id.localeCompare(b.id));
}
