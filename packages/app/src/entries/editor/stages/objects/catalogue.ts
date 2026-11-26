import { type ContentSet, fullStateBlockAreaCells } from '@open-northland/data';
import {
  type LandscapeKind,
  landscapeKinds,
  OBJECT_CATEGORIES,
  type ObjectCategory,
} from '@open-northland/editor/objects';
import { type ChestKind, systems } from '@open-northland/sim';
import type { UiString } from '../../../../content/gui/gfx.js';
import type { ContentIr } from '../../../../content/ir/rows.js';
import { playerWallRows, WALL_LOGIC_ID } from '../../../../content/map/palisade-rows.js';
import {
  chestKindByLogicType,
  groundGoodByObjectName,
  harvestGoodByObjectName,
} from '../../../../content/map/resources.js';
import { compareLabels, formatMessage, messages } from '../../../../i18n/index.js';
import { goodLabel } from '../../../../view/unit-controls/action-hint/counted-label.js';
import { chestName, resourceName } from '../../../../view/unit-controls/action-hint/nature-name.js';
import { type FamilyWords, familyLabels } from './names.js';

/**
 * What a kind's object level means and the values a placement offers (UI.md "Options"): one value for
 * a kind of one state and for a wall, whose level is its strength; else 1 to the kind's highest level
 * as its growth, the amount of a deposit's good, a pile's pieces or its size, or a chest's contents.
 */
export type LevelField =
  | { readonly kind: 'fixed' }
  | { readonly kind: 'growth' }
  | { readonly kind: 'amount'; readonly good: string; readonly goodId: string }
  | { readonly kind: 'pile' }
  | { readonly kind: 'size' }
  | { readonly kind: 'chest'; readonly chest: ChestKind };

/** The parts „Inne” shows apart, in their order: chests and goods, walls and gates, decor, the rest. */
export const OTHER_GROUPS = ['chests', 'walls', 'decor', 'rest'] as const;
export type OtherGroup = (typeof OTHER_GROUPS)[number];

/** A rock's size by the ground its body takes. */
export type RockSize = 'small' | 'medium' | 'large';
/** The most body cells of a small and of a medium rock. Editor design values over the content's rocks,
 *  whose bodies take 4 to 7 cells. */
const SMALL_ROCK_CELLS = 4;
const MEDIUM_ROCK_CELLS = 5;

/** The edit groups of graphics an author rarely places, shown only with „Pokaż wszystkie”: the
 *  players' signs, soldiers and markers the game draws for buildings, the engine's dummies and the
 *  debris a ruin leaves. A graphic with a timed end (a falling tree, bones) is hidden too. */
const RARELY_PLACED_GROUPS: ReadonlySet<string> = new Set(['misc_signs', '_debug', 'ruins_debris']);

/** A kind the catalogue offers. */
export interface CatalogueEntry {
  /** The kind, whose highest level a chest takes from the game's chest contents. */
  readonly kind: LandscapeKind;
  /** The tile's label: the game's name of the kind where no other kind shares it, else its family's
   *  word with its number, else the graphic's own name. */
  readonly label: string;
  /** The game's name of what the graphic is, null where the game names it nowhere. */
  readonly gameName: string | null;
  readonly level: LevelField;
  /** The part of „Inne” it shows in; null in the other categories. */
  readonly group: OtherGroup | null;
  /** Shown only with „Pokaż wszystkie”. */
  readonly rarelyPlaced: boolean;
  /** A rock's size; null for the other kinds. */
  readonly size: RockSize | null;
  /** The cells its body takes, which orders the rocks. */
  readonly bodyCells: number;
  /** What search matches: the label and the game's name, the graphic's name, the category's words, each
   *  as folded words. */
  readonly search: SearchWords;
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

/** The level a placement of `entry` takes unless the author picks another: the full-grown or full
 *  state, a chest's first contents type. */
export function defaultLevel(entry: CatalogueEntry): number {
  return entry.level.kind === 'chest' ? 1 : entry.kind.highest;
}

/** The catalogue's content: the landscape rows and the joins the game reads them by. */
export interface CatalogueContent {
  readonly ir: ContentIr;
  readonly content: ContentSet;
  readonly uiString: UiString;
}

/** The words the catalogue names and finds its kinds by. */
export interface CatalogueWords {
  readonly categories: Readonly<Record<ObjectCategory, CategoryWords>>;
  /** The headings of „Inne”'s parts, which search finds a part's kinds by too. */
  readonly groups: Readonly<Record<OtherGroup, string>>;
  readonly names: FamilyWords;
}

/** The highest chest contents type the game's chest table names (FORMAT.md "Terrain document"). */
function highestChestContents(): number {
  return Math.max(...systems.CHEST_CONTENTS.keys());
}

/**
 * Every landscape kind of the content as the catalogue offers it, in the categories of
 * {@link landscapeKinds}, ordered by label within each and the rocks by size.
 */
export function objectCatalogue(
  { ir, content, uiString }: CatalogueContent,
  words: CatalogueWords,
  locale: string,
): readonly CatalogueEntry[] {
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
  const chestHighest = highestChestContents();
  const hud = messages().hud;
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
        : wall !== undefined || kind.states <= 1
          ? { kind: 'fixed' }
          : pile !== undefined
            ? { kind: 'pile' }
            : (kind.category === 'rocks' || kind.category === 'deposits') && harvest !== undefined
              ? { kind: 'amount', good: goodLabel(content, harvest), goodId: harvestId ?? '' }
              : kind.category === 'trees' || harvest !== undefined
                ? { kind: 'growth' }
                : { kind: 'size' };
    const goods = chest !== undefined || pile !== undefined || stages.has(graphic?.index ?? -1);
    const group: OtherGroup | null =
      kind.category !== 'other'
        ? null
        : goods
          ? 'chests'
          : kind.ownable
            ? 'walls'
            : kind.ground.anywhere
              ? 'decor'
              : 'rest';
    const bodyCells = fullStateBlockAreaCells(graphic?.walkBlockAreas).length;
    return {
      kind: chest === undefined ? kind : { ...kind, highest: chestHighest },
      gameName,
      level,
      group,
      rarelyPlaced:
        graphic?.stageEndTarget !== undefined ||
        (graphic?.editGroups ?? []).some((editGroup) => RARELY_PLACED_GROUPS.has(editGroup)),
      size: kind.category === 'rocks' ? rockSize(bodyCells) : null,
      bodyCells,
    };
  });
  // A kind takes the game's name no other kind shares, else its family's word; one without a word
  // takes the game's name it shares only with kinds that have one, numbered among those left without.
  const families = familyLabels(
    named.map(({ kind }) => kind.name),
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
  const entries = named.map((entry, at): CatalogueEntry => {
    const { kind, gameName } = entry;
    const label = labelOf(gameName, families[at] ?? null, kind.name);
    const category = words.categories[kind.category];
    const group = entry.group === null ? '' : words.groups[entry.group];
    const search = {
      name: foldedWords(`${label} ${gameName ?? ''}`, locale),
      graphic: foldedWords(kind.name, locale),
      category: foldedWords(`${category.label} ${category.words} ${group}`, locale),
    };
    return { ...entry, label, search };
  });
  const compare = compareLabels(locale);
  const order = (entry: CatalogueEntry): number => OBJECT_CATEGORIES.indexOf(entry.kind.category);
  return entries.sort(
    (a, b) =>
      order(a) - order(b) ||
      (a.size !== null && b.size !== null ? a.bodyCells - b.bodyCells : 0) ||
      compare(a.label, b.label),
  );
}

