import {
  CHEST_TYPE_NAMES,
  CHEST_TYPES,
  type ChestKind,
  MIN_OBJECT_LEVEL,
  type PersonIdentity,
} from '@open-northland/data';
import {
  type BuildingHouse,
  type CopiedLandscape,
  HERD_SIZE,
  type LandscapeKind,
  type ObjectSection,
  type OwnedUnit,
  rarelyPlacedIn,
  SHOAL_FISH,
  unitSection,
} from '@open-northland/editor/objects';
import { searchWords } from '../../../../hud/dom/parts/name-search.js';
import { findOf, wordRank } from '../../../controls/search-words.js';
import type { PersonTile } from './people.js';

/**
 * What a kind's object level means and the values a placement offers: one value for a kind of one
 * state; else 1 to the kind's highest level as a wall's or a gate's condition, its growth, the amount of
 * a deposit's good, a pile's pieces or its size, or a chest's contents.
 */
export type LevelField =
  | { readonly kind: 'fixed' }
  | { readonly kind: 'condition' }
  | { readonly kind: 'growth' }
  | { readonly kind: 'amount'; readonly good: string; readonly goodId: string }
  | { readonly kind: 'pile' }
  | { readonly kind: 'size' }
  | { readonly kind: 'chest'; readonly chest: ChestKind };

/** A rock's size by the ground its body takes. */
export type RockSize = 'small' | 'medium' | 'large';

/** A landscape kind the catalogue offers. */
export interface LandscapeEntry {
  readonly thing: 'landscape';
  readonly kind: LandscapeKind;
  /** The tile's label: the game's name of the kind where no other kind shares it, else its family's
   *  word with its number, else the graphic's own name. */
  readonly label: string;
  /** The game's name of what the graphic is, null where the game names it nowhere. */
  readonly gameName: string | null;
  readonly level: LevelField;
  /** Where it stands in „Palisady”; null for the other kinds. */
  readonly wall: WallPlace | null;
  /** A size of a rock that gives stone; null for the other kinds. */
  readonly size: RockSize | null;
  /** The cells its body takes, which orders the rocks. */
  readonly bodyCells: number;
  /** The label of the kind whose very picture the game draws for it, where that kind is another thing:
   *  the pack draws gold ore as the gold pile. Null for a picture of its own. */
  readonly alike: string | null;
  /** The game's name of the good whose pile the game draws it as, where it holds none of that good.
   *  „Postaw” does not offer it; a placed one is named, selected and kept as any other. Null otherwise. */
  readonly drawnAs: string | null;
  /** What search matches: the label, the game's name and the family's everyday words, the graphic's name,
   *  the words of its section, each as folded words. */
  readonly search: SearchWords;
}

/** An animal species, which „Postaw” places as a herd, wild or a player's. */
export interface HerdEntry {
  readonly thing: 'herd';
  /** The species' IR slug, which an animal unit names. */
  readonly species: string;
  /** The game's name of the species. */
  readonly label: string;
  /** Whether it is livestock, which a player's breeder keeps; another species a player owns only fights. */
  readonly livestock: boolean;
  readonly search: SearchWords;
}

/** The fish shoal, the one kind of „Ławice ryb”. */
export interface ShoalEntry {
  readonly thing: 'shoal';
  readonly label: string;
  readonly search: SearchWords;
}

/** What a unit a seat owns is offered as. */
export type OwnedKind = OwnedUnit['kind'];

/** Where „Budynki” and „Ludzie” list a kind apart from a people's own persons and buildings: a hero or
 *  a wonder. */
export type OwnedGroup = 'hero' | 'wonder';

/** The groups whose kinds show whatever people the nation switch stands on: a hero and a wonder stand
 *  for any player as the kind of their own people, as the shipped maps place them. */
const EVERY_NATION: ReadonlySet<OwnedGroup> = new Set(['hero', 'wonder']);

/** Who a person kind is, and where „Ludzie” shows him. */
export interface PersonEntry {
  /** The identity the content plays his job as. */
  readonly identity: PersonIdentity;
  /** The tile he is one pick of; null for a hero, who stands on a tile of his own. */
  readonly tile: PersonTile | null;
  /** How search and „Ostatnie” name him: his tile with its lists' pick, „Osadnik: Kowal”, or his own
   *  label where his tile places nobody else. */
  readonly picked: string;
}

/** A kind of the units a seat owns, which „Postaw” places one at a time for the chosen player: a building
 *  by its type in a building set, a person of a people by the job his identity plays, a monster by its
 *  species, a vehicle by type of a people, or the signpost. */
