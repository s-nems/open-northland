import { GLYPH } from '../../../../hud/dom/icons.js';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { createSearchField } from '../../../controls/search-field.js';
import { SHELL_GLYPH } from '../../../shell/glyphs.js';

/** The row over the list: search, „Filtry”, „Dodaj regułę”, „Gotowe reguły”, „Przebieg” and the
 *  „Nowy folder” glyph, kept on one line. */
export interface RuleToolbar {
  readonly element: HTMLElement;
  readonly search: HTMLInputElement;
  readonly filters: HTMLButtonElement;
  readonly add: HTMLButtonElement;
  readonly recipes: HTMLButtonElement;
  /** Opens and closes the window of the script's flow. */
  readonly flow: HTMLButtonElement;
  readonly newFolder: HTMLButtonElement;
  /** Name on „Filtry” how many filters are on. */
  showFilters(active: number): void;
}

/** The tools over the rule list; Esc in the empty search gives the keyboard to `leave`. */
export function createRuleToolbar(
  words: EditorMessages['rules']['list'],
  flowWords: EditorMessages['rules']['flow'],
  onSearch: () => void,
  leave: () => void,
): RuleToolbar {
  const bar = element('div', 'editor-rules__tools');
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', words.toolsLabel);
  const { element: field, input: search } = createSearchField(
    { placeholder: words.search, label: words.searchLabel, tip: words.searchTip },
    'editor-rules__search',
    onSearch,
    leave,
  );
  const filters = button('on-button');
  const add = button('on-button on-button--primary', GLYPH.plus);
  add.append(words.add);
  setTip(add, words.addTip);
  const recipes = button('on-button');
  write(recipes, words.recipes);
  const flow = button('on-button');
  write(flow, flowWords.open);
  setTip(flow, flowWords.openTip);
  setAttribute(flow, 'aria-pressed', 'false');
  const newFolder = button('on-button editor-rules__newfolder', SHELL_GLYPH.newFolder);
  newFolder.setAttribute('aria-label', words.newFolder);
  setTip(newFolder, words.newFolder);
  bar.append(field, filters, add, recipes, flow, newFolder);
  return {
    element: bar,
    search,
    filters,
    add,
    recipes,
    flow,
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

/** The line under the toolbar, shown only while it has something to say: the matches of a narrowed list
 *  with „Wyczyść” for a search alone and „Wyczyść filtry” otherwise, or the bulk bar while rules are
 *  selected. */
export interface CountLine {
  readonly element: HTMLElement;
  readonly clearFilters: HTMLButtonElement;
  /** `summary` names the matches while the list is `narrowed`. */
  show(summary: string, narrowed: Narrowing | null, bulk: boolean): void;
}

export function createCountLine(words: EditorMessages['rules']['list'], bulk: HTMLElement): CountLine {
  const line = element('div', 'editor-rules__countline');
  const summary = element('span', 'editor-rules__summary');
  setTip(summary, words.pickTip);
  const clearFilters = button('editor-rules__link');
  const counts = element('div', 'editor-rules__counts');
  counts.append(summary, clearFilters);
  line.append(counts, bulk);
  return {
    element: line,
    clearFilters,
    show(text, narrowed, bulkShown) {
      setHidden(line, narrowed === null && !bulkShown);
      write(summary, text);
      setHidden(counts, bulkShown || narrowed === null);
      setHidden(bulk, !bulkShown);
      write(clearFilters, narrowed === 'search' ? words.clearSearch : words.clearFilters);
    },
  };
}
