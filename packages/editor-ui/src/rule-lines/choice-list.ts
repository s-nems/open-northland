import { formatMessage } from '@open-northland/i18n';
import { button, element, setAttribute, setStyleVar, write } from '@open-northland/ui/parts/dom';
import { foldText, searchWords } from '@open-northland/ui/parts/name-search';
import { createSearchField } from '../controls/search-field.js';
import { lineWalk } from '../controls/walk.js';

/** A list offers its search from this many entries on. */
const SEARCH_FROM = 9;
/** A list draws at most this many of the entries its search leaves in each section, and says how many
 *  it holds, so a map with tens of thousands of places opens its list at once while a list of the
 *  content's sections, as the peoples and the monsters, shows each whole. */
const SHOWN_MOST = 200;
/** The entries a list keeps in view however short the popover's room, an editor design value; a
 *  shorter list keeps all of them. */
const KEPT_IN_VIEW = 5;

/** One entry of a slot's list: its words, a quiet note after them, the colour of a seat, and whether
 *  the slot holds it now; `beside` makes a control of its own after the entry, as a sound's play
 *  button, drawn with the entry. An entry the slot does not take shows `refused`, why, and picks
 *  nothing. Entries of one `section` stand together under its heading. */
export interface ChoiceEntry {
  readonly label: string;
  readonly section?: string;
  readonly detail?: string;
  readonly swatch?: string;
  readonly refused?: string;
  /** Paints the entry's picture into `image`; false where it has none. */
  readonly picture?: (image: HTMLImageElement) => boolean;
  readonly chosen: boolean;
  /** A word in the list's things' stead, drawn as a button. */
  readonly word?: boolean;
  readonly pick: () => void;
  readonly beside?: () => HTMLElement;
}

export interface ChoiceListWords {
  readonly search: string;
  readonly searchLabel: string;
  readonly empty: string;
  readonly noMatch: string;
  /** `{shown}` of `{count}` entries drawn. */
  readonly shownOf: string;
}

interface Row {
  readonly item: HTMLLIElement;
  readonly row: HTMLButtonElement;
}

/**
 * A slot's list: its entries, the chosen one pressed, with a search on top from
 * {@link SEARCH_FROM} entries. It draws the first {@link SHOWN_MOST} entries of each section the
 * search leaves, an unsectioned list counting as one, the chosen one among them. Up and down walk the drawn entries and the search, Home and End reach the
 * ends; Enter or a click picks, and Enter in the search picks the one entry it leaves. A list with
 * nothing in it says so, and a section's heading stands over its entries the search leaves. `peek`
 * hears of the entry the pointer or the keyboard rests on and by which, and null once the pointer
 * leaves the list.
 */
