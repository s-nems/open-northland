import {
  groupHabitat,
  herdSowing,
  kindSowing,
  type LandscapeKind,
  type Sowing,
} from '@open-northland/editor/objects';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { countText, formatMessage } from '../../../../i18n/index.js';
import type { CatalogueEntry } from '../catalogue/entries.js';
import type { GroupEntry } from '../catalogue/groups.js';
import { type PresetEntry, presetGrows } from '../catalogue/presets.js';

/** What the brush of „Postaw” sows and how its words name it: a preset's mix, or one kind alone. */
export interface BrushSource {
  /** The same for the same choice, which the estimate's memo and „Skład” key on. */
  readonly key: string;
  readonly label: string;
  readonly sowing: Sowing;
  /** The labels of its parts, which „Skład” shows; one kind alone has one. */
  readonly parts: readonly string[];
  /** Whether „Tylko tam, gdzie to rośnie” knows where it grows: a preset, or a kind a preset sows. */
  readonly habitat: boolean;
  /** Whether „Różny wiek” draws growth: one of its plants grows in stages. */
  readonly grows: boolean;
  /** How many things a stroke sowed, in words of the language `tag` names. */
  counted(count: number, tag: string): string;
  /** That it does not grow or lie `where`, a ground's words. */
  notOn(where: string): string;
}

type ObjectWords = EditorMessages['objects'];

/** The brush of `entry`'s preset; `kinds` are the content's landscape kinds by name. */
export function presetBrush(
  entry: PresetEntry,
  words: ObjectWords,
  kinds: ReadonlyMap<string, LandscapeKind>,
): BrushSource {
  const { preset } = entry;
  const { scatter } = words;
  const own = scatter.presets[preset.id];
  return {
    key: `preset:${preset.id}`,
    label: entry.label,
    sowing: preset,
    parts: entry.parts,
    habitat: preset.sows === 'landscape',
    grows: presetGrows(preset, kinds),
    counted: (count, tag) => countText(own.count, count, tag),
    notOn: (where) =>
      formatMessage(preset.category === 'plants' ? scatter.grows : scatter.lies, {
        things: own.things,
        where,
      }),
  };
}

/** The brush of `entry`'s group: a stroke draws each thing it sows from the group's items. A group whose
 *  every item stands only on water is placed singly only, as such a kind alone is. */
export function groupBrush(
  entry: GroupEntry,
  words: ObjectWords,
): BrushSource | { readonly refusal: string } {
  const { scatter } = words;
  const { group } = entry;
  if (group.items.every(({ kind }) => !kind.ground.anywhere && !kind.ground.land))
    return { refusal: scatter.landOff };
  const thing = entry.label;
  return {
    key: `group:${group.category}:${group.name}`,
    label: thing,
    sowing: entry.sowing,
    parts: entry.parts,
    habitat: groupHabitat(group),
    // Each item stands at its own level, which „Różny wiek” leaves alone.
    grows: false,
    counted: (count, tag) => countText(words.count[group.category], count, tag),
    notOn: (where) =>
      formatMessage(group.category === 'plants' ? scatter.kindGrows : scatter.kindLies, { thing, where }),
  };
}

/**
 * The brush of one kind alone, `level` being a herd's size and `owner` its player, wild with null; for the
 * shoal, `fishing`'s. A building, a
 * person, a vehicle or a signpost and a kind that never stands on land are placed singly only: their
 * reason why instead. A unit stands only where the game's load rules let it, which a sowing does not ask.
 */
export function kindBrush(
  entry: CatalogueEntry,
  level: number,
  owner: number | null,
  words: ObjectWords,
  fishing: BrushSource,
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
      const { sowing, habitat } = kindSowing(kind);
      const thing = entry.label;
      return {
        key: `kind:${kind.name}`,
        label: thing,
        sowing,
        parts: [thing],
        habitat,
        grows: kind.grows && kind.highest > 1,
        counted: (count, tag) => countText(words.count[kind.category], count, tag),
        notOn: (where) =>
          formatMessage(kind.category === 'plants' ? scatter.kindGrows : scatter.kindLies, { thing, where }),
      };
    }
  }
}