export interface OwnedEntry {
  readonly thing: 'owned';
  readonly kind: OwnedKind;
  /** The building type's, the person's job's, the monster species' or the vehicle type's slug; empty for
   *  the signpost. */
  readonly slug: string;
  /** The part of its section it shows under; null for a people's own trades, buildings and vehicles, a
   *  monster and the signpost. */
  readonly group: OwnedGroup | null;
  /** The people's slug the unit is of, whatever people its owner is: a building's that of its set, a
   *  monster's the tribe whose art draws it; empty for the signpost and a building of a set every nation
   *  shares. */
  readonly tribe: string;
  /** A building's look in its set as „Postaw” puts it up unless the author picks another; null for any
   *  other kind. */
  readonly house: BuildingHouse | null;
  /** How many looks the building's type has in its set; none for any other kind. */
  readonly looks: number;
  /** The game's name of that people; empty for the signpost. */
  readonly people: string;
  readonly label: string;
  /** Who a person kind is; null for any other kind. */
  readonly person: PersonEntry | null;
  readonly search: SearchWords;
}

/** A kind the catalogue offers: a landscape graphic, an animal species, the fish shoal or a kind of
 *  unit a seat owns. */
export type CatalogueEntry = LandscapeEntry | HerdEntry | ShoalEntry | OwnedEntry;

/** Whether `entry` places a person or a monster, which „Postaw” places in squads and with a kit. */
export const isFigureEntry = (entry: CatalogueEntry | null): entry is OwnedEntry =>
  entry?.thing === 'owned' && (entry.kind === 'person' || entry.kind === 'monster');

/** The section `entry` shows in. */
export function entrySection(entry: CatalogueEntry): ObjectSection {
  switch (entry.thing) {
    case 'landscape':
      return entry.kind.section;
    case 'herd':
      return 'animals';
    case 'shoal':
      return 'fish';
    case 'owned':
      return unitSection(entry.kind);
  }
}

/** Whether `entry` is one an author rarely places. */
export const rarelyPlaced = (entry: CatalogueEntry): boolean => rarelyPlacedIn(entrySection(entry));

/** Whether „Postaw” offers `entry`: not a kind the game draws as another good's pile. */
export const offered = (entry: CatalogueEntry): boolean =>
  entry.thing !== 'landscape' || entry.drawnAs === null;

/** The landscape graphic and level `entry`'s pictures draw; null for a kind without one. */
export function pictureOf(entry: CatalogueEntry): { readonly name: string; readonly level: number } | null {
  return entry.thing === 'landscape' ? { name: entry.kind.name, level: defaultLevel(entry) } : null;
}

/** The words search matches an entry by, folded, in the order they rank it: its own names, its graphic's
 *  name, and the words of where it stands in the catalogue. */
export interface SearchWords {
  readonly name: readonly string[];
  readonly graphic: readonly string[];
  readonly place: readonly string[];
}

/** The one number of a kind of unit a seat owns: a building's stage is its look's, which „Etap” picks. */
const NO_LEVEL = { least: 0, most: 0 } as const;

/** The number a placement of `entry` takes unless the author picks another: a landscape kind's
 *  full-grown or full state or a chest's first contents type, a herd's size, a shoal's fish. */
export function defaultLevel(entry: CatalogueEntry): number {
  switch (entry.thing) {
    case 'landscape':
      return entry.kind.chest ? CHEST_RANGE.least : entry.kind.highest;
    case 'herd':
      return HERD_SIZE.initial;
    case 'shoal':
      return SHOAL_FISH.initial;
    case 'owned':
      return NO_LEVEL.least;
  }
}

/** The numbers a placement of `entry` takes: a landscape kind's levels or a chest's contents types, a
 *  herd's sizes, a shoal's fish. */
export function levelRange(entry: CatalogueEntry): { readonly least: number; readonly most: number } {
  switch (entry.thing) {
    case 'landscape':
      return entry.kind.chest ? CHEST_RANGE : { least: 1, most: entry.kind.highest };
    case 'herd':
      return HERD_SIZE;
    case 'shoal':
      return SHOAL_FISH;
    case 'owned':
      return NO_LEVEL;
  }
}

/** Whether „Losowo” may draw `entry`'s level: a landscape kind of more than one growth stage, amount,
 *  pile of pieces or size. A chest's contents and a wall's condition are chosen, never drawn. */
export const drawsLevel = (entry: CatalogueEntry): entry is LandscapeEntry =>
  entry.thing === 'landscape' &&
  entry.kind.highest > 1 &&
  (entry.level.kind === 'growth' ||
    entry.level.kind === 'amount' ||
    entry.level.kind === 'pile' ||
    entry.level.kind === 'size');

