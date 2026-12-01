import { type ContentSet, fullStateBlockAreaCells } from '@open-northland/data';
import {
  HERD_SIZE,
  type LandscapeKind,
  landscapeKinds,
  OBJECT_CATEGORIES,
  type ObjectCategory,
  SHOAL_FISH,
  unitCategory,
} from '@open-northland/editor/objects';
import { type ChestKind, systems } from '@open-northland/sim';
import { ANIMAL_PALETTE_BY_TRIBE } from '../../../../catalog/animal-roster.js';
import type { UiString } from '../../../../content/gui/gfx.js';
import type { ContentIr } from '../../../../content/ir/rows.js';
import {
  CLOSED_GATE_LOGIC_ID,
  OPEN_GATE_LOGIC_ID,
  playerWallRows,
  WALL_LOGIC_ID,
} from '../../../../content/map/palisade-rows.js';
import {
  chestKindByLogicType,
  groundGoodByObjectName,
  harvestGoodByObjectName,
} from '../../../../content/map/resources.js';
import { findOf, searchWords, textWords, wordRank } from '../../../../hud/dom/parts/name-search.js';
import { compareLabels, formatMessage, messages } from '../../../../i18n/index.js';
import { goodLabel } from '../../../../view/unit-controls/action-hint/counted-label.js';
import {
  chestName,
  creatureName,
  resourceName,
} from '../../../../view/unit-controls/action-hint/nature-name.js';
import { displacementSetsOf, hiddenGraphic, type KindGroup, otherGroupOf, plantGroupOf } from './groups.js';
import { type FamilyWords, familyLabels, familyOf, familySynonyms, familyWordOf } from './names.js';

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
/** The most body cells of a small and of a medium rock. Editor design values over the content's rocks,
 *  whose bodies take 4 to 7 cells. */
const SMALL_ROCK_CELLS = 4;
const MEDIUM_ROCK_CELLS = 5;

