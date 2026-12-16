import { localizedMapText } from '@open-northland/content/map/strings';
import { type InstalledMapRecord, inBin } from '@open-northland/content/map-source/installed';
import {
  type MapsFolderListing,
  type MapsFolderProblem,
  NO_MAPS_FOLDER,
} from '@open-northland/content/map-source/maps-folder';
import { listedRefusal, type RunningContent } from '@open-northland/content/map-source/sources';
import type { StoredInventory, UnreadableRecord } from '@open-northland/content/map-source/store';
import {
  type MapListedVersion,
  MapsIndexEntry,
  type MapText,
  type MapTextLanguage,
} from '@open-northland/data';
import type { MapKind } from '@open-northland/editor/players';
import { LISTING_TYPE_CODES, type MapFileSuffix } from '@open-northland/map-format';
import { searchWords } from '@open-northland/ui/parts/name-search';
import { findsWords } from '../controls/search-words.js';

/** How long the bin keeps a map before it leaves for good, an editor design value. */
export const BIN_KEEPS_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const BIN_KEEPS_MS = BIN_KEEPS_DAYS * DAY_MS;

/** A map of the library as its card shows it, read off its record alone. */
export interface MapCard {
  readonly record: InstalledMapRecord;
  /** The map's name in the reader's language, or null for one without a name. */
  readonly name: string | null;
  /** The version its author named, as its last save stored it. */
  readonly version: MapListedVersion | null;
  readonly kind: MapKind;
  readonly width: number;
  readonly height: number;
  /** The seats the game's lobby lists. */
  readonly players: number;
  /** The instant of its last save, ms since the epoch. */
  readonly savedAt: number;
  readonly bytes: number;
  /** What it is a copy of: the name of that map, `''` for a map no longer known, null for no copy. */
  readonly copyOf: string | null;
  /** The files the store lacks; empty for a whole map, null where the store cannot tell. */
  readonly missing: readonly MapFileSuffix[] | null;
  /** Whether it is the map open in the editor. */
  readonly open: boolean;
  /** Whether its last save found the game refusing it, a draft „Zagraj” cannot start. */
  readonly draft: boolean;
  /** The desktop zip it is played from in place, read-only, by its file name; null for a map the
   *  library writes. */
  readonly zip: string | null;
  /** What a search reads: its name in every language. */
  readonly words: string;
}

/** A stored map of the player's own this build does not read, with why. */
export interface UnreadableCard {
  readonly mapId: string;
  readonly name: string | null;
  readonly why: UnreadableRecord['why'];
}

/** A map in the bin, and when the bin lets it go for good. */
export interface BinCard {
  readonly record: InstalledMapRecord;
  readonly name: string | null;
  readonly binnedAt: number;
  readonly leavesAt: number;
  readonly words: string;
}

/** What „Moje mapy” lists. */
export interface LibraryShelf {
  readonly maps: readonly MapCard[];
  /** The records the store keeps unread, an author's own above all: no download or kept import brings
   *  their maps back. */
  readonly unreadable: readonly UnreadableCard[];
  /** What the desktop's maps folder holds that the game cannot use, by entry name. */
  readonly folder: readonly MapsFolderProblem[];
  readonly bin: readonly BinCard[];
  /** Maps whose time in the bin ran out, which the library removes for good; never the open one. */
  readonly expired: readonly InstalledMapRecord[];
}

export interface ShelfDeps {
  readonly now: number;
  /** The map open in the editor. */
  readonly openMapId: string;
  readonly language: MapTextLanguage;
  /** The name of a map the game knows, which a copy may be of; undefined for one it does not. */
  readonly gameMapName: (mapId: string) => MapText | undefined;
  /** The build and content a record's verdict is read against, as the game's lists read it. */
  readonly running: RunningContent;
  /** What the desktop's maps folder holds beyond the records; nothing in a browser. */
  readonly folder?: MapsFolderListing;
}

/** Every language of a name, which a search reads. */
const searchText = (name: MapText | undefined): string => Object.values(name ?? {}).join('\n');

