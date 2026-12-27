import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { MAP_TRAIT_VALUES, type MapTraitLabel } from '@open-northland/data';
import { messages } from '@open-northland/i18n';

export const TRAIT_LABELS = Object.keys(MAP_TRAIT_VALUES) as readonly MapTraitLabel[];

/** The words of one label's values, by value. */
export function valueWords(label: MapTraitLabel): Readonly<Record<string, string>> {
  return messages().mainMenu.mapSelect.traits[label];
}

/** The labels of a row, as the card lists them: each a caption and its value, or the values of every mode
 *  the row offers, its own first. The year stands beside the map's author instead. */
export function traitLines(
  item: MapSelectItem,
): readonly { readonly caption: string; readonly value: string }[] {
  const captions = messages().mainMenu.mapSelect.traitCaptions;
  return TRAIT_LABELS.flatMap((label) => {
    const words = valueWords(label);
    const values = [item, ...item.modes].flatMap(({ traits }) => traits[label] ?? []);
    if (values.length === 0) return [];
    const value = [...new Set(values)].map((each) => words[each] ?? each).join(', ');
    return [{ caption: captions[label], value }];
  });
}
