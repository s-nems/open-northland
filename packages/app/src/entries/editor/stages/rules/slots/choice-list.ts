import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, element, setAttribute, setStyleVar, write } from '../../../../../hud/dom/parts/dom.js';
import { hasWords, searchWords } from '../../../../../hud/dom/parts/name-search.js';
import { quietTextField } from '../../../../../hud/dom/parts/text-field.js';
import { lineWalk } from '../../../shell/keys.js';

/** A list offers its search from this many entries on (UI.md "Opened rule"). */
const SEARCH_FROM = 9;

/** One entry of a slot's list: its words, a quiet note after them, the colour of a seat, and whether
 *  the slot holds it now. */
export interface ChoiceEntry {
  readonly label: string;
  readonly detail?: string;
  readonly swatch?: string;
  readonly chosen: boolean;
  readonly pick: () => void;
}

export interface ChoiceListWords {
  readonly search: string;
  readonly searchLabel: string;
  readonly empty: string;
  readonly noMatch: string;
}

/**
 * A slot's list (UI.md "Opened rule"): its entries, the chosen one pressed, with a search on top from
 * {@link SEARCH_FROM} entries. Up and down walk the entries and the search, Home and End reach the ends;
 * Enter or a click picks, and Enter in the search picks the one entry it leaves. A list with nothing in
 * it says so.
 */
export function choiceList(
  entries: readonly ChoiceEntry[],
  words: ChoiceListWords,
  label: string,
): HTMLElement {
  const root = element('div', 'editor-choices');
  const list = element('ul', 'editor-choices__list');
  list.setAttribute('aria-label', label);
  const note = element('p', 'editor-note');
  const rows = entries.map((entry) => {
    const row = button('editor-choices__entry');
    setAttribute(row, 'aria-pressed', String(entry.chosen));
    if (entry.swatch !== undefined) {
      const swatch = element('i', 'editor-choices__swatch');
      setStyleVar(swatch, '--editor-seat', entry.swatch);
      row.append(swatch);
    }
    const name = element('span', '');
    write(name, entry.label);
    row.append(name);
    if (entry.detail !== undefined) {
      const detail = element('small', '');
      write(detail, entry.detail);
      row.append(detail);
    }
    row.addEventListener('click', entry.pick);
    const item = element('li', '');
    item.append(row);
    return { item, row, text: `${entry.label}\n${entry.detail ?? ''}` };
  });
  list.append(...rows.map((each) => each.item));

  let search: HTMLInputElement | null = null;
  if (entries.length >= SEARCH_FROM) {
    const field = element('label', 'on-res-field on-res-field--search editor-choices__search', GLYPH.search);
    const input = quietTextField(element('input', ''));
    input.type = 'search';
    input.placeholder = words.search;
    input.setAttribute('aria-label', words.searchLabel);
    field.append(input);
    root.append(field);
    input.addEventListener('input', () => {
      const typed = searchWords(input.value);
      let shown = 0;
      for (const each of rows) {
        each.item.hidden = !hasWords(each.text, typed);
        if (!each.item.hidden) shown += 1;
      }
      write(note, words.noMatch);
      note.hidden = shown > 0;
    });
    // Enter picks the one entry the search leaves.
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      const left = rows.filter((each) => !each.item.hidden);
      if (left.length !== 1) return;
      event.preventDefault();
      left[0]?.row.click();
    });
    search = input;
  }
  write(note, words.empty);
  note.hidden = entries.length > 0;
  root.append(list, note);

  // The search, then the entries it leaves shown.
  const stops = (): HTMLElement[] => [
    ...(search === null ? [] : [search]),
    ...rows.filter((each) => !each.item.hidden).map((each) => each.row),
  ];
  root.addEventListener('keydown', (event) => {
    if (event.target === search && (event.key === 'Home' || event.key === 'End')) return;
    const all = stops();
    const at = event.target instanceof HTMLElement ? all.indexOf(event.target) : -1;
    const to = lineWalk(event.key, at, all.length);
    const next = to === null ? undefined : all[to];
    if (next === undefined) return;
    event.preventDefault();
    next.focus();
  });
  return root;
}