/** The name a record that does not read may still carry; null for none. */
function unreadableName(raw: unknown, language: MapTextLanguage): string | null {
  const index = typeof raw === 'object' && raw !== null ? Reflect.get(raw, 'index') : undefined;
  const name = typeof index === 'object' && index !== null ? Reflect.get(index, 'name') : undefined;
  const read = MapsIndexEntry.shape.name.safeParse(name);
  return read.success ? (localizedMapText(read.data, language) ?? null) : null;
}

/**
 * What „Moje mapy” lists of `inventory`: the editor's maps, those in the bin apart and those whose
 * time there ran out; the stored maps of the player's own this build does not read. Read off the
 * records alone, so a list of hundreds of maps reads none of their files.
 */
export function libraryShelf(inventory: StoredInventory, deps: ShelfDeps): LibraryShelf {
  const authored = inventory.maps.filter((record) => record.source === 'editor');
  const names = new Map(authored.map((record) => [record.mapId, record.index.name]));
  const nameOf = (record: InstalledMapRecord): string | null =>
    localizedMapText(record.index.name, deps.language) ?? null;
  const copyOf = (mapId: string | null): string | null => {
    if (mapId === null) return null;
    return localizedMapText(names.get(mapId) ?? deps.gameMapName(mapId), deps.language) ?? '';
  };
  const multiplayer = LISTING_TYPE_CODES.userMultiplayer;
  const folder = deps.folder ?? NO_MAPS_FOLDER;
  const maps: MapCard[] = [];
  const bin: BinCard[] = [];
  const expired: InstalledMapRecord[] = [];
  for (const record of authored) {
    const facts = record.editor;
    if (facts === undefined) continue;
    if (inBin(record) && facts.binnedAt !== null) {
      const leavesAt = facts.binnedAt + BIN_KEEPS_MS;
      // The map open in the editor stays, whoever binned it: it leaves once nothing holds it open.
      if (leavesAt <= deps.now && record.mapId !== deps.openMapId) expired.push(record);
      else
        bin.push({
          record,
          name: nameOf(record),
          binnedAt: facts.binnedAt,
          leavesAt,
          words: searchText(record.index.name),
        });
      continue;
    }
    maps.push({
      record,
      name: nameOf(record),
      version: record.index.version ?? null,
      kind: record.index.mapTypes?.includes(multiplayer) === true ? 'skirmish' : 'scenario',
      width: facts.width,
      height: facts.height,
      players: (record.index.players ?? []).filter((seat) => !seat.hidden).length,
      savedAt: record.installedAt,
      bytes: record.size,
      copyOf: copyOf(facts.copyOf),
      missing: inventory.missing === null ? null : (inventory.missing.get(record.mapId) ?? []),
      open: record.mapId === deps.openMapId,
      draft: listedRefusal(record, deps.running)?.kind === 'draft',
      zip: folder.zips.get(record.mapId) ?? null,
      words: searchText(record.index.name),
    });
  }
  const unreadable = inventory.unreadable
    .filter((item) => !item.reproducible)
    .map((item) => ({ mapId: item.mapId, name: unreadableName(item.raw, deps.language), why: item.why }));
  return { maps, unreadable, folder: folder.problems, bin, expired };
}

/** The two orders of the list. */
export type LibraryOrder = 'recent' | 'name';

/** The cards a search finds, in `order`: the last saved first, or by name as `collator` sorts it. */
export function shownCards<Card extends { readonly name: string | null; readonly words: string }>(
  cards: readonly Card[],
  query: string,
  order: LibraryOrder,
  collator: Intl.Collator,
  savedAt: (card: Card) => number,
): readonly Card[] {
  const words = searchWords(query);
  const found = cards.filter((card) => findsWords(card.words, words));
  const byName = (a: Card, b: Card): number => collator.compare(a.name ?? '', b.name ?? '');
  return [...found].sort(order === 'name' ? byName : (a, b) => savedAt(b) - savedAt(a) || byName(a, b));
}
