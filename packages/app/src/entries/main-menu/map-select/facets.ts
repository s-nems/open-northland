import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { MAP_TRAIT_VALUES, type MapTraitLabel } from '@open-northland/data';
import { contenderCount, mapItemLineup, readsAsSides } from '../lineup/model.js';
import { lineupLabel } from '../lineup/view.js';
import { TRAIT_LABELS, valueWords } from './traits.js';

/** What a map list filters by: how many play a multiplayer map and how they line up, both read off its
 *  roster, and the labels the map carries. */
export type MapFacet = 'players' | 'lineup' | MapTraitLabel;
export const MAP_FACETS: readonly MapFacet[] = ['players', 'lineup', ...TRAIT_LABELS];

export interface FacetValue {
  readonly value: string;
  readonly text: string;
  /** Its place among the choices of its facet, the lowest first. */
  readonly rank: number;
}

/** The chosen value of each facet that filters. */
export type FacetFilter = Readonly<Partial<Record<MapFacet, FacetValue>>>;

export interface FacetChoice extends FacetValue {
  readonly count: number;
}

/** The lineups without sides follow every `2 vs 2`, whose rank is its number of players. */
const NO_SIDES_RANK = 1000;
const NO_SIDES = ['free-for-all', 'allied', 'neutral', 'mixed'];

/** The value of one map, without the modes it offers; null where the facet says nothing of it. */
function facetValue(item: MapSelectItem, facet: MapFacet): FacetValue | null {
  switch (facet) {
    case 'players': {
      const lineup = mapItemLineup(item);
      if (lineup === null) return null;
      const count = contenderCount(lineup);
      return { value: String(count), text: String(count), rank: count };
    }
    case 'lineup': {
      const lineup = mapItemLineup(item);
      if (lineup === null) return null;
      const text = lineupLabel(lineup);
      return readsAsSides(lineup)
        ? { value: lineup.sides.join('v'), text, rank: contenderCount(lineup) }
        : { value: lineup.format, text, rank: NO_SIDES_RANK + NO_SIDES.indexOf(lineup.format) };
    }
    default: {
      const value = item.traits[facet];
      if (value === undefined) return null;
      const words: readonly string[] = MAP_TRAIT_VALUES[facet];
      return { value, text: valueWords(facet)[value] ?? value, rank: words.indexOf(value) };
    }
  }
}

/** The maps a row stands for: its own and the modes it offers. */
const rowMaps = (item: MapSelectItem): readonly MapSelectItem[] => [item, ...item.modes];

/** Whether one map of the row has every chosen value. */
export function hasFacets(item: MapSelectItem, filter: FacetFilter): boolean {
  const chosen = MAP_FACETS.flatMap((facet) => {
    const wanted = filter[facet];
    return wanted === undefined ? [] : [{ facet, value: wanted.value }];
  });
  return rowMaps(item).some((map) =>
    chosen.every(({ facet, value }) => facetValue(map, facet)?.value === value),
  );
}

/** The values of `facet` that some of `items` have, with how many do. The value `chosen` stays listed
 *  when none does, so the bar still names what it filters by. */
export function facetChoices(
  items: readonly MapSelectItem[],
  facet: MapFacet,
  chosen: FacetValue | undefined,
): readonly FacetChoice[] {
  const found = new Map<string, FacetChoice>();
  if (chosen !== undefined) found.set(chosen.value, { ...chosen, count: 0 });
  for (const item of items) {
    const values = new Map(
      rowMaps(item).flatMap((map) => {
        const value = facetValue(map, facet);
        return value === null ? [] : [[value.value, value] as const];
      }),
    );
    for (const [key, value] of values) found.set(key, { ...value, count: (found.get(key)?.count ?? 0) + 1 });
  }
  return [...found.values()].sort((a, b) => a.rank - b.rank || a.value.localeCompare(b.value));
}
