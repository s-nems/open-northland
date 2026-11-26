import type { ContentSet } from '@open-northland/data';
import { type LandscapeKind, landscapeKinds, type ObjectCategory } from '@open-northland/editor/objects';
import type { ChestKind } from '@open-northland/sim';
import type { UiString } from '../../../../content/gui/gfx.js';
import type { ContentIr } from '../../../../content/ir/rows.js';
import { playerWallRows, WALL_LOGIC_ID } from '../../../../content/map/palisade-rows.js';
import {
  chestKindByLogicType,
  groundGoodByObjectName,
  harvestGoodByObjectName,
} from '../../../../content/map/resources.js';
import { messages } from '../../../../i18n/index.js';
import { goodLabel } from '../../../../view/unit-controls/action-hint/counted-label.js';
import { chestName, resourceName } from '../../../../view/unit-controls/action-hint/nature-name.js';

/**
 * What a kind's object level means and the values a placement offers (UI.md "Options"): one value for
 * a kind of one state and for a wall, whose level is its strength; else 1 to the kind's highest level
 * as its growth, the amount of a deposit's good, a pile's pieces or its size, or a chest's contents.
 */
export type LevelField =
  | { readonly kind: 'fixed' }
  | { readonly kind: 'growth' }
  | { readonly kind: 'amount'; readonly good: string }
  | { readonly kind: 'pile' }
  | { readonly kind: 'size' }
  | { readonly kind: 'chest'; readonly chest: ChestKind };

/** A chest's level is its contents type, 1 to 96 (FORMAT.md "Terrain document"). */
export const CHEST_CONTENTS_TYPES = 96;

/** A kind the catalogue offers. */
export interface CatalogueEntry {
  readonly kind: LandscapeKind;
  /** The tile's label: the game's name of the kind where no other kind shares it, else the graphic's
   *  own name. */
  readonly label: string;
  /** The game's name of what the graphic is, null where the game names it nowhere. */
  readonly gameName: string | null;
  readonly level: LevelField;
  /** What search matches, lower case: the label, the game's name, the graphic's name and its category's
   *  words. */
  readonly search: string;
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

/** The highest level the author may pick for `entry`. */
export function highestLevel(entry: CatalogueEntry): number {
  return entry.level.kind === 'chest' ? CHEST_CONTENTS_TYPES : entry.kind.highest;
}

/** The catalogue's content: the landscape rows and the joins the game reads them by. */
export interface CatalogueContent {
  readonly ir: ContentIr;
  readonly content: ContentSet;
  readonly uiString: UiString;
}

/**
 * Every landscape graphic of the content as the catalogue offers it, in the categories of
 * {@link landscapeKinds}, each named by the game where it names the graphic alone.
 */
export function objectCatalogue(
  { ir, content, uiString }: CatalogueContent,
  categories: Readonly<Record<ObjectCategory, CategoryWords>>,
): readonly CatalogueEntry[] {
  const kinds = landscapeKinds(content);
  const chests = chestKindByLogicType(ir);
  const walls = playerWallRows(ir);
  const piles = groundGoodByObjectName(ir);
  const harvests = harvestGoodByObjectName(ir);
  const goodType = new Map(content.goods.map((good) => [good.id, good.typeId]));
  const hud = messages().hud;
  const named = content.landscapeGfx.flatMap((graphic) => {
    const kind = graphic.editName === undefined ? undefined : kinds.get(graphic.editName);
    if (kind === undefined || graphic.editName === undefined) return [];
    const chest = chests.get(graphic.logicType);
    const wall = walls.get(graphic.logicType);
    const pile = goodType.get(piles.get(kind.name) ?? '');
    const harvest = goodType.get(harvests.get(kind.name)?.goodId ?? '');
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
              ? { kind: 'amount', good: goodLabel(content, harvest) }
              : kind.category === 'trees' || harvest !== undefined
                ? { kind: 'growth' }
                : { kind: 'size' };
    return [{ kind, gameName, level }];
  });
  const sharing = new Map<string, number>();
  for (const { gameName } of named)
    if (gameName !== null) sharing.set(gameName, (sharing.get(gameName) ?? 0) + 1);
  return named.map(({ kind, gameName, level }) => {
    const label = gameName !== null && sharing.get(gameName) === 1 ? gameName : kind.name;
    const category = categories[kind.category];
    const search = [label, gameName ?? '', kind.name, category.label, category.words].join(' ');
    return { kind, label, gameName, level, search: search.toLocaleLowerCase() };
  });
}

/** The entries `query` matches: each of its words in an entry's search text, in any order. */
export function searchCatalogue(
  entries: readonly CatalogueEntry[],
  query: string,
  locale: string,
): readonly CatalogueEntry[] {
  const words = query
    .toLocaleLowerCase(locale)
    .split(/\s+/)
    .filter((word) => word !== '');
  return entries.filter((entry) => words.every((word) => entry.search.includes(word)));
}
