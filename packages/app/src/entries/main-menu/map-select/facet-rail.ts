import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { bcp47Tag, formatMessage, messages, pluralForm } from '@open-northland/i18n';
import { node } from '../dom.js';
import { type FacetChoice, type FacetFilter, facetChoices, MAP_FACETS, type MapFacet } from './facets.js';

/** Facets whose values run along a scale stand side by side as steps; the rest list their names. */
const SCALES: ReadonlySet<MapFacet> = new Set(['players', 'difficulty', 'length', 'resources']);
/** Most maps share one value of these, so they hardly narrow a list and stay folded. */
const FOLDED: ReadonlySet<MapFacet> = new Set(['terrain', 'nation']);

interface FacetRail {
  readonly root: HTMLElement;
  /** Shows the facets some of `items` have a value of or `filter` sets, the folded ones too when `more`;
   *  the counts are of the `found` maps. */
  show(
    items: readonly MapSelectItem[],
    found: readonly MapSelectItem[],
    filter: FacetFilter,
    more: boolean,
  ): void;
}

interface FacetGroup {
  readonly root: HTMLElement;
  show(choices: readonly FacetChoice[], chosen: readonly string[]): void;
}

const mapCount = (count: number): string =>
  formatMessage(pluralForm(count, messages().mainMenu.mapSelect.maps, bcp47Tag()), { count });

/** One facet under its caption. The buttons outlive a new count, so the one just pressed keeps the focus. */
function facetGroup(facet: MapFacet, onToggle: (value: string) => void): FacetGroup {
  const scale = SCALES.has(facet);
  const root = node('div', 'main-menu__facet');
  root.setAttribute('role', 'group');
  const caption = messages().mainMenu.mapSelect.traitCaptions[facet];
  root.setAttribute('aria-label', caption);
  const options = node('div', scale ? 'main-menu__facet-scale' : 'main-menu__facet-list');
  root.append(node('div', 'main-menu__facet-caption', caption), options);
  let shown = '';
  const buttons = new Map<string, { readonly button: HTMLButtonElement; readonly count: HTMLElement }>();
  return {
    root,
    show(choices, chosen) {
      root.hidden = choices.length === 0;
      const key = choices.map(({ value, text }) => `${value}:${text}`).join('|');
      if (key !== shown) {
        shown = key;
        buttons.clear();
        options.replaceChildren(
          ...choices.map(({ value, text }) => {
            const button = node('button', 'main-menu__facet-option');
            button.type = 'button';
            const count = node('span', 'main-menu__facet-count');
            count.hidden = scale;
            button.append(node('span', 'main-menu__facet-text', text), count);
            button.addEventListener('click', () => {
              if (button.getAttribute('aria-disabled') !== 'true') onToggle(value);
            });
            buttons.set(value, { button, count });
            return button;
          }),
        );
      }
      for (const { value, count } of choices) {
        const option = buttons.get(value);
        if (option === undefined) continue;
        const active = chosen.includes(value);
        option.count.textContent = String(count);
        option.button.title = mapCount(count);
        option.button.setAttribute('aria-pressed', String(active));
        // A value no map has leads to an empty list; a chosen one stays to be taken back. Not `disabled`,
        // which would drop the focus of the button just pressed.
        option.button.setAttribute('aria-disabled', String(count === 0 && !active));
      }
    },
  };
}

/** The filters beside a map list, each facet with the maps every value leaves. */
export function facetRail(onToggle: (facet: MapFacet, value: string) => void, onMore: () => void): FacetRail {
  const root = node('div', 'main-menu__map-filters');
  const groups = MAP_FACETS.map((facet) => ({
    facet,
    group: facetGroup(facet, (value) => onToggle(facet, value)),
  }));
  const more = node('button', 'main-menu__fold', messages().mainMenu.mapSelect.moreFilters);
  more.type = 'button';
  more.addEventListener('click', onMore);
  const folded = node('div', 'main-menu__map-filters-more');
  for (const { facet, group } of groups) (FOLDED.has(facet) ? folded : root).append(group.root);
  root.append(more, folded);
  return {
    root,
    show(items, found, filter, open) {
      for (const { facet, group } of groups)
        group.show(facetChoices(items, facet, filter, found), filter[facet] ?? []);
      const offers = (isFolded: boolean): boolean =>
        groups.some(({ facet, group }) => FOLDED.has(facet) === isFolded && !group.root.hidden);
      // A folded filter that is on shows, or the list would be short without a visible reason.
      const shown = open || MAP_FACETS.some((facet) => FOLDED.has(facet) && filter[facet] !== undefined);
      more.hidden = !offers(true);
      more.setAttribute('aria-expanded', String(shown));
      folded.hidden = !shown;
      root.hidden = !offers(true) && !offers(false);
    },
  };
}
