import type {
  MapListedVersion,
  MapProvenance,
  MapSeatRelation,
  MapsIndexEntry,
  MapsIndexPeople,
  MapsIndexPlayerSlot,
  MapTextLanguage,
  OriginalGame,
  RoomDefaults,
} from '@open-northland/data';
import { isMultiplayerMapType, MAP_TYPE } from '@open-northland/data';
import { compareLabels, currentLocale } from '@open-northland/i18n';
import { type LocalizedMapString, localizedMapText, localizedMapTextWithLang } from '../map/strings.js';
import { tutorialStepOf } from '../map/tutorial.js';
import { contentUrl } from '../url.js';
import { catalogEntryThumbnailUrl } from './api.js';
import { assetFileSuffix, mapFilePath } from './files.js';
import type { ListedRefusal, MapSource } from './sources.js';

/** The rows a menu lists maps as, and which menu lists which map. */

/** The two menus of the original, each with its own reading of a map's `maptype` codes. */
export type MapListing = 'single' | 'multiplayer';

/** The label a map row and card carry; `all` is no category. */
export type MapCategory = 'tutorial' | 'free' | 'multiplayer' | 'scenes';

export interface MapSeat {
  readonly tribeId: number;
  readonly colorId: number;
}

export interface MapSelectPeople {
  readonly typeId: number;
  readonly name: string;
  /** The icon's content people type id, or the map picture's asset with its served or local URL. */
  readonly icon?: MapSelectPeopleIcon;
}

export type MapSelectPeopleIcon =
  | { readonly kind: 'tribe'; readonly typeId: number }
  | {
      readonly kind: 'picture';
      readonly asset: string;
      readonly type?: 'image/webp';
      /** Where the picture shows from when it can be resolved now; absent for a local file. */
      readonly url?: string;
    };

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
  /** What the player picks of the map's own before the game, in the item's language. */
  readonly options: readonly MapSelectOption[];
  /** The map's custom peoples the lobby offers as playable civilizations. */
  readonly peoples?: readonly MapSelectPeople[];
  /** The modes {@link foldMapModes} attached to this base map, by name. */
  readonly modes: readonly MapSelectItem[];
}

/** An option of the map: the counter it starts, the value the menu opens at and the choices. */
export interface MapSelectOption {
  readonly counter: string;
  readonly initial: number;
  readonly title: string;
  readonly choices: readonly { readonly value: number; readonly label: string }[];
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
    ...(entry.peoples === undefined || entry.peoples.length === 0
      ? {}
      : { peoples: entry.peoples.map((people) => listedPeople(people, entry)) }),
    options: (entry.options ?? []).map(({ counter, initial, title, choices }) => ({
      counter,
      initial,
      title: localizedMapText(title, lang) ?? counter,
      choices: choices.map(({ value, title }) => ({
        value,
        label: localizedMapText(title, lang) ?? String(value),
      })),
    })),
    modes: [],
  };
}

function listedPeople(people: MapsIndexPeople, entry: MapsIndexEntry): MapSelectPeople {
  const icon = people.icon;
  if (icon === undefined) return { typeId: people.typeId, name: people.name };
  if (icon.kind === 'tribe') {
    return { typeId: people.typeId, name: people.name, icon: { kind: 'tribe', typeId: icon.typeId } };
  }
  return {
    typeId: people.typeId,
    name: people.name,
    icon: {
      kind: 'picture',
      asset: icon.asset,
      ...(icon.type === undefined ? {} : { type: icon.type }),
      url: contentUrl(
        mapFilePath(entry.id, assetFileSuffix({ id: icon.asset, type: icon.type ?? 'image/png' })),
      ),
    },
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
  const base: MapSelectItem = {
    ...mapItem(source.entry, lang),
    editor: source.editor === true,
    ...(source.refused === undefined ? {} : { refused: source.refused }),
  };
  // A shipped map's files are served beside the page; an installed one's come from its store.
  const installed = source.local !== undefined || source.catalog !== undefined;
  const item: MapSelectItem =
    !installed || base.peoples === undefined
      ? base
      : {
          ...base,
          peoples: base.peoples.map((people) => {
            const icon = people.icon;
            if (icon?.kind !== 'picture') return people;
            const url = source.peopleIconUrls?.get(icon.asset);
            const { url: _served, ...restIcon } = icon;
            return {
              ...people,
              icon: url === undefined ? restIcon : { ...restIcon, url },
            };
          }),
        };
  if (source.catalog !== undefined) {
    const pictureUrl = source.pictureUrl ?? catalogEntryThumbnailUrl(api, source.catalog.entryId);
    return { ...item, picture: true, pictureUrl, minimap: false };
  }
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
    options: [],
    modes: [],
  };
}

/** Whether the map's `[misc_maptype]` codes carry `code`. */
export const hasMapType = (item: MapSelectItem, code: number): boolean => item.types.includes(code);
/** A map whose header declares no `[misc_maptype]` code, which every menu lists. */
export const isUntypedMap = (item: MapSelectItem): boolean => item.kind === 'map' && item.types.length === 0;

/** The label a map row and card carry; the highest-ranking of its codes names it. */
export function mapCategory(item: MapSelectItem): MapCategory {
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
  if (isUntypedMap(item)) return true;
  if (listing === 'multiplayer') return isMultiplayerMapType(item.types);
  return (
    hasMapType(item, MAP_TYPE.SINGLE_PLAYER_FREE) ||
    hasMapType(item, MAP_TYPE.USER_SINGLE_PLAYER_FREE) ||
    (isMultiplayerMapType(item.types) && !item.multiplayerOnly)
  );
}
