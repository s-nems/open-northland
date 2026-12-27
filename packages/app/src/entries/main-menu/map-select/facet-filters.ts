import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { ANY, facetPill } from '../facet-pill.js';
import { type FacetFilter, facetChoices, MAP_FACETS, type MapFacet } from './facets.js';

interface FacetFilterBar {
  readonly root: HTMLElement;
  /** Shows a pill for each facet some of `items` has a value of or `filter` sets. */
  show(items: readonly MapSelectItem[], filter: FacetFilter): void;
}

/** The pills that filter a map list; `onPick` gets null when a facet stops filtering. */
export function facetFilterBar(onPick: (facet: MapFacet, value: string | null) => void): FacetFilterBar {
  const words = messages().mainMenu.mapSelect;
  const root = node('div', 'main-menu__map-filters');
  const anyChoice = { id: ANY, label: words.traitAny };
  const pills = MAP_FACETS.map((facet) => {
    const pill = facetPill<string>(words.traitCaptions[facet], [anyChoice], (id) => onPick(facet, id));
    root.append(pill.root);
    return { facet, pill };
  });
  return {
    root,
    show(items, filter) {
      for (const { facet, pill } of pills) {
        const chosen = filter[facet];
        const choices = facetChoices(items, facet, chosen);
        pill.setEntries([
          anyChoice,
          ...choices.map(({ value, text, count }) => ({ id: value, label: text, detail: String(count) })),
        ]);
        pill.setActive(chosen ?? null);
        pill.root.hidden = choices.length === 0;
      }
      root.hidden = pills.every(({ pill }) => pill.root.hidden);
    },
  };
}
