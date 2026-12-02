import type { Language } from '@open-northland/data';
import type { RuleId, SubMapId, TextId } from '@open-northland/data/map-format';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import { dropText, type MapTextEntry, type MapTexts, type TextEdit } from '@open-northland/editor/texts';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { searchWords } from '../../../../hud/dom/parts/name-search.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage, pluralForm } from '../../../../i18n/index.js';
import { noteCard } from '../../shell/panels.js';
import { createSearchField } from '../../shell/search-field.js';
import type { ToastAction } from '../../shell/toast.js';
import type { MapTabText } from './map-tab.js';
import type { PagePlace } from './pages/rows.js';
import { countText, type RowContext, rowLeads, rowSearchText, rowView } from './row-words.js';
import { createRowMaker, filteredRows, type RowFilter, type TableFilter, type TextRow } from './rows.js';
import type { RuleOpening, RulesThing } from './stage.js';
import { createTextTable, type TableCell } from './table.js';

export interface RuleTextsDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which a row's „Gdzie” leads within. */
  readonly scope: MapScopeModel;
  readonly texts: MapTexts;
  readonly names: Readonly<Record<Language, string>>;
  readonly localeTag: string;
  /** The tab's panel, which its tools, its table and their notes fill. */
  readonly panel: HTMLElement;
  /** What the table's words read now. */
  readonly context: () => RowContext;
  /** The one optional language shown beside the required one, a view choice of the session. */
  readonly beside: () => Language | null;
  readonly setBeside: (language: Language | null) => void;
  /** The optional languages the map or the session holds. */
  readonly optional: () => Language[];
  /** The paragraphs of converted pages a reader of `language` does not read in it. */
  readonly missingIn: (language: Language) => readonly unknown[];
  /** Open the first paragraph of a converted page `language` misses, beside the required language. */
  readonly openMissingParagraph: (language: Language) => void;
  /** Commit `edit` as the stage's own, `key` the row whose cells it changed. */
  readonly commit: (edit: TextEdit, key: string | null) => void;
  /** Write a text, marking its translations „do sprawdzenia” when the required language changed. */
  readonly commitText: (entry: MapTextEntry, language: Language, value: string) => void;
  /** List the rows anew from the filter and the search, and draw the stage. */
  readonly relist: () => void;
  readonly toast: (text: string, action?: ToastAction) => void;
  readonly undo: () => void;
  readonly openRule: (rule: RuleId, from: RuleOpening) => void;
  readonly openRuleIn: (subMap: SubMapId | null, rule: RuleId) => void;
  readonly openInRules: (thing: RulesThing, trail: string) => void;
  readonly openPlayer: (seat: number, trail: string) => void;
  /** Open page `place` in „Odprawy”, the keyboard on text `text`, or on its first one for null. */
  readonly openPage: (place: PagePlace, text: TextId | null) => void;
  /** Open „Mapa”, the keyboard on `field`. */
  readonly openMap: (field: MapTabText) => void;
}

/** „Teksty reguł”: the table of the map's texts under its search and filters. */
export interface RuleTexts {
  filter(): TableFilter;
  /** How many texts the rules and players show, as the tab counts them. */
  count(): number;
  /** List the rows anew from the filter and the search. */
  relist(): void;
  /** Draw the table, its filters and notes, `others` the optional languages the map holds. */
  show(others: readonly Language[]): void;
  /** The count line, and under „Tylko brakujące” the paragraphs of pages the language misses. */
  showCount(): void;
  /** „Tylko brakujące” goes off with no language beside. */
  settle(): void;
  /** List under `filter`, the search emptied. */
  list(filter: TableFilter): void;
  /** Whether text `key` is one a rule or a player shows. */
  ofRules(key: string): boolean;
  refresh(key: string): void;
  focus(cell: TableCell): void;
  focusFirstMissing(): void;
  /** Back from a place „Gdzie” led to: the keyboard returns to the cell it left; false without one. */
  returned(): boolean;
  /** The way back leads elsewhere than to a cell. */
  forget(): void;
  dispose(): void;
}

