import { GLYPH } from '../../../../hud/dom/icons.js';
import {
  button,
  element,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { quietTextField } from '../../../../hud/dom/parts/text-field.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';

/** The row over the list (UI.md "Rule list"): search, „Filtry”, „Dodaj regułę”, „Gotowe reguły”,
 *  which waits for the recipes, and „Nowy folder”. */
export interface RuleToolbar {
  readonly element: HTMLElement;
  readonly search: HTMLInputElement;
  readonly filters: HTMLButtonElement;
  readonly add: HTMLButtonElement;
  readonly newFolder: HTMLButtonElement;
  /** Name on „Filtry” how many filters are on. */
  showFilters(active: number): void;
}

export function createRuleToolbar(words: EditorMessages['rules']['list']): RuleToolbar {
  const bar = element('div', 'editor-rules__tools');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', words.toolsLabel);
  const field = element('label', 'on-res-field on-res-field--search editor-rules__search', GLYPH.search);
  const search = quietTextField(element('input', ''));
  search.type = 'search';
  search.placeholder = words.search;
  search.setAttribute('aria-label', words.searchLabel);
  setTip(field, words.searchTip);
  field.append(search);
  const filters = button('on-button');
  const add = button('on-button on-button--primary', GLYPH.plus);
  add.append(words.add);
  setTip(add, words.addTip);
  const recipes = button('on-button');
  write(recipes, words.recipes);
  setDisabled(recipes, true);
  setTip(recipes, words.recipesNotBuilt);
  const newFolder = button('on-button');
  write(newFolder, words.newFolder);
  bar.append(field, filters, add, recipes, newFolder);
  return {
    element: bar,
    search,
    filters,
    add,
    newFolder,
    showFilters(active) {
      write(
        filters,
        active === 0 ? words.filtersButton : formatMessage(words.filtersCount, { count: active }),
      );
      setAttribute(filters, 'aria-pressed', String(active > 0));
    },
  };
}

/** What narrows the list: the search alone, or filters too. */
export type Narrowing = 'search' | 'filters';

/** The line under the toolbar: the list's count with „Zwiń” and „Rozwiń”, or while it is narrowed its
 *  matches with „Wyczyść” for a search alone and „Wyczyść filtry” otherwise; the bulk bar stands there
 *  instead while rules are selected. */
export interface CountLine {
  readonly element: HTMLElement;
  readonly foldAll: HTMLButtonElement;
  readonly unfoldAll: HTMLButtonElement;
  readonly clearFilters: HTMLButtonElement;
  show(summary: string, narrowed: Narrowing | null, bulk: boolean): void;
}

export function createCountLine(words: EditorMessages['rules']['list'], bulk: HTMLElement): CountLine {
  const line = element('div', 'editor-rules__countline');
  const summary = element('span', 'editor-rules__summary');
  setTip(summary, words.pickTip);
  const link = (text: string): HTMLButtonElement => {
    const control = button('editor-rules__link');
    write(control, text);
    return control;
  };
  const foldAll = link(words.foldAll);
  const unfoldAll = link(words.unfoldAll);
  const clearFilters = link(words.clearFilters);
  const actions = element('span', 'editor-rules__countactions');
  actions.append(foldAll, unfoldAll, clearFilters);
  const counts = element('div', 'editor-rules__counts');
  counts.append(summary, actions);
  line.append(counts, bulk);
  return {
    element: line,
    foldAll,
    unfoldAll,
    clearFilters,
    show(text, narrowed, bulkShown) {
      write(summary, text);
      setHidden(counts, bulkShown);
      setHidden(bulk, !bulkShown);
      setHidden(foldAll, narrowed !== null);
      setHidden(unfoldAll, narrowed !== null);
      setHidden(clearFilters, narrowed === null);
      write(clearFilters, narrowed === 'search' ? words.clearSearch : words.clearFilters);
    },
  };
}