/** Where a kind of „Palisady” stands in it: the palisade a player builds, its other post pictures, the
 *  other wall pieces, the closed gates and the open ones. */
export type WallPlace = 'built' | 'variant' | 'post' | 'closed' | 'open';

/** The number of every chest contents type, ascending: the ones a chest is offered. */
export const CHEST_NUMBERS: readonly number[] = CHEST_TYPE_NAMES.map((name) => CHEST_TYPES[name]);
const CHEST_RANGE = { least: Math.min(...CHEST_NUMBERS), most: Math.max(...CHEST_NUMBERS) } as const;

/**
 * The stage's one number of a landscape object, which „Postaw” and the properties offer as its level: a
 * chest's contents type (`objectChest`), else its level. A chest without contents shows its level, the
 * number a converted map kept where the chest table has none.
 */
export const shownLevel = ({ level, chest }: Pick<CopiedLandscape, 'level' | 'chest'>): number =>
  chest ?? level;

/** The fields the stage's number `level` writes on an object of `kind`: a chest's contents type at the
 *  lowest level, any other kind's level. */
export function writtenFields(kind: LandscapeKind, level: number): Pick<CopiedLandscape, 'level' | 'chest'> {
  return kind.chest ? { level: MIN_OBJECT_LEVEL, chest: level } : { level, chest: null };
}

/** The sections whose kinds are of a people, which the nation switch narrows. */
export const NATION_SECTIONS: ReadonlySet<ObjectSection> = new Set(['buildings', 'people', 'vehicles']);

/** Whether `entry` shows while the nation switch stands on people `nation`: a kind of no people or of a
 *  section the switch does not narrow, a hero and a wonder always. */
export const ofNation = (entry: CatalogueEntry, nation: string): boolean =>
  entry.thing !== 'owned' ||
  !NATION_SECTIONS.has(entrySection(entry)) ||
  entry.tribe === '' ||
  entry.tribe === nation ||
  (entry.group !== null && EVERY_NATION.has(entry.group));

/** A query's words as the catalogue reads them: split at underscores too, as graphic names are, so
 *  „gate_01” asks what „gate 01” does. */
export function objectSearchWords(query: string): readonly string[] {
  return searchWords(query.replace(/_/g, ' '));
}

/** What a part of an entry weighs where it finds a query word: its name over its graphic's name over
 *  the words of its place. */
const PART_WEIGHTS = { name: 3, graphic: 2, place: 1 } as const;
/** The weights of a word's rank, so the kind of find outranks the part, which outranks the letters
 *  shared (a {@link wordRank} keeps the letters below its kind's scale). */
const FIND_WEIGHT = 1_000_000;
const PART_WEIGHT = 1000;

/** What a search finds: the entries it finds by their names, then those only their place's words find. */
export interface CatalogueHits<Entry> {
  readonly byName: readonly Entry[];
  readonly byPlace: readonly Entry[];
}

/**
 * The entries `query` finds, best first, by the shared rule of {@link wordRank}: each of its words must
 * be found in the entry's name and everyday words, its graphic's name or its place's words. An entry
 * every word finds in its names comes first; one that needs its place comes apart. Within each, a word's
 * start ranks above its stem above a find inside a word, then the name above the graphic above the place,
 * then the letters shared, then the catalogue's order.
 */
export function searchCatalogue<Entry extends { readonly search: SearchWords }>(
  entries: readonly Entry[],
  query: string,
): CatalogueHits<Entry> {
  const words = objectSearchWords(query);
  const ranked: {
    readonly entry: Entry;
    readonly rank: number;
    readonly at: number;
    readonly byName: boolean;
  }[] = [];
  for (const [at, entry] of entries.entries()) {
    let rank = 0;
    let byName = true;
    for (const word of words) {
      let best = 0;
      let inNames = false;
      for (const part of ['name', 'graphic', 'place'] as const) {
        const found = wordRank(entry.search[part], word);
        if (found === 0) continue;
        if (part !== 'place') inNames = true;
        const weighed =
          findOf(found) * FIND_WEIGHT + PART_WEIGHTS[part] * PART_WEIGHT + (found % PART_WEIGHT);
        best = Math.max(best, weighed);
      }
      if (best === 0) {
        rank = -1;
        break;
      }
      byName &&= inNames;
      rank += best;
    }
    if (rank >= 0) ranked.push({ entry, rank, at, byName });
  }
  const sorted = ranked.sort((a, b) => b.rank - a.rank || a.at - b.at);
  return {
    byName: sorted.filter((hit) => hit.byName).map(({ entry }) => entry),
    byPlace: sorted.filter((hit) => !hit.byName).map(({ entry }) => entry),
  };
}