function rockSize(cells: number): RockSize {
  return cells <= SMALL_ROCK_CELLS ? 'small' : cells <= MEDIUM_ROCK_CELLS ? 'medium' : 'large';
}

/** The letters a fold reads as other letters: those Unicode does not decompose. */
const FOLDED_LETTERS: Readonly<Record<string, string>> = { ł: 'l', ß: 'ss' };

/** `text` in lower case without its diacritics, so „Złoto” and „zloto” read alike. */
export function folded(text: string, locale: string): string {
  return text
    .toLocaleLowerCase(locale)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[łß]/g, (letter) => FOLDED_LETTERS[letter] ?? letter);
}

function foldedWords(text: string, locale: string): string[] {
  return folded(text, locale)
    .split(/[\s_,.()·-]+/)
    .filter((word) => word !== '');
}

/** A query word of five letters or more also finds words that share it but for its last letter, of
 *  seven or more but for its last two, so a plural finds the singular („skały” finds „skała”,
 *  „skrzynie” finds „skrzynia”) while „drzwi” leaves „drzewa” alone. */
const STEMS = [
  { from: 7, drops: 2 },
  { from: 5, drops: 1 },
] as const;
/** Scripts written without spaces between words, where a query word may stand inside a word. */
const UNSPACED = /[぀-ヿ㐀-鿿豈-﫿]/u;

/** How far `query` and the best of an entry's `words` agree: the letters they share from the start,
 *  when that covers the query or, for a long one, its stem (or the query stands inside a word of a script
 *  written without spaces); 0 where none does. */
function agreement(words: readonly string[], query: string): number {
  const needed = query.length - (STEMS.find(({ from }) => query.length >= from)?.drops ?? 0);
  const inside = UNSPACED.test(query);
  let best = 0;
  for (const word of words) {
    let shared = 0;
    while (shared < query.length && word[shared] === query[shared]) shared++;
    if (shared >= needed || (inside && word.includes(query))) best = Math.max(best, Math.max(shared, 1));
  }
  return best;
}

/** What a part of an entry weighs where it finds a query word: its name over its graphic's name over
 *  its category's words, whatever the letters shared. */
const PART_WEIGHTS = { name: 3, graphic: 2, category: 1 } as const;
/** More letters than any query word shares, so a part's weight always outranks them. */
const WEIGHT_SCALE = 1000;

/**
 * The entries `query` finds, best first: each of its words, folded, must start a word of the entry's
 * name, its graphic's name or its category's words, or share its stem with one. Where some entry is found
 * by its names alone, only those are; the category's words find kinds only when no name does. An entry
 * ranks by the part each word was found in, the name first, then by the letters shared, then by the
 * catalogue's order.
 */
export function searchCatalogue(
  entries: readonly CatalogueEntry[],
  query: string,
  locale: string,
): readonly CatalogueEntry[] {
  const words = folded(query, locale)
    .split(/\s+/)
    .filter((word) => word !== '');
  const ranked: {
    readonly entry: CatalogueEntry;
    readonly rank: number;
    readonly at: number;
    readonly byName: boolean;
  }[] = [];
  for (const [at, entry] of entries.entries()) {
    let rank = 0;
    let byName = true;
    for (const word of words) {
      let best = 0;
      for (const part of ['name', 'graphic', 'category'] as const) {
        const shared = agreement(entry.search[part], word);
        if (shared > 0) best = Math.max(best, PART_WEIGHTS[part] * WEIGHT_SCALE + shared);
      }
      if (best === 0) {
        rank = -1;
        break;
      }
      if (best < PART_WEIGHTS.graphic * WEIGHT_SCALE) byName = false;
      rank += best;
    }
    if (rank >= 0) ranked.push({ entry, rank, at, byName });
  }
  const named = ranked.filter((hit) => hit.byName);
  return (named.length > 0 ? named : ranked)
    .sort((a, b) => b.rank - a.rank || a.at - b.at)
    .map(({ entry }) => entry);
}
