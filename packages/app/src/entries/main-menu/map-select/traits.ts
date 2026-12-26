import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { MAP_TRAIT_VALUES, type MapTraitLabel, type MapTraits } from '@open-northland/data';
import { messages } from '@open-northland/i18n';

export const TRAIT_LABELS = Object.keys(MAP_TRAIT_VALUES) as readonly MapTraitLabel[];

/** The chosen value of each label a list filters by. */
export type TraitFilter = Readonly<Partial<Record<MapTraitLabel, string>>>;

export interface TraitChoice {
  readonly value: string;
  readonly text: string;
  readonly count: number;
}

/** The words of one label's values, by value. */
function valueWords(label: MapTraitLabel): Readonly<Record<string, string>> {
  return messages().mainMenu.mapSelect.traits[label];
}

function traitsMatch(traits: MapTraits, filter: TraitFilter): boolean {
  return TRAIT_LABELS.every((label) => filter[label] === undefined || traits[label] === filter[label]);
}

/** Whether the row plays a map with every chosen label: its own, or one of the modes it offers. */
export function hasTraits(item: MapSelectItem, filter: TraitFilter): boolean {
  return [item, ...item.modes].some((played) => traitsMatch(played.traits, filter));
}

/** The values of `label` that some of `items` carry, with how many do. The value `chosen` stays listed
 *  when none does, so the bar still names what it filters by. */
export function traitChoices(
  items: readonly MapSelectItem[],
  label: MapTraitLabel,
  chosen: string | undefined,
): readonly TraitChoice[] {
  const words = valueWords(label);
  return MAP_TRAIT_VALUES[label]
    .map((value) => ({
      value,
      text: words[value] ?? value,
      count: items.filter((item) => hasTraits(item, { [label]: value })).length,
    }))
    .filter((choice) => choice.count > 0 || choice.value === chosen);
}

/** The labels of a row, as the card lists them: each a caption and its value, or the values of every mode
 *  the row offers, its own first. */
export function traitLines(
  item: MapSelectItem,
): readonly { readonly caption: string; readonly value: string }[] {
  const captions = messages().mainMenu.mapSelect.traitCaptions;
  const lines = TRAIT_LABELS.flatMap((label) => {
    const words = valueWords(label);
    const values = [item, ...item.modes].flatMap(({ traits }) => traits[label] ?? []);
    if (values.length === 0) return [];
    const value = [...new Set(values)].map((each) => words[each] ?? each).join(', ');
    return [{ caption: captions[label], value }];
  });
  const { year } = item.traits;
  return year === undefined ? lines : [...lines, { caption: captions.year, value: String(year) }];
}