/** A landscape kind the catalogue offers. */
export interface LandscapeEntry {
  readonly thing: 'landscape';
  /** The kind, whose highest level a chest takes from the game's chest contents. */
  readonly kind: LandscapeKind;
  /** The tile's label: the game's name of the kind where no other kind shares it, else its family's
   *  word with its number, else the graphic's own name. */
  readonly label: string;
  /** The game's name of what the graphic is, null where the game names it nowhere. */
  readonly gameName: string | null;
  readonly level: LevelField;
  /** The part of „Rośliny”, „Inne” or „Ozdoby” it shows in; null in the other categories. */
  readonly group: KindGroup | null;
  /** Where it stands in „Palisady”; null for the other kinds. */
  readonly wall: WallPlace | null;
  /** One an author rarely places, listed last in its category under „Etapy i znaczniki”. */
  readonly rarelyPlaced: boolean;
  /** A rock's size; null for the other kinds. */
  readonly size: RockSize | null;
  /** The cells its body takes, which orders the rocks. */
  readonly bodyCells: number;
  /** The label of the kind whose very picture the game draws for it, where that kind is another thing:
   *  the pack draws gold ore as the gold pile. Null for a picture of its own. */
  readonly alike: string | null;
  /** The game's name of the good whose pile the game draws it as, where it holds none of that good: the
   *  pack draws fish, sausage and wild bees as the gold pile. „Postaw” does not offer it; a placed one
   *  is named, selected and kept as any other. Null otherwise. */
  readonly drawnAs: string | null;
  /** What search matches: the label, the game's name and the family's everyday words, the graphic's name,
   *  the category's words, each as folded words. */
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

/** What a unit a seat owns is, which the catalogue lists in this order. */
export const OWNED_KINDS = ['building', 'person', 'vehicle', 'signpost'] as const;
export type OwnedKind = (typeof OWNED_KINDS)[number];

/** Where „Budynki” and „Ludzie” list a kind apart from a people's own trades and buildings: a soldier
 *  class, a life stage without a trade, a hero, a monster or a wonder. */
export type OwnedGroup = 'soldier' | 'stage' | 'hero' | 'monster' | 'wonder';

/** The groups whose kinds show whatever people the nation switch stands on: a hero, a monster and a
 *  wonder stand for any player as the kind of their own people, as the shipped maps place them. */
const EVERY_NATION: ReadonlySet<OwnedGroup> = new Set(['hero', 'monster', 'wonder']);

/** A kind of the units a seat owns, which „Postaw” places one at a time for the chosen player: a building
 *  by its type as a people raises it, a person by trade, life stage, as a hero of a people or as a monster,
 *  a vehicle by type of a people, or the signpost. */
export interface OwnedEntry {
  readonly thing: 'owned';
  readonly kind: OwnedKind;
  /** The building type's, the trade's or the vehicle type's slug; empty for the signpost. */
  readonly slug: string;
  /** The part of its category it shows under; null for a people's own trades, buildings and vehicles. */
  readonly group: OwnedGroup | null;
  /** The people's slug the unit is of, whatever people its owner is; empty for the signpost. */
  readonly tribe: string;
  /** The game's name of that people; empty for the signpost. */
  readonly people: string;
  readonly label: string;
  readonly search: SearchWords;
}

/** A kind the catalogue offers: a landscape graphic, an animal species, the fish shoal or a kind of
 *  unit a seat owns. */
export type CatalogueEntry = LandscapeEntry | HerdEntry | ShoalEntry | OwnedEntry;

/** The category `entry` shows under. */
export function categoryOf(entry: CatalogueEntry): ObjectCategory {
  switch (entry.thing) {
    case 'landscape':
      return entry.kind.category;
    case 'herd':
      return 'animals';
    case 'shoal':
      return 'fish';
    case 'owned':
      return unitCategory(entry.kind);
  }
}

/** Whether `entry` is one an author rarely places. */
export function rarelyPlaced(entry: CatalogueEntry): boolean {
  return entry.thing === 'landscape' && entry.rarelyPlaced;
}

/** Whether „Postaw” offers `entry`: not a kind the game draws as another good's pile. */
export const offered = (entry: CatalogueEntry): boolean =>
  entry.thing !== 'landscape' || entry.drawnAs === null;

/** The landscape graphic and level `entry`'s pictures draw; null for a kind without one. */
export function pictureOf(entry: CatalogueEntry): { readonly name: string; readonly level: number } | null {
  return entry.thing === 'landscape' ? { name: entry.kind.name, level: defaultLevel(entry) } : null;
}

/** The words search matches an entry by, folded, in the order they rank it. */
export interface SearchWords {
  readonly name: readonly string[];
  readonly graphic: readonly string[];
  readonly category: readonly string[];
}

/** The words search matches a category by. */
export interface CategoryWords {
  readonly label: string;
  readonly words: string;
}

/** The one number of a kind of unit a seat owns: a building's level is its type's. */
const NO_LEVEL = { least: 0, most: 0 } as const;

/** The number a placement of `entry` takes unless the author picks another: a landscape kind's
 *  full-grown or full state or a chest's first contents type, a herd's size, a shoal's fish. */
export function defaultLevel(entry: CatalogueEntry): number {
  switch (entry.thing) {
    case 'landscape':
      return entry.level.kind === 'chest' ? 1 : entry.kind.highest;
    case 'herd':
      return HERD_SIZE.initial;
    case 'shoal':
      return SHOAL_FISH.initial;
    case 'owned':
      return NO_LEVEL.least;
  }
}

/** The numbers a placement of `entry` takes: a landscape kind's levels, a herd's sizes, a shoal's fish. */
export function levelRange(entry: CatalogueEntry): { readonly least: number; readonly most: number } {
  switch (entry.thing) {
    case 'landscape':
      return { least: 1, most: entry.kind.highest };
    case 'herd':
      return HERD_SIZE;
    case 'shoal':
      return SHOAL_FISH;
    case 'owned':
      return NO_LEVEL;
  }
}

/** The catalogue's content: the landscape rows and the joins the game reads them by. */
export interface CatalogueContent {
  readonly ir: ContentIr;
  readonly content: ContentSet;
  readonly uiString: UiString;
}

/** A gate's axis on the map, by the cells its closed body takes: along a row or down to either side. */
export type GateAxis = 'level' | 'falling' | 'rising';

/** The words that name the palisade's kinds apart: the axis a gate stands on and what each kind is. */
export interface PalisadeWords {
  /** `{name}` and `{axis}`: „Brama palisady, pozioma”. */
  readonly axis: string;
  readonly axes: Readonly<Record<GateAxis, string>>;
  /** `{name}` and `{number}` of another post picture of the palisade a player builds, which is the first. */
  readonly variant: string;
  /** A graphic that draws nothing and blocks nothing. */
  readonly unseen: string;
}

/** The words the catalogue names and finds its kinds by. */
export interface CatalogueWords {
  readonly categories: Readonly<Record<ObjectCategory, CategoryWords>>;
  /** The headings of the parts of „Rośliny”, „Inne” and „Ozdoby”, which search finds a part's kinds by
   *  too. */
  readonly groups: Readonly<Record<KindGroup, string>>;
  readonly palisades: PalisadeWords;
  /** The headings of the parts of „Budynki” and „Ludzie”, which search finds their kinds by too. */
  readonly soldiers: string;
  readonly heroes: string;
  readonly stages: string;
  readonly monsters: string;
  readonly wonders: string;
  readonly names: FamilyWords;
}

/** The chest contents types the game's chest table has a row for, ascending (MAP-FORMAT.md "Terrain
 *  document"): the ones a chest is offered. */
export const CHEST_TYPES: readonly number[] = [...systems.CHEST_CONTENTS.keys()].sort((a, b) => a - b);

/** The axis of a gate whose closed body takes `areas`, read from its top cell to its bottom cell. */
export function gateAxis(areas: Parameters<typeof fullStateBlockAreaCells>[0]): GateAxis {
  const cells = fullStateBlockAreaCells(areas);
  const top = cells.reduce((best, cell) => (cell.dy < best.dy ? cell : best), cells[0] ?? { dx: 0, dy: 0 });
  const bottom = cells.reduce((best, cell) => (cell.dy > best.dy ? cell : best), top);
  if (bottom.dy === top.dy) return 'level';
  return bottom.dx > top.dx ? 'falling' : 'rising';
}

/** Where a kind of „Palisady” stands in it: the palisade a player builds, its other post pictures, the
 *  other wall pieces, the closed gates and the open ones. */
const WALL_ORDER = { built: 0, variant: 1, post: 2, closed: 3, open: 4 } as const;
export type WallPlace = keyof typeof WALL_ORDER;
/** The number of the first other post picture: the palisade a player builds is the first. */
const FIRST_OTHER_VARIANT = 2;

/**
 * Every landscape kind of the content as the catalogue offers it, in the categories of
 * {@link landscapeKinds}, ordered by label within each, the rocks by size and „Palisady” from the palisade
 * a player builds, the first graphic of the wall row, to the open gates.
 */
export function objectCatalogue(
  { ir, content, uiString }: CatalogueContent,
  words: CatalogueWords,
  locale: string,
): readonly LandscapeEntry[] {
  const kinds = landscapeKinds(content);
  const graphicOf = new Map<string, ContentSet['landscapeGfx'][number]>();
  for (const graphic of content.landscapeGfx) {
    if (graphic.editName !== undefined && !graphicOf.has(graphic.editName))
      graphicOf.set(graphic.editName, graphic);
  }
  const chests = chestKindByLogicType(ir);
  const walls = playerWallRows(ir);
  const piles = groundGoodByObjectName(ir);
  const harvests = harvestGoodByObjectName(ir);
  const stages = new Set(
    content.gatheringPipeline.flatMap((pipeline) => [
      ...(pipeline.pickup?.gfxIndices ?? []),
      ...(pipeline.store?.gfxIndices ?? []),
    ]),
  );
  const goodType = new Map(content.goods.map((good) => [good.id, good.typeId]));
  const goodName = (id: string | undefined): string[] => {
    const type = goodType.get(id ?? '');
    return type === undefined ? [] : [goodLabel(content, type)];
  };
  // The goods each graphic stands for as a gathering stage: a deposit, an ore, a felled trunk.
  const stageGoods = new Map<number, string[]>();
  for (const pipeline of content.gatheringPipeline)
    for (const stage of [pipeline.harvest, pipeline.pickup, pipeline.store])
      for (const index of stage?.gfxIndices ?? [])
        stageGoods.set(index, [...(stageGoods.get(index) ?? []), pipeline.goodId]);
  const logicKinds = new Map(content.landscape.map((row) => [row.typeId, row.id]));
  const displacementSets = displacementSetsOf(content.landscapeGfx);
  const chestHighest = Math.max(...CHEST_TYPES);
  const hud = messages().hud;
  // The game builds a player's palisade of the wall row's first graphic.
  const builtPost = content.landscapeGfx.find(
    (graphic) => walls.get(graphic.logicType)?.logicId === WALL_LOGIC_ID,
  );
  const builtFamily = builtPost?.editName === undefined ? null : familyOf(builtPost.editName);
  const wallPlace = (name: string, logicId: string): WallPlace =>
    logicId === CLOSED_GATE_LOGIC_ID
      ? 'closed'
      : logicId === OPEN_GATE_LOGIC_ID
        ? 'open'
        : name === builtPost?.editName
          ? 'built'
          : familyOf(name) === builtFamily
            ? 'variant'
            : 'post';
  const named = [...kinds.values()].map((kind) => {
    const graphic = graphicOf.get(kind.name);
    const logicType = graphic?.logicType ?? -1;
    const chest = chests.get(logicType);
    const wall = walls.get(logicType);
    const pile = goodType.get(piles.get(kind.name) ?? '');
    const harvestId = harvests.get(kind.name)?.goodId;
    const harvest = goodType.get(harvestId ?? '');
    const gameName =
      chest !== undefined
        ? chestName(uiString, chest)
        : wall !== undefined
          ? wall.logicId === WALL_LOGIC_ID
            ? hud.palisade
            : hud.gate
          : pile !== undefined
            ? goodLabel(content, pile)
            : harvest !== undefined
              ? resourceName(content, uiString, harvest)
              : null;
    const level: LevelField =
      chest !== undefined
        ? { kind: 'chest', chest }
        : wall !== undefined
          ? { kind: 'condition' }
          : kind.states <= 1
            ? { kind: 'fixed' }
            : pile !== undefined
              ? { kind: 'pile' }
              : (kind.category === 'rocks' || kind.category === 'deposits') && harvest !== undefined
                ? { kind: 'amount', good: goodLabel(content, harvest), goodId: harvestId ?? '' }
                : kind.grows || harvest !== undefined
                  ? { kind: 'growth' }
                  : { kind: 'size' };
    const group: KindGroup | null =
      kind.category === 'plants'
        ? plantGroupOf(logicKinds.get(logicType) ?? '', familyOf(kind.name))
        : kind.category !== 'other' && kind.category !== 'decor'
          ? null
          : otherGroupOf(
              {
                gathered: stages.has(graphic?.index ?? -1),
                editGroups: graphic?.editGroups ?? [],
                family: familyOf(kind.name),
              },
              kind.category === 'decor',
            );
    const bodyCells = fullStateBlockAreaCells(graphic?.walkBlockAreas).length;
    return {
      wall: wall === undefined ? null : wallPlace(kind.name, wall.logicId),
      axis: wall !== undefined && wall.logicId !== WALL_LOGIC_ID ? gateAxis(graphic?.walkBlockAreas) : null,
      // A graphic without a picture or a body is nothing in the game, whatever its family.
      unseen: (graphic?.frames ?? []).length === 0 && bodyCells === 0,
      kind: chest === undefined ? kind : { ...kind, highest: chestHighest },
      gameName,
      level,
      group,
      rarelyPlaced: graphic !== undefined && hiddenGraphic(graphic, displacementSets),
      size: kind.category === 'rocks' ? rockSize(bodyCells) : null,
      bodyCells,
    };
  });
  // A kind takes the game's name no other kind shares, else its family's word; one without a word
  // takes the game's name it shares only with kinds that have one, numbered among those left without.
  const families = familyLabels(
    named.map(({ kind, unseen }) => (unseen ? '' : kind.name)),
    words.names,
  );
  const sharing = new Map<string, number>();
  const unnamedSharing = new Map<string, number>();
  for (const [at, { gameName }] of named.entries()) {
    if (gameName === null) continue;
    sharing.set(gameName, (sharing.get(gameName) ?? 0) + 1);
    if (families[at] === null) unnamedSharing.set(gameName, (unnamedSharing.get(gameName) ?? 0) + 1);
  }
  const numbered = new Map<string, number>();
  const labelOf = (gameName: string | null, family: string | null, graphic: string): string => {
    if (gameName !== null && sharing.get(gameName) === 1) return gameName;
    if (family !== null) return family;
    if (gameName === null) return graphic;
    if (unnamedSharing.get(gameName) === 1) return gameName;
    const number = (numbered.get(gameName) ?? 0) + 1;
    numbered.set(gameName, number);
    return formatMessage(words.names.numbered, { name: gameName, number });
  };
  const { palisades } = words;
  const variants = named
    .filter((entry) => entry.wall === 'variant')
    .map(({ kind }) => kind.name)
    .sort();
  const entries = named.map(({ axis, unseen, ...entry }, at): LandscapeEntry => {
    const { kind, gameName } = entry;
    const family = families[at] ?? null;
    // A palisade's pieces take their family's word, as the other kinds do, else the game's name.
    const wallName = familyWordOf(kind.name, words.names) ?? gameName ?? kind.name;
    const plain = unseen
      ? palisades.unseen
      : entry.wall === 'built'
        ? wallName
        : entry.wall === 'variant'
          ? formatMessage(palisades.variant, {
              name: wallName,
              number: variants.indexOf(kind.name) + FIRST_OTHER_VARIANT,
            })
          : labelOf(gameName, family, kind.name);
    // A gate's family word names it, open or closed; its axis tells the three apart.
    const label =
      axis === null ? plain : formatMessage(palisades.axis, { name: wallName, axis: palisades.axes[axis] });
    const category = words.categories[kind.category];
    const group = entry.group === null ? '' : words.groups[entry.group];
    const search = {
      name: textWords(`${label} ${gameName ?? ''} ${familySynonyms(kind.name, words.names)}`),
      graphic: textWords(kind.name),
      category: textWords(`${category.label} ${category.words} ${group}`),
    };
    return { thing: 'landscape', ...entry, label, search, alike: null, drawnAs: null };
  });
  const goods = new Map(
    [...kinds.keys()].map((name): [string, KindGoods] => {
      const pile = piles.get(name);
      const stages = stageGoods.get(graphicOf.get(name)?.index ?? -1) ?? [];
      return [name, { pile: goodName(pile)[0] ?? null, names: new Set([pile, ...stages].flatMap(goodName)) }];
    }),
  );
  const alikeEntries = withAlikes(entries, pictureKeys(ir), goods);
  const compare = compareLabels(locale);
  const order = (entry: LandscapeEntry): number => OBJECT_CATEGORIES.indexOf(entry.kind.category);
  return alikeEntries.sort(
    (a, b) =>
      order(a) - order(b) ||
      (a.wall !== null && b.wall !== null ? WALL_ORDER[a.wall] - WALL_ORDER[b.wall] : 0) ||
      (a.size !== null && b.size !== null ? a.bodyCells - b.bodyCells : 0) ||
      compare(a.label, b.label),
  );
}

/** Each graphic's picture as the game draws it, by name: its bob set, palette and every state's bobs. */
function pictureKeys(ir: ContentIr): ReadonlyMap<string, string> {
  const keys = new Map<string, string>();
  for (const row of ir.landscapeGfx ?? []) {
    if (row.editName === undefined || keys.has(row.editName)) continue;
    const states = (row.frames ?? []).map((frame) => frame.bobIds.join(',')).join(';');
    keys.set(row.editName, `${row.bmd ?? ''}|${row.paletteName ?? ''}|${states}`);
  }
  return keys;
}

/** The game's names of the goods a kind stands for: the good it piles, if any, and that good with the
 *  goods of the gathering stages that draw its graphic. */
interface KindGoods {
  readonly pile: string | null;
  readonly names: ReadonlySet<string>;
}

/** `entries` with the kind each draws the picture of, where the first kind of a picture is another thing
 *  the game names otherwise, and the good whose pile that first kind is, where the entry holds none of it.
 *  The first record of a picture owns it: the pack's later records copy it as a stand-in. */
function withAlikes(
  entries: readonly LandscapeEntry[],
  keys: ReadonlyMap<string, string>,
  goods: ReadonlyMap<string, KindGoods>,
): LandscapeEntry[] {
  const owners = new Map<string, LandscapeEntry>();
  return entries.map((entry) => {
    const key = keys.get(entry.kind.name);
    if (key === undefined) return entry;
    const owner = owners.get(key);
    if (owner === undefined) {
      owners.set(key, entry);
      return entry;
    }
    const other = owner.gameName !== null && entry.gameName !== owner.gameName;
    const pile = goods.get(owner.kind.name)?.pile ?? null;
    const drawnAs = pile !== null && goods.get(entry.kind.name)?.names.has(pile) !== true ? pile : null;
    return other || drawnAs !== null ? { ...entry, alike: other ? owner.label : null, drawnAs } : entry;
  });
}

/**
 * The animal species of the content that live and that the game draws, each once as the game names it
 * and ordered by that name, and the fish shoal: what „Zwierzęta” and „Ławice ryb” offer. A species
 * without a living record, as the butterflies, the game never simulates, and one without a look,
 * as the dromedaries (`ANIMAL_PALETTE_BY_TRIBE`), would stand on the map unseen, so the catalogue leaves
 * both out.
 */
export function unitEntries(
  content: ContentSet,
  words: CatalogueWords & { readonly shoal: string },
  locale: string,
): readonly (HerdEntry | ShoalEntry)[] {
  const slugs = new Map(content.tribes.map((tribe) => [tribe.typeId, tribe.id]));
  const categoryWords = (category: ObjectCategory): readonly string[] => {
    const { label, words: everyday } = words.categories[category];
    return textWords(`${label} ${everyday}`);
  };
  const herds = new Map<string, HerdEntry>();
  for (const animal of content.animals) {
    const species = slugs.get(animal.tribeType);
    const lives = (animal.hitpointsAdult ?? 0) > 0 && ANIMAL_PALETTE_BY_TRIBE.has(animal.tribeType);
    if (species === undefined || herds.has(species) || !lives) continue;
    const label = creatureName(content, animal.tribeType);
    herds.set(species, {
      thing: 'herd',
      species,
      label,
      livestock: animal.catchable,
      search: { name: textWords(label), graphic: textWords(species), category: categoryWords('animals') },
    });
  }
  const compare = compareLabels(locale);
  const shoal: ShoalEntry = {
    thing: 'shoal',
    label: words.shoal,
    search: { name: textWords(words.shoal), graphic: [], category: categoryWords('fish') },
  };
  return [...[...herds.values()].sort((a, b) => compare(a.label, b.label)), shoal];
}

/** A kind of a people by the game's name. */
export interface PeopleKind {
  readonly slug: string;
  readonly name: string;
  readonly tribe: string;
}

/** What „Budynki”, „Ludzie”, „Wehikuły” and „Drogowskazy” list, each kind by the game's name. */
export interface OwnedKinds {
  readonly buildings: readonly PeopleKind[];
  /** The wonders, which „Budynki” lists apart. */
  readonly wonders: readonly PeopleKind[];
  /** The soldier classes of each people, which „Ludzie” lists first and apart. */
  readonly soldiers: readonly PeopleKind[];
  /** The other trades of each people. */
  readonly people: readonly PeopleKind[];
  /** The life stages of each people, youngest first, which „Ludzie” lists apart in that order. */
  readonly stages: readonly PeopleKind[];
  /** The heroes of each people, which „Ludzie” lists apart. */
  readonly heroes: readonly PeopleKind[];
  /** The monsters, which „Ludzie” lists apart. */
  readonly monsters: readonly PeopleKind[];
  readonly vehicles: readonly PeopleKind[];
  readonly signpost: string;
  /** The game's name of a people by its slug. */
  readonly peopleName: (tribe: string) => string;
}

/** The categories whose kinds are of a people, which the nation switch narrows. */
export const NATION_CATEGORIES: ReadonlySet<ObjectCategory> = new Set(['buildings', 'people', 'vehicles']);

/** Whether `entry` shows while the nation switch stands on people `nation`: a kind of no people, a hero,
 *  a monster and a wonder always. */
export const ofNation = (entry: CatalogueEntry, nation: string): boolean =>
  entry.thing !== 'owned' ||
  entry.tribe === '' ||
  entry.tribe === nation ||
  (entry.group !== null && EVERY_NATION.has(entry.group));

/**
 * The kinds of the units a seat owns: the buildings each playable people raises and the wonders, the soldier
 * classes, the other trades and the life stages of each people, the heroes of each and the monsters, the vehicles of each people, and the
 * signpost, by the game's name and ordered by it within its kind, the life stages by age; search finds them
 * by that name, their slug and their category's and part's words.
 */
export function ownedEntries(
  kinds: OwnedKinds,
  words: CatalogueWords,
  locale: string,
): readonly OwnedEntry[] {
  const compare = compareLabels(locale);
  const headings: Readonly<Record<OwnedGroup, string>> = {
    soldier: words.soldiers,
    stage: words.stages,
    hero: words.heroes,
    monster: words.monsters,
    wonder: words.wonders,
  };
  const entriesOf = (
    kind: OwnedKind,
    rows: readonly PeopleKind[],
    group: OwnedGroup | null = null,
  ): OwnedEntry[] => {
    const { label, words: everyday } = words.categories[unitCategory(kind)];
    // A kind of a part is found by the heading it stands under too.
    const category = textWords(`${label} ${everyday} ${group === null ? '' : headings[group]}`);
    // The life stages stand by age, the rest by name.
    const ordered =
      group === 'stage' ? rows : [...rows].sort((a, b) => compare(a.name, b.name) || compare(a.slug, b.slug));
    return ordered.map((row) => ({
      thing: 'owned',
      kind,
      slug: row.slug,
      group,
      tribe: row.tribe,
      people: row.tribe === '' ? '' : kinds.peopleName(row.tribe),
      label: row.name,
      search: { name: textWords(row.name), graphic: textWords(row.slug.replace(/_/g, ' ')), category },
    }));
  };
  return [
    ...entriesOf('building', kinds.buildings),
    ...entriesOf('building', kinds.wonders, 'wonder'),
    ...entriesOf('person', kinds.soldiers, 'soldier'),
    ...entriesOf('person', kinds.stages, 'stage'),
    ...entriesOf('person', kinds.people),
    ...entriesOf('person', kinds.heroes, 'hero'),
    ...entriesOf('person', kinds.monsters, 'monster'),
    ...entriesOf('vehicle', kinds.vehicles),
    ...entriesOf('signpost', [{ slug: '', name: kinds.signpost, tribe: '' }]),
  ];
}

function rockSize(cells: number): RockSize {
  return cells <= SMALL_ROCK_CELLS ? 'small' : cells <= MEDIUM_ROCK_CELLS ? 'medium' : 'large';
}

/** A query's words as the catalogue reads them: split at underscores too, as graphic names are, so
 *  „gate_01” asks what „gate 01” does. */
export function objectSearchWords(query: string): readonly string[] {
  return searchWords(query.replace(/_/g, ' '));
}

/** What a part of an entry weighs where it finds a query word: its name over its graphic's name over
 *  its category's words. */
const PART_WEIGHTS = { name: 3, graphic: 2, category: 1 } as const;
/** The weights of a word's rank, so the kind of find outranks the part, which outranks the letters
 *  shared (a {@link wordRank} keeps the letters below its kind's scale). */
const FIND_WEIGHT = 1_000_000;
const PART_WEIGHT = 1000;

/** What a search finds: the entries it finds by their names, then those only their category finds. */
export interface CatalogueHits<Entry> {
  readonly byName: readonly Entry[];
  readonly byCategory: readonly Entry[];
}

/**
 * The entries `query` finds, best first, by the shared rule of {@link wordRank}: each of its words must
 * be found in the entry's name and everyday words, its graphic's name or its category's words. An entry
 * every word finds in its names comes first; one that needs its category comes apart. Within each, a
 * word's start ranks above its stem above a find inside a word, then the name above the graphic above the
 * category, then the letters shared, then the catalogue's order.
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
      for (const part of ['name', 'graphic', 'category'] as const) {
        const found = wordRank(entry.search[part], word);
        if (found === 0) continue;
        if (part !== 'category') inNames = true;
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
    byCategory: sorted.filter((hit) => !hit.byName).map(({ entry }) => entry),
  };
}