export function createRuleTexts(deps: RuleTextsDeps): RuleTexts {
  const { words, model, texts, names, scope } = deps;
  const own = words.texts;
  const table = own.table;
  const tag = deps.localeTag;
  const required = (): Language => model.meta.language;

  let filter: TableFilter = 'rules';
  let search = '';
  /** The rows the table lists, kept while the author commits cells so no row jumps away. */
  let listed: readonly TextRow[] = [];
  /** The cell the keyboard left for a place „Gdzie” led to. */
  let left: TableCell | null = null;

  // ---------- the rows, read again when the map's texts change ----------
  const rowOf = createRowMaker(model);
  let rowsOf: { readonly entries: readonly MapTextEntry[]; readonly rows: readonly TextRow[] } | null = null;
  const allRows = (): readonly TextRow[] => {
    const entries = texts.entries();
    if (rowsOf?.entries !== entries) rowsOf = { entries, rows: entries.map(rowOf) };
    return rowsOf.rows;
  };
  /** A text as the map holds it now: a listed row may stand from before the author's last commits. */
  const currentEntry = (row: TextRow): MapTextEntry => texts.entryOf(row.entry.place) ?? row.entry;
  const rowFilter = (): RowFilter => {
    const language = deps.beside();
    if (filter === 'missing' && language !== null) return { kind: 'missing', language, required: required() };
    return filter === 'unused' ? { kind: 'unused' } : { kind: 'rules' };
  };
  /** Each row's folded search words, kept while its text and the second column stay. */
  const searchCache = new WeakMap<
    TextRow,
    { readonly words: MapTextEntry['words']; readonly second: Language | null; readonly text: string }
  >();
  const matches = (row: TextRow, query: readonly string[]): boolean => {
    if (query.length === 0) return true;
    const entry = currentEntry(row);
    const language = deps.beside();
    let cached = searchCache.get(row);
    if (cached === undefined || cached.words !== entry.words || cached.second !== language) {
      const text = rowSearchText(row, entry, required(), language, model, own);
      cached = { words: entry.words, second: language, text };
      searchCache.set(row, cached);
    }
    const { text } = cached;
    return query.every((word) => text.includes(word));
  };

  const tools = element('div', 'editor-texts__tools');
  tools.setAttribute('role', 'toolbar');
  tools.setAttribute('aria-label', table.listLabel);
  const searchField = createSearchField(
    { placeholder: table.search, label: table.searchLabel, tip: table.searchTip },
    'editor-texts__search',
    () => {
      search = searchField.input.value;
      deps.relist();
    },
  );
  const toggle = (text: string): HTMLButtonElement => {
    const control = button('on-button');
    write(control, text);
    return control;
  };
  const missingButton = toggle(table.missingOnly);
  const unusedButton = toggle(table.unused);
  setTip(unusedButton, table.unusedTip);
  const countLine = element('p', 'editor-note editor-texts__count');
  countLine.setAttribute('aria-live', 'polite');
  // Under „Tylko brakujące”: the paragraphs of briefing pages the language misses, which the table
  // of the map's texts does not hold, with the way to the first of them.
  const pagesLine = element('p', 'editor-note editor-texts__pagesline');
  const pagesCount = element('span', '');
  const pagesOpen = button('editor-texts__link');
  write(pagesOpen, table.missingPagesOpen);
  pagesOpen.addEventListener('click', () => {
    const beside = deps.beside();
    if (beside !== null) deps.openMissingParagraph(beside);
  });
  pagesLine.append(pagesCount, pagesOpen);
  tools.append(searchField.element, missingButton, unusedButton, countLine, pagesLine);
  const tableView = createTextTable(table, words.shell, {
    describe: (row) => rowView(row, currentEntry(row), deps.context()),
    commit(row, language, value, joined) {
      deps.commitText(currentEntry(row), language, value);
      if (joined) deps.toast(table.joinedLines);
    },
    open: openRow,
    drop(row) {
      const { place } = row.entry;
      if (place.kind !== 'record' || !row.unnamed) return;
      const at = listed.indexOf(row);
      deps.commit(dropText(model, place.subMap, place.text), null);
      deps.relist();
      deps.toast(table.dropped, { label: words.shell.undo, run: () => deps.undo() });
      const next = listed[Math.min(at, listed.length - 1)];
      if (next !== undefined) tableView.focus({ key: next.key, slot: 0 });
    },
  });
  const emptyNote = element('div', 'editor-texts__empty');
  const hint = element('p', 'editor-note editor-texts__hint');
  write(hint, table.oneLanguage);
  const keysHint = element('p', 'editor-note editor-texts__hint');
  write(keysHint, table.keysHint);
  deps.panel.append(tools, tableView.element, emptyNote, keysHint, hint);

  missingButton.addEventListener('click', () => {
    if (isDisabled(missingButton)) return;
    if (filter === 'missing') filter = 'rules';
    else {
      filter = 'missing';
      if (deps.beside() === null) deps.setBeside(deps.optional()[0] ?? null);
    }
    deps.relist();
  });
  unusedButton.addEventListener('click', () => {
    filter = filter === 'unused' ? 'rules' : 'unused';
    deps.relist();
  });

  function clearSearch(): void {
    search = '';
    searchField.input.value = '';
  }

  function openRow(row: TextRow): void {
    if (!rowLeads(row, scope.subMap)) return;
    const { where } = row;
    if (row.subMap !== scope.subMap) {
      if (where.kind === 'rule') deps.openRuleIn(row.subMap, where.rule);
      return;
    }
    if (where.kind === 'rule' || where.kind === 'group' || where.kind === 'addon') {
      left = tableView.focused() ?? { key: row.key, slot: 0 };
      if (where.kind === 'rule') deps.openRule(where.rule, { trail: table.trail });
      else
        deps.openInRules(
          where.kind === 'group'
            ? { kind: 'group', group: where.group }
            : { kind: 'addon', addon: where.addon },
          table.trail,
        );
      return;
    }
    if (where.kind === 'player') {
      left = tableView.focused() ?? { key: row.key, slot: 0 };
      deps.openPlayer(where.seat, table.trail);
      return;
    }
    const page = row.entry.uses.find((use) => use.kind === 'page');
    if (page?.kind === 'page') {
      const text = row.entry.place.kind === 'record' ? row.entry.place.text : null;
      deps.openPage({ subMap: row.subMap, id: page.page }, text);
      return;
    }
    deps.openMap(row.kind === 'mapName' ? 'title' : 'description');
  }

  function showEmpty(): void {
    const skirmish = model.editor.kind === 'skirmish';
    const card = noteCard(table.empty.title, skirmish ? table.empty.skirmish : table.empty.scenario);
    const nodes: HTMLElement[] = [card];
    // The chip counts the texts outside the rules too: say where they are.
    const beside = deps.beside();
    const missing = beside === null ? 0 : texts.missingCount(beside);
    if (missing > 0) {
      const line = element('p', 'editor-note');
      write(line, formatMessage(pluralForm(missing, table.empty.missingElsewhere, tag), { count: missing }));
      nodes.push(line);
    }
    if (!skirmish) {
      const recipes = button('on-button on-button--primary');
      write(recipes, table.empty.recipes);
      recipes.addEventListener('click', () =>
        deps.openInRules({ kind: 'recipes', recipe: null }, table.trail),
      );
      nodes.push(recipes);
    }
    emptyNote.replaceChildren(...nodes);
  }

  function settle(): void {
    if (filter === 'missing' && deps.beside() === null) filter = 'rules';
  }

  return {
    filter: () => filter,
    count: () => filteredRows(allRows(), { kind: 'rules' }).length,
    relist() {
      const query = searchWords(search);
      listed = filteredRows(allRows(), rowFilter()).filter((row) => matches(row, query));
    },
    show(others) {
      settle();
      const main = required();
      const other = deps.beside();
      const heads = [
        table.where,
        `${names[main]} ${table.required}`,
        ...(other === null ? [] : [names[other]]),
      ];
      tableView.setColumns(heads, filter === 'unused');
      setAttribute(missingButton, 'aria-pressed', String(filter === 'missing'));
      setAttribute(unusedButton, 'aria-pressed', String(filter === 'unused'));
      setDisabled(missingButton, others.length === 0);
      setTip(
        missingButton,
        others.length === 0
          ? table.needsLanguage
          : formatMessage(table.missingTip, { language: names[other ?? others[0] ?? main] }),
      );
      tableView.show(listed, filter === 'missing');
      const nothingAtAll = filter === 'rules' && searchWords(search).length === 0 && listed.length === 0;
      setHidden(tableView.element, nothingAtAll);
      setHidden(emptyNote, !nothingAtAll);
      if (nothingAtAll) showEmpty();
      setHidden(hint, others.length > 0);
    },
    showCount() {
      const beside = deps.beside();
      const text = countText(
        allRows(),
        listed.length,
        filter,
        searchWords(search).length > 0,
        deps.context(),
      );
      const inPages = filter === 'missing' && beside !== null ? deps.missingIn(beside).length : 0;
      // „Wszystko jest przetłumaczone” would be false beside paragraphs of pages that wait.
      const onlyPages = inPages > 0 && beside !== null && texts.missingCount(beside) === 0;
      write(countLine, onlyPages ? '' : text);
      setHidden(pagesLine, inPages === 0);
      setHidden(pagesOpen, inPages === 0);
      if (beside !== null) {
        write(
          pagesCount,
          `${formatMessage(pluralForm(inPages, table.missingPages, tag), { count: inPages, inLanguage: own.inLanguage[beside] })} `,
        );
      }
    },
    settle,
    list(next) {
      filter = next;
      clearSearch();
    },
    ofRules: (key) => filteredRows(allRows(), { kind: 'rules' }).some((row) => row.key === key),
    refresh: (key) => tableView.refresh(key),
    focus(cell) {
      tableView.focus(cell);
    },
    focusFirstMissing() {
      tableView.focusFirstMissing();
    },
    returned() {
      if (left === null) return false;
      tableView.focus(left);
      left = null;
      return true;
    },
    forget() {
      left = null;
    },
    dispose: () => tableView.dispose(),
  };
}
