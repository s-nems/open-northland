import {
  type CatalogueEntry,
  COMMON_GOALS,
  COMMON_RESULTS,
  catalogueEntries,
  entryFacts,
  familyOf,
  RULE_CATEGORIES,
  type RuleCategory,
} from './catalogue.js';

/** A table of the picker: conditions or actions. */
export type PickerTable = 'goals' | 'results';

/** A list on the picker's left: „Najczęstsze”, a category, „Wszystkie”. */
export type Shelf = 'common' | RuleCategory | 'all';

export interface ShelfView {
  readonly shelf: Shelf;
  /** What the shelf lists while nothing is typed: one entry of each family. */
  readonly entries: readonly CatalogueEntry[];
  /** What a search finds on the shelf: each kind of a family it lists, on its own. */
  readonly members: readonly CatalogueEntry[];
}

/** `entries` with one entry for each family they hold, where the family's first entry stands: its head
 *  where `entries` hold it, else its first kind among them. A shortcut is a family of its own. */
function folded(entries: readonly CatalogueEntry[]): readonly CatalogueEntry[] {
  const held: ReadonlySet<string> = new Set(entries.map((entry) => entry.kind));
  const standing = (entry: CatalogueEntry): string | null => {
    if (entry.table === 'shortcuts') return null;
    const kinds = familyOf(entry.table, entry.kind)?.kinds;
    if (kinds === undefined) return null;
    const head = kinds[0];
    return head !== undefined && held.has(head) ? head : (kinds.find((kind) => held.has(kind)) ?? null);
  };
  const seen = new Set<string>();
  return entries.flatMap((entry) => {
    const stands = standing(entry);
    if (stands === null) return [entry];
    if (seen.has(stands)) return [];
    seen.add(stands);
    return [{ ...entry, kind: stands } as CatalogueEntry];
  });
}

/** The shelves of `table` with what each holds: „Najczęstsze” first, then each category that holds an
 *  entry of the table, in {@link RULE_CATEGORIES} order, then „Wszystkie”. „Najczęstsze” lists its
 *  entries as they are. */
export function shelvesOf(table: PickerTable): readonly ShelfView[] {
  const all = catalogueEntries(table);
  const common = table === 'goals' ? COMMON_GOALS : COMMON_RESULTS;
  const categories = RULE_CATEGORIES.map((category) => {
    const members = all.filter((entry) => entryFacts(entry).category === category);
    return { shelf: category, entries: folded(members), members };
  }).filter(({ entries }) => entries.length > 0);
  return [
    { shelf: 'common', entries: common, members: common },
    ...categories,
    { shelf: 'all', entries: folded(all), members: all },
  ];
}
