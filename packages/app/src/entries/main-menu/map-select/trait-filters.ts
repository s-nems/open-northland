import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { MapTraitLabel } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { node } from '../dom.js';
import { ANY, facetPill } from '../facet-pill.js';
import { TRAIT_LABELS, type TraitFilter, traitChoices } from './traits.js';

interface TraitFilterBar {
  readonly root: HTMLElement;
  /** Shows a pill for each label some of `items` is labelled with or `filter` sets. */
  show(items: readonly MapSelectItem[], filter: TraitFilter): void;
}

/** The pills that filter a map list by its labels; `onPick` gets null when a label stops filtering. */
export function traitFilterBar(onPick: (label: MapTraitLabel, value: string | null) => void): TraitFilterBar {
  const words = messages().mainMenu.mapSelect;
  const root = node('div', 'main-menu__map-filters');
  const anyChoice = { id: ANY, label: words.traitAny };
  const pills = TRAIT_LABELS.map((label) => {
    const pill = facetPill<string>(words.traitCaptions[label], [anyChoice], (value) => onPick(label, value));
    root.append(pill.root);
    return { label, pill };
  });
  return {
    root,
    show(items, filter) {
      for (const { label, pill } of pills) {
        const chosen = filter[label];
        const choices = traitChoices(items, label, chosen);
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
