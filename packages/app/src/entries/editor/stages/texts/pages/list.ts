import {
  button,
  element,
  setAttribute,
  setChildren,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { shownMapText } from '../../../shell/map-text.js';
import { createSearchField } from '../../../shell/search-field.js';

type PagesWords = EditorMessages['texts']['pages'];

/** A row of the page list as it reads. */
export interface PageListRow {
  readonly key: string;
  readonly label: string;
  /** The rule that shows a page whose label the conversion made up, on a line of its own; null for a
   *  page that needs none. */
  readonly where: string | null;
  /** The page's whole name, as „Pliki” names it: the row's tip. */
  readonly tip: string;
  /** „strona edytora”, „brakuje tłumaczenia: English” or „z przekonwertowanej mapy”. */
  readonly state: string;
  /** How many rules show the page. */
  readonly rules: string;
  /** The heading of the sub-map whose pages start at this row, or null. */
  readonly heading: string | null;
}

export interface PageListEvents {
  pick(key: string): void;
  add(): void;
  /** „Odprawa na start”, pressed on `control`, which takes the keyboard back on the way back. */
  opening(control: HTMLElement): void;
  /** The search reads `query` now. */
  search(query: string): void;
}

export interface PageList {
  readonly element: HTMLElement;
  /** Draw `rows` under the line `found`, which says how many pages a search found, or nothing. */
  show(rows: readonly PageListRow[], current: string | null, found: string): void;
  /** Put the keyboard on the current row. */
  focusCurrent(): void;
}

/** Keys that walk the rows: the row that many places on, or the first or the last. */
const WALK: Readonly<Record<string, (at: number, count: number) => number>> = {
  ArrowDown: (at, count) => Math.min(count - 1, at + 1),
  ArrowUp: (at) => Math.max(0, at - 1),
  Home: () => 0,
  End: (_, count) => count - 1,
};

/**
 * The list column of „Odprawy” (UI.md "Tab „Odprawy”"): „Nowa strona”, „Odprawa na start”, the search
 * over the pages' names, rules and words, and a row per page with its name, its state and how many
 * rules show it. The rows are one tab stop, walked with
 * the arrows, Home and End; walking picks the row.
 */
export function createPageList(words: PagesWords, events: PageListEvents): PageList {
  const root = element('div', 'editor-pages__list');
  const tools = element('div', 'editor-pages__tools');
  const add = button('on-button on-button--primary');
  write(add, words.newPage);
  add.addEventListener('click', () => events.add());
  // The recipe of the Rules stage that shows a page at the start.
  const opening = button('on-button');
  write(opening, words.opening);
  opening.addEventListener('click', () => events.opening(opening));
  tools.append(add, opening);
  const note = element('p', 'editor-note');
  write(note, words.listNote);
  const search = createSearchField(
    { placeholder: words.search, label: words.search, tip: words.searchTip },
    'editor-pages__search',
    () => events.search(search.input.value),
  );
  const found = element('p', 'editor-note editor-pages__found');
  found.setAttribute('aria-live', 'polite');
  const items = element('ul', 'editor-pages__items');
  setAttribute(items, 'aria-label', words.listLabel);
  root.append(tools, note, search.element, found, items);

  let shown: readonly PageListRow[] = [];
  let current: string | null = null;
  /** Each page's row, kept while the page stays, so a commit never replaces a row being pressed. */
  interface RowNodes {
    readonly item: HTMLElement;
    readonly pick: HTMLButtonElement;
    readonly name: HTMLElement;
    readonly where: HTMLElement;
    readonly state: HTMLElement;
    readonly rules: HTMLElement;
  }
  const nodes = new Map<string, RowNodes>();
  const headings = new Map<string, HTMLElement>();
  const rowNodes = (key: string): RowNodes => {
    const known = nodes.get(key);
    if (known !== undefined) return known;
    const item = element('li', '');
    const pick = button('editor-pages__row');
    const name = element('b', 'editor-pages__name editor-maptext');
    const where = element('small', 'editor-pages__where editor-maptext');
    const state = element('small', 'editor-pages__state');
    const rules = element('span', 'editor-pages__rules');
    pick.append(element('i', 'editor-pages__mark'), name, where, state, rules);
    pick.addEventListener('click', () => events.pick(key));
    item.append(pick);
    const made = { item, pick, name, where, state, rules };
    nodes.set(key, made);
    return made;
  };
  const headingNode = (text: string): HTMLElement => {
    let heading = headings.get(text);
    if (heading === undefined) {
      heading = element('li', 'editor-pages__heading editor-maptext');
      write(heading, text);
      headings.set(text, heading);
    }
    return heading;
  };

  items.addEventListener('keydown', (event) => {
    const walk = WALK[event.key];
    const at = shown.findIndex((row) => row.key === current);
    if (walk === undefined || shown.length === 0) return;
    event.preventDefault();
    const next = shown[walk(Math.max(0, at), shown.length)];
    if (next === undefined) return;
    events.pick(next.key);
    nodes.get(next.key)?.pick.focus();
  });

  return {
    element: root,
    show(rows, picked, said) {
      write(found, said);
      shown = rows;
      current = picked;
      const listed: HTMLElement[] = [];
      for (const row of rows) {
        if (row.heading !== null) listed.push(headingNode(row.heading));
        const { item, pick, name, where, state, rules } = rowNodes(row.key);
        write(name, shownMapText(row.label));
        write(where, row.where === null ? '' : shownMapText(row.where));
        where.hidden = row.where === null;
        // The name is cut to two lines: the tip holds it whole.
        setTip(pick, shownMapText(row.tip));
        write(state, row.state);
        write(rules, row.rules);
        setAttribute(pick, 'aria-current', String(row.key === picked));
        pick.tabIndex = row.key === picked ? 0 : -1;
        listed.push(item);
      }
      const keys = new Set(rows.map((row) => row.key));
      for (const key of nodes.keys()) if (!keys.has(key)) nodes.delete(key);
      setChildren(items, listed);
    },
    focusCurrent() {
      nodes.get(current ?? '')?.pick.focus();
    },
  };
}
