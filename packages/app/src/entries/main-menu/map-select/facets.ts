import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { MAP_TRAIT_VALUES, type MapTraitLabel } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { contenderCount, type LineupFormat, mapItemLineup, readsAsSides } from '../lineup/model.js';
import { lineupLabel } from '../lineup/view.js';
import { TRAIT_LABELS, valueWords } from './traits.js';

/** What a map list filters by: whether ranked games are played on the map, how many play a multiplayer map
 *  and how they line up, both read off its roster, and the labels the map carries. */
export type MapFacet = 'ranked' | 'players' | 'lineup' | MapTraitLabel;
export const MAP_FACETS: readonly MapFacet[] = ['ranked', 'players', 'lineup', ...TRAIT_LABELS];

/** The chosen values of each facet that filters: a map with any of them passes the facet. */
export type FacetFilter = Readonly<Partial<Record<MapFacet, readonly string[]>>>;

export interface FacetChoice {
  readonly value: string;
  readonly text: string;
  /** How many maps the value leaves beside what the other facets chose. */
  readonly count: number;
}

/** `filter` with `value` of `facet` chosen, or no longer chosen when it was. */
export function toggleFacet(filter: FacetFilter, facet: MapFacet, value: string): FacetFilter {
  const { [facet]: chosen = [], ...others } = filter;
  const next = chosen.includes(value) ? chosen.filter((each) => each !== value) : [...chosen, value];
  return next.length === 0 ? others : { ...others, [facet]: next };
}

/** The lineups that have no sides to count, in the order the bar lists them. */
const NO_SIDES: readonly LineupFormat[] = ['free-for-all', 'allied', 'neutral', 'mixed'];
/** They follow every `2 vs 2`, whose rank is its number of players. */
const NO_SIDES_RANK = 1000;
const SIDE_SEPARATOR = 'v';
/** The one value of the ranked facet: a map outside the pool has none. */
const RANKED = 'ranked';

/** The value of one map, without the modes it offers; null where the facet says nothing of it. */
function facetValue(item: MapSelectItem, facet: MapFacet): string | null {
  switch (facet) {
    case 'ranked':
      return item.ranked === true ? RANKED : null;
    case 'players': {
      const lineup = mapItemLineup(item);
      return lineup === null ? null : String(contenderCount(lineup));
    }
    case 'lineup': {
      const lineup = mapItemLineup(item);
      if (lineup === null) return null;
      // `3 vs 1` and `1 vs 3` differ only in the order of the seats.
      return readsAsSides(lineup)
        ? [...lineup.sides].sort((a, b) => a - b).join(SIDE_SEPARATOR)
        : lineup.format;
    }
    default:
      return item.traits[facet] ?? null;
  }
}

/** The text of a facet's value in the active language, and its place among the choices, the lowest
 *  first. */
function describeValue(facet: MapFacet, value: string): { readonly text: string; readonly rank: number } {
  switch (facet) {
    case 'ranked':
      return { text: messages().mainMenu.mapSelect.rankedMaps, rank: 0 };
    case 'players':
      return { text: value, rank: Number(value) };
    case 'lineup': {
      const format = NO_SIDES.find((each) => each === value);
      if (format !== undefined)
        return { text: lineupLabel({ format, sides: [] }), rank: NO_SIDES_RANK + NO_SIDES.indexOf(format) };
      const sides = value.split(SIDE_SEPARATOR).map(Number);
      return { text: lineupLabel({ format: 'teams', sides }), rank: contenderCount({ sides }) };
    }
    default: {
      const values: readonly string[] = MAP_TRAIT_VALUES[facet];
      return { text: valueWords(facet)[value] ?? value, rank: values.indexOf(value) };
    }
  }
}

/** The maps a row stands for: its own and the modes it offers. */
const rowMaps = (item: MapSelectItem): readonly MapSelectItem[] => [item, ...item.modes];

/** Whether one map of the row passes every facet that filters. */
export function hasFacets(item: MapSelectItem, filter: FacetFilter): boolean {
  return rowMaps(item).some((map) => passes(map, filter));
}

/** Whether `map` has a chosen value of every facet that filters, `except` one left out. */
function passes(map: MapSelectItem, filter: FacetFilter, except?: MapFacet): boolean {
  return MAP_FACETS.every((facet) => {
    const chosen = filter[facet];
    if (chosen === undefined || facet === except) return true;
    const value = facetValue(map, facet);
    return value !== null && chosen.includes(value);
  });
}

/** The values of `facet` that some of `items` have, each with how many of the `counted` ones it would
 *  leave beside the other facets of `filter`. A chosen value stays listed when no map has it, so the
 *  player can take it back. */
export function facetChoices(
  items: readonly MapSelectItem[],
  facet: MapFacet,
  filter: FacetFilter,
  counted: readonly MapSelectItem[] = items,
): readonly FacetChoice[] {
  const valuesOf = (item: MapSelectItem, passing: FacetFilter): ReadonlySet<string> =>
    new Set(
      rowMaps(item)
        .filter((map) => passes(map, passing, facet))
        .flatMap((map) => facetValue(map, facet) ?? []),
    );
  const values = [...(filter[facet] ?? []), ...items.flatMap((item) => [...valuesOf(item, {})])];
  const counts = new Map(values.map((value) => [value, 0]));
  for (const item of counted)
    for (const value of valuesOf(item, filter)) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts]
    .map(([value, count]) => ({ value, count, ...describeValue(facet, value) }))
    .sort((a, b) => a.rank - b.rank || a.value.localeCompare(b.value))
    .map(({ value, text, count }) => ({ value, text, count }));
}
