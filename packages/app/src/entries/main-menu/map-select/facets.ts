import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { MAP_TRAIT_VALUES, type MapTraitLabel } from '@open-northland/data';
import { contenderCount, type LineupFormat, mapItemLineup, readsAsSides } from '../lineup/model.js';
import { lineupLabel } from '../lineup/view.js';
import { TRAIT_LABELS, valueWords } from './traits.js';

/** What a map list filters by: how many play a multiplayer map and how they line up, both read off its
 *  roster, and the labels the map carries. */
export type MapFacet = 'players' | 'lineup' | MapTraitLabel;
export const MAP_FACETS: readonly MapFacet[] = ['players', 'lineup', ...TRAIT_LABELS];

/** The chosen value of each facet that filters. */
export type FacetFilter = Readonly<Partial<Record<MapFacet, string>>>;

export interface FacetChoice {
  readonly value: string;
  readonly text: string;
  readonly count: number;
}

/** The lineups that have no sides to count, in the order the bar lists them. */
const NO_SIDES: readonly LineupFormat[] = ['free-for-all', 'allied', 'neutral', 'mixed'];
/** They follow every `2 vs 2`, whose rank is its number of players. */
const NO_SIDES_RANK = 1000;
const SIDE_SEPARATOR = 'v';

/** The value of one map, without the modes it offers; null where the facet says nothing of it. */
function facetValue(item: MapSelectItem, facet: MapFacet): string | null {
  switch (facet) {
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

/** Whether one map of the row has every chosen value. */
export function hasFacets(item: MapSelectItem, filter: FacetFilter): boolean {
  const chosen = MAP_FACETS.filter((facet) => filter[facet] !== undefined);
  return rowMaps(item).some((map) => chosen.every((facet) => facetValue(map, facet) === filter[facet]));
}

/** The values of `facet` that some of `items` have, with how many do. The value `chosen` stays listed
 *  when none does, so the bar still names what it filters by. */
export function facetChoices(
  items: readonly MapSelectItem[],
  facet: MapFacet,
  chosen: string | undefined,
): readonly FacetChoice[] {
  const counts = new Map<string, number>();
  if (chosen !== undefined) counts.set(chosen, 0);
  for (const item of items) {
    const values = new Set(rowMaps(item).flatMap((map) => facetValue(map, facet) ?? []));
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts]
    .map(([value, count]) => ({ value, count, ...describeValue(facet, value) }))
    .sort((a, b) => a.rank - b.rank || a.value.localeCompare(b.value))
    .map(({ value, text, count }) => ({ value, text, count }));
}
