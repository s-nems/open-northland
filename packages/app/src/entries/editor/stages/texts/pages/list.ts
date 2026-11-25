import {
  button,
  element,
  setAttribute,
  setDisabled,
  setTip,
  write,
} from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { shownMapText } from '../../../shell/map-text.js';

type PagesWords = EditorMessages['texts']['pages'];

/** A row of the page list as it reads. */
export interface PageListRow {
  readonly key: string;
  readonly label: string;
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
}

export interface PageList {
  readonly element: HTMLElement;
  show(rows: readonly PageListRow[], current: string | null): void;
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
 * The list column of „Odprawy” (UI.md "Tab „Odprawy”"): „Nowa strona”, „Odprawa na start”, and a row
 * per page with its name, its state and how many rules show it. The rows are one tab stop, walked with
 * the arrows, Home and End; walking picks the row.
 */
export function createPageList(words: PagesWords, openingTip: string, events: PageListEvents): PageList {
  const root = element('div', 'editor-pages__list');
  const tools = element('div', 'editor-pages__tools');
  const add = button('on-button on-button--primary');
  write(add, words.newPage);
  add.addEventListener('click', () => events.add());
  // „Gotowe reguły” come with the recipes of the Rules stage.
  const opening = button('on-button');
  write(opening, words.opening);
  setDisabled(opening, true);
  setTip(opening, openingTip);
  tools.append(add, opening);
  const note = element('p', 'editor-note');
  write(note, words.listNote);
  const items = element('ul', 'editor-pages__items');
  setAttribute(items, 'aria-label', words.listLabel);
  root.append(tools, note, items);

  let shown: readonly PageListRow[] = [];
  let current: string | null = null;
  const buttons = new Map<string, HTMLButtonElement>();

  items.addEventListener('keydown', (event) => {
    const walk = WALK[event.key];
    const at = shown.findIndex((row) => row.key === current);
    if (walk === undefined || shown.length === 0) return;
    event.preventDefault();
    const next = shown[walk(Math.max(0, at), shown.length)];
    if (next === undefined) return;
    events.pick(next.key);
    buttons.get(next.key)?.focus();
  });

  return {
    element: root,
    show(rows, picked) {
      shown = rows;
      current = picked;
      const focused = [...buttons.entries()].find(([, node]) => node === document.activeElement)?.[0];
      buttons.clear();
      const nodes: HTMLElement[] = [];
      for (const row of rows) {
        if (row.heading !== null) {
          const heading = element('li', 'editor-pages__heading editor-maptext');
          write(heading, row.heading);
          nodes.push(heading);
        }
        const item = element('li', '');
        const pick = button('editor-pages__row');
        const mark = element('i', 'editor-pages__mark');
        const name = element('b', 'editor-pages__name editor-maptext');
        write(name, shownMapText(row.label));
        const state = element('small', 'editor-pages__state');
        write(state, row.state);
        const rules = element('span', 'editor-pages__rules');
        write(rules, row.rules);
        pick.append(mark, name, state, rules);
        setAttribute(pick, 'aria-current', String(row.key === picked));
        pick.tabIndex = row.key === picked ? 0 : -1;
        pick.addEventListener('click', () => events.pick(row.key));
        item.append(pick);
        nodes.push(item);
        buttons.set(row.key, pick);
      }
      items.replaceChildren(...nodes);
      if (focused !== undefined) (buttons.get(focused) ?? buttons.get(picked ?? ''))?.focus();
    },
    focusCurrent() {
      buttons.get(current ?? '')?.focus();
    },
  };
}