export function choiceList(
  entries: readonly ChoiceEntry[],
  words: ChoiceListWords,
  label: string,
  peek?: (at: number | null, by: 'pointer' | 'keyboard') => void,
): HTMLElement {
  const root = element('div', 'editor-choices');
  const list = element('ul', 'editor-choices__list');
  list.setAttribute('aria-label', label);
  const note = element('p', 'editor-note');
  // Folded once, as the search compares them.
  const texts = entries.map((entry) => foldText(`${entry.label}\n${entry.detail ?? ''}`));
  const chosen = entries.findIndex((entry) => entry.chosen);
  const made = new Map<number, Row>();
  const rowOf = (at: number): Row => {
    const known = made.get(at);
    if (known !== undefined) return known;
    const entry = entries[at];
    const row = button('editor-choices__entry');
    const item = element('li', '');
    item.append(row);
    made.set(at, { item, row });
    if (entry === undefined) return { item, row };
    setAttribute(row, 'aria-pressed', String(entry.chosen));
    if (entry.word === true) row.classList.add('editor-choices__entry--word');
    if (entry.swatch !== undefined) {
      const swatch = element('i', 'editor-choices__swatch');
      setStyleVar(swatch, '--editor-seat', entry.swatch);
      row.append(swatch);
    }
    if (entry.picture !== undefined) {
      const art = document.createElement('img');
      art.alt = '';
      art.className = 'editor-choices__art';
      if (entry.picture(art)) row.append(art);
    }
    const name = element('span', '');
    write(name, entry.label);
    row.append(name);
    const note = entry.refused ?? entry.detail;
    if (note !== undefined) {
      const detail = element('small', '');
      write(detail, note);
      row.append(detail);
    }
    if (entry.refused === undefined) row.addEventListener('click', entry.pick);
    else setAttribute(row, 'aria-disabled', 'true');
    if (peek !== undefined) {
      row.addEventListener('pointerenter', () => peek(at, 'pointer'));
      row.addEventListener('focus', () => peek(at, 'keyboard'));
    }
    if (entry.beside !== undefined) {
      item.classList.add('editor-choices__paired');
      item.append(entry.beside());
    }
    return { item, row };
  };

  /** The items of the `drawn` rows of entries `shown`, a heading before the first of each section. */
  const withHeadings = (shown: readonly number[], rows: readonly Row[]): HTMLLIElement[] =>
    rows.flatMap(({ item }, at) => {
      const section = entries[shown[at] ?? -1]?.section;
      const before = at === 0 ? undefined : entries[shown[at - 1] ?? -1]?.section;
      if (section === undefined || section === before) return [item];
      const heading = element('li', 'editor-choices__section');
      heading.setAttribute('role', 'presentation');
      write(heading, section);
      return [heading, item];
    });
  let drawn: Row[] = [];
  let left: number[] = [];
  const draw = (typed: readonly string[]): void => {
    left = texts.flatMap((text, at) => (typed.every((word) => text.includes(word)) ? [at] : []));
    const inSection = new Map<string | undefined, number>();
    const shown = left.filter((at) => {
      const section = entries[at]?.section;
      const count = inSection.get(section) ?? 0;
      inSection.set(section, count + 1);
      return count < SHOWN_MOST;
    });
    if (left.includes(chosen) && !shown.includes(chosen)) shown.push(chosen);
    drawn = shown.map(rowOf);
    list.replaceChildren(...withHeadings(shown, drawn));
    setStyleVar(list, '--editor-choices-kept', String(Math.min(drawn.length, KEPT_IN_VIEW)));
    if (entries.length === 0) write(note, words.empty);
    else if (left.length === 0) write(note, words.noMatch);
    else write(note, formatMessage(words.shownOf, { shown: shown.length, count: left.length }));
    note.hidden = entries.length > 0 && left.length > 0 && shown.length === left.length;
  };

  let search: HTMLInputElement | null = null;
  if (entries.length >= SEARCH_FROM) {
    // Esc in the empty search goes on to the popover or dialog holding the list.
    const field = createSearchField(
      { placeholder: words.search, label: words.searchLabel, tip: '' },
      'editor-choices__search',
      () => draw(searchWords(field.input.value)),
      () => {},
    );
    const { input } = field;
    root.append(field.element);
    // Enter picks the one entry the search leaves.
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing || left.length !== 1) return;
      event.preventDefault();
      drawn[0]?.row.click();
    });
    search = input;
  }
  draw([]);
  root.append(list, note);
  if (peek !== undefined) list.addEventListener('pointerleave', () => peek(null, 'pointer'));

  // The search, then the entries drawn.
  const stops = (): HTMLElement[] => [...(search === null ? [] : [search]), ...drawn.map((each) => each.row)];
  root.addEventListener('keydown', (event) => {
    // An input method's arrows walk its candidates.
    if (event.isComposing) return;
    if (event.target === search && (event.key === 'Home' || event.key === 'End')) return;
    const all = stops();
    const at = event.target instanceof HTMLElement ? all.indexOf(event.target) : -1;
    const to = lineWalk(event.key, at, all.length);
    // From the empty search the first step down lands on the entry the slot holds.
    const held = made.get(chosen)?.row;
    const fromSearch =
      search !== null && event.target === search && search.value === '' && event.key === 'ArrowDown';
    const next =
      fromSearch && held !== undefined && all.includes(held) ? held : to === null ? undefined : all[to];
    if (next === undefined) return;
    event.preventDefault();
    next.focus();
  });
  return root;
}
