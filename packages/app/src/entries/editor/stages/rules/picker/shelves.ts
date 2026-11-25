import {
  type CatalogueEntry,
  COMMON_GOALS,
  COMMON_RESULTS,
  catalogueEntries,
  entryFacts,
  RULE_CATEGORIES,
  type RuleCategory,
} from '@open-northland/editor/rules';

/** A table of the picker: conditions or actions. */
export type PickerTable = 'goals' | 'results';

/** A list on the picker's left: „Najczęstsze”, a category, „Wszystkie”. */
export type Shelf = 'common' | RuleCategory | 'all';

export interface ShelfView {
  readonly shelf: Shelf;
  readonly entries: readonly CatalogueEntry[];
}

/** The shelves of `table` with what each holds (UI.md "Picker"): „Najczęstsze” first, then each
 *  category that holds an entry of the table, in RULES.md order, then „Wszystkie”. */
export function shelvesOf(table: PickerTable): readonly ShelfView[] {
  const all = catalogueEntries(table);
  const categories = RULE_CATEGORIES.map((category) => ({
    shelf: category,
    entries: all.filter((entry) => entryFacts(entry).category === category),
  })).filter(({ entries }) => entries.length > 0);
  return [
    { shelf: 'common', entries: table === 'goals' ? COMMON_GOALS : COMMON_RESULTS },
    ...categories,
    { shelf: 'all', entries: all },
  ];
}
