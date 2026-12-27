import { formatMessage, messages } from '@open-northland/i18n';
import { type DropdownChoice, type DropdownHandle, dropdownControl } from '@open-northland/ui/parts/dropdown';
import { node } from './dom.js';

/** The choice of a facet that filters nothing. */
export const ANY = 'any';
export type Any = typeof ANY;

export interface FacetPill<T extends string> {
  readonly root: HTMLElement;
  setEntries(entries: readonly DropdownChoice<T | Any>[]): void;
  setActive(id: T | null): void;
}

/** A facet as a compact pill: its caption, the chosen value while one is, and a clear button. */
export function facetPill<T extends string>(
  label: string,
  entries: readonly DropdownChoice<T | Any>[],
  onPick: (id: T | null) => void,
): FacetPill<T> {
  const control: DropdownHandle<T | Any> = dropdownControl<T | Any>({
    label,
    className: 'main-menu__dropdown',
    entries,
    active: ANY,
    onPick: (id) => onPick(id === ANY ? null : (id as T)),
  });
  const { root } = control;
  root.classList.add('main-menu__pill');
  const caption = node('span', 'main-menu__pill-caption', label);
  caption.addEventListener('click', () => control.button.click());
  const clear = node('button', 'main-menu__pill-clear');
  clear.type = 'button';
  clear.setAttribute('aria-label', formatMessage(messages().mapCatalogue.clearFilter, { filter: label }));
  clear.addEventListener('click', () => onPick(null));
  root.prepend(caption);
  control.button.after(clear);
  return {
    root,
    setEntries: (next) => control.setEntries(next),
    setActive(id) {
      control.setActive(id ?? ANY);
      root.classList.toggle('is-any', id === null);
      root.classList.toggle('is-set', id !== null);
      clear.hidden = id === null;
    },
  };
}
