import {
  assortmentKey,
  herdSowing,
  kindSowing,
  type LevelDraw,
  type Sowing,
} from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { countText, formatMessage } from '../../../../i18n/index.js';
import type { AssortmentEntry } from '../catalogue/assortments.js';
import type { CatalogueEntry } from '../catalogue/entries.js';

/** What the brush of „Postaw” sows and how its words name it: a set, or one kind alone. */
export interface BrushSource {
  /** The same for the same choice, which the estimate's memo and „Skład” key on. */
  readonly key: string;
  readonly label: string;
  readonly sowing: Sowing;
  /** The labels of its parts, which „Skład” shows; one kind alone has one. */
  readonly parts: readonly string[];
  /** Whether „Tylko tam, gdzie to rośnie” knows where it grows: the habitat of a graphic it sows is known. */
  readonly habitat: boolean;
  /** Whether „Różny wiek” draws growth: a set one of whose plants grows in stages. A kind alone stands at
   *  the level „Wzrost” gives it, drawn with „Losowo”. */
  readonly grows: boolean;
  /** How many things a stroke sowed, in words of the language `tag` names. */
  counted(count: number, tag: string): string;
  /** That it does not grow or lie `where`, a ground's words. */
  notOn(where: string): string;
}

type ObjectWords = EditorMessages['objects'];

/** The brush of `entry`'s set. A set whose every graphic stands only on water is placed singly only, as
 *  such a kind alone is. */
export function assortmentBrush(
  entry: AssortmentEntry,
  words: ObjectWords,
): BrushSource | { readonly refusal: string } {
  return entry.waterOnly ? { refusal: words.scatter.landOff } : assortmentSource(entry, words);
}

/** What `entry`'s set sows and how its words name it, which single placing reads whether or not the set
 *  brushes. */
export function assortmentSource(entry: AssortmentEntry, words: ObjectWords): BrushSource {
  const { scatter } = words;
  const { sowing } = entry.assortment;
  return {
    key: assortmentKey(entry.assortment),
    label: entry.label,
    sowing,
    parts: entry.parts,
    habitat: entry.habitat,
    grows: entry.grows,
    counted: (count, tag) => countText(entry.count, count, tag),
    notOn: (where) =>
      formatMessage(sowing.section === 'plants' ? scatter.grows : scatter.lies, {
        things: entry.things,
        where,
      }),
  };
}

/**
 * The brush of one kind alone, `level` being a herd's size and `owner` its player, wild with null; a
 * landscape kind stands at a level drawn from `levels`, full grown without them; for the shoal,
 * `fishing`'s. A building, a
 * person, a vehicle or a signpost and a kind that never stands on land are placed singly only: their
 * reason why instead. A unit stands only where the game's load rules let it, which a sowing does not ask.
 */
export function kindBrush(
  entry: CatalogueEntry,
  level: number,
  owner: number | null,
  words: ObjectWords,
  fishing: BrushSource,
  levels?: readonly LevelDraw[],
): BrushSource | { readonly refusal: string } {
  const { scatter } = words;
  switch (entry.thing) {
    case 'owned':
      // People are laid as a squad by a drag of single placing, which keeps the game's ranks.
      return { refusal: entry.kind === 'person' ? scatter.peopleOff : scatter.ownedOff };
    case 'shoal':
      return fishing;
    case 'herd':
      return {
        key: `herd:${entry.species}:${level}:${owner ?? 'wild'}`,
        label: entry.label,
        sowing: herdSowing(entry.species, level, owner ?? undefined),
        parts: [entry.label],
        habitat: false,
        grows: false,
        counted: (count, tag) => countText(scatter.herds, count, tag),
        notOn: () => '',
      };
    case 'landscape': {
      const { kind } = entry;
      if (!kind.ground.anywhere && !kind.ground.land) return { refusal: scatter.landOff };
      const { sowing, habitat } = kindSowing(kind, levels);
      const thing = entry.label;
      return {
        key: `kind:${kind.name}:${levels?.map(({ level, weight }) => `${level}x${weight}`).join(',') ?? ''}`,
        label: thing,
        sowing,
        parts: [thing],
        habitat,
        grows: false,
        counted: (count, tag) => countText(words.count[kind.section], count, tag),
        notOn: (where) =>
          formatMessage(kind.section === 'plants' ? scatter.kindGrows : scatter.kindLies, { thing, where }),
      };
    }
  }
}
