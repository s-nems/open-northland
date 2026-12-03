import { type ContentSet, fullStateBlockAreaCells } from '@open-northland/data';
import {
  type BuildingHouse,
  displacementSetsOf,
  hiddenGraphic,
  type KindGroup,
  landscapeKinds,
  OBJECT_CATEGORIES,
  type ObjectCategory,
  otherGroupOf,
  plantGroupOf,
  unitCategory,
} from '@open-northland/editor/objects';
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
import { compareLabels, formatMessage, messages } from '../../../../i18n/index.js';
import { goodLabel } from '../../../../view/unit-controls/action-hint/counted-label.js';
import {
  chestName,
  creatureName,
  resourceName,
} from '../../../../view/unit-controls/action-hint/nature-name.js';
import { textWords } from '../../../controls/search-words.js';
import type {
  CategoryWords,
  HerdEntry,
  LandscapeEntry,
  LevelField,
  OwnedEntry,
  OwnedGroup,
  OwnedKind,
  RockSize,
  ShoalEntry,
  WallPlace,
} from './entries.js';
import { type FamilyWords, familyLabels, familyOf, familySynonyms, familyWordOf } from './names.js';

/** The most body cells of a small and of a medium rock. Editor design values over the content's rocks,
 *  whose bodies take 4 to 7 cells. */
const SMALL_ROCK_CELLS = 4;
const MEDIUM_ROCK_CELLS = 5;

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

/** The axis of a gate whose closed body takes `areas`, read from its top cell to its bottom cell. */
export function gateAxis(areas: Parameters<typeof fullStateBlockAreaCells>[0]): GateAxis {
  const cells = fullStateBlockAreaCells(areas);
  const top = cells.reduce((best, cell) => (cell.dy < best.dy ? cell : best), cells[0] ?? { dx: 0, dy: 0 });
  const bottom = cells.reduce((best, cell) => (cell.dy > best.dy ? cell : best), top);
  if (bottom.dy === top.dy) return 'level';
  return bottom.dx > top.dx ? 'falling' : 'rising';
}

/** The order of the places of „Palisady”. */
const WALL_ORDER: Readonly<Record<WallPlace, number>> = { built: 0, variant: 1, post: 2, closed: 3, open: 4 };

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
      kind,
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

/** A building type of a set by the game's name: the look „Postaw” puts it up as, how many looks the
 *  type has in the set, the set's name, which search finds it by, and a wonder's part. */
export interface SetKind extends PeopleKind {
  readonly house: BuildingHouse;
  readonly looks: number;
  readonly setName: string;
  readonly wonder: boolean;
}

/** What „Budynki”, „Ludzie”, „Wehikuły” and „Drogowskazy” list, each kind by the game's name. */
export interface OwnedKinds {
  /** The building types of each set, the sets in the pack's order. */
  readonly buildings: readonly SetKind[];
  /** The soldier classes of each people, which „Ludzie” lists first and apart. */
  readonly soldiers: readonly PeopleKind[];
  /** The other trades of each people. */
  readonly people: readonly PeopleKind[];
  /** The life stages of each people, youngest first, which „Ludzie” lists apart in that order. */
  readonly stages: readonly PeopleKind[];
  /** The heroes of each people, which „Ludzie” lists apart. */
  readonly heroes: readonly PeopleKind[];
  /** The monsters by species, which „Ludzie” lists apart. */
  readonly monsters: readonly PeopleKind[];
  readonly vehicles: readonly PeopleKind[];
  readonly signpost: string;
  /** The game's name of a people by its slug. */
  readonly peopleName: (tribe: string) => string;
}

/**
 * The kinds of the units a seat owns: the building types of each set, the sets in the pack's order; the
 * soldier classes, the other trades and the life stages of each people, the heroes of each and the
 * monsters, the vehicles of each people, and the signpost. Each is named by the game and ordered by that
 * name within its kind or set, the life stages by age; search finds them by that name, their slug and
 * their category's, part's and set's words.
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
      house: null,
      looks: 0,
      search: { name: textWords(row.name), graphic: textWords(row.slug.replace(/_/g, ' ')), category },
    }));
  };
  const { label, words: everyday } = words.categories.buildings;
  // The sets keep the pack's order, the types of each stand by name.
  const setOrder = new Map<string, number>();
  for (const row of kinds.buildings)
    if (!setOrder.has(row.house.set)) setOrder.set(row.house.set, setOrder.size);
  const setAt = (row: SetKind): number => setOrder.get(row.house.set) ?? 0;
  const buildingRows = [...kinds.buildings].sort(
    (a, b) => setAt(a) - setAt(b) || compare(a.name, b.name) || compare(a.slug, b.slug),
  );
  const buildings = buildingRows.map((row): OwnedEntry => {
    const group: OwnedGroup | null = row.wonder ? 'wonder' : null;
    const heading = group === null ? '' : headings[group];
    return {
      thing: 'owned',
      kind: 'building',
      slug: row.slug,
      group,
      tribe: row.tribe,
      people: row.tribe === '' ? '' : kinds.peopleName(row.tribe),
      label: row.name,
      house: row.house,
      looks: row.looks,
      search: {
        name: textWords(row.name),
        graphic: textWords(row.slug.replace(/_/g, ' ')),
        category: textWords(`${label} ${everyday} ${row.setName} ${heading}`),
      },
    };
  });
  return [
    ...buildings,
    ...entriesOf('person', kinds.soldiers, 'soldier'),
    ...entriesOf('person', kinds.stages, 'stage'),
    ...entriesOf('person', kinds.people),
    ...entriesOf('person', kinds.heroes, 'hero'),
    ...entriesOf('monster', kinds.monsters, 'monster'),
    ...entriesOf('vehicle', kinds.vehicles),
    ...entriesOf('signpost', [{ slug: '', name: kinds.signpost, tribe: '' }]),
  ];
}

function rockSize(cells: number): RockSize {
  return cells <= SMALL_ROCK_CELLS ? 'small' : cells <= MEDIUM_ROCK_CELLS ? 'medium' : 'large';
}
