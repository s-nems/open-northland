import type { Language } from '@open-northland/data';
import {
  dropText,
  type MapTextEntry,
  type MapTexts,
  type PagePlace,
  type TextEdit,
} from '@open-northland/editor/texts';
import { countText, formatMessage } from '@open-northland/i18n';
import type { TextId } from '@open-northland/map-format';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { searchWords } from '@open-northland/ui/parts/name-search';
import { noteLine } from '../../controls/note.js';
import { createSearchField } from '../../controls/search-field.js';
import type { EditorMessages } from '../../i18n/index.js';
import { noteCard } from '../../shell/frame/panels.js';
import type { Languages, LanguagesDeps } from './languages/languages.js';
import { type MapTabText, mapTabFieldOf } from './map-tab.js';
import type { PagesTabDeps } from './pages/tab.js';
import { type RowContext, rowLeads, rowSearchText, rowView, tableCount } from './row-words.js';
import { createRowMaker, filteredRows, type RowFilter, type TableFilter, type TextRow } from './rows.js';
import type { TextsStageDeps } from './stage.js';
import { createTextTable, type TableCell } from './table.js';

export interface RuleTextsDeps
  extends Pick<
    TextsStageDeps,
    'model' | 'scope' | 'openRule' | 'openRuleIn' | 'openInRules' | 'openPlayer' | 'toast'
  > {
  readonly words: EditorMessages;
  readonly texts: MapTexts;
  readonly names: Readonly<Record<Language, string>>;
  readonly localeTag: string;
  readonly panel: HTMLElement;
  readonly languages: Pick<Languages, 'beside' | 'showBeside' | 'optional'>;
  readonly context: () => Omit<RowContext, 'unused'>;
  readonly missingCount: LanguagesDeps['missingCount'];
  readonly openMissingParagraph: (language: Language) => void;
  readonly commit: (edit: TextEdit, key: string | null) => void;
  readonly commitText: PagesTabDeps['commitText'];
  readonly render: () => void;
  readonly undo: () => void;
  /** Open page `place` in „Odprawy”, the keyboard on text `text`, or on its first one for null. */
  readonly openPage: (place: PagePlace, text: TextId | null) => void;
  readonly openMap: (field: MapTabText) => void;
}

export interface RuleTexts {
  count(): number;
  relist(): void;
  show(others: readonly Language[]): void;
  showCount(): void;
  /** List under `filter`, the search emptied. */
  list(filter: TableFilter): void;
  ofRules(key: string): boolean;
  refresh(key: string): void;
  focus(cell: TableCell): void;
  focusFirstMissing(): void;
  returned(): boolean;
  /** The way back leads elsewhere than to a cell. */
  forget(): void;
  dispose(): void;
}

export function createRuleTexts(deps: RuleTextsDeps): RuleTexts {
  const { words, model, texts, names, scope, languages } = deps;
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

  const context = (): RowContext => ({ ...deps.context(), unused: filter === 'unused' });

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
    const language = languages.beside();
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
    const language = languages.beside();
    let cached = searchCache.get(row);
    if (cached === undefined || cached.words !== entry.words || cached.second !== language) {
      const text = rowSearchText(row, entry, required(), language, model, words);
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
      relistAndDraw();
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
    const beside = languages.beside();
    if (beside !== null) deps.openMissingParagraph(beside);
  });
  pagesLine.append(pagesCount, pagesOpen);
  const noMatch = noteLine(table.noMatch, 'editor-note editor-texts__nomatch');
  tools.append(searchField.element, missingButton, unusedButton, countLine, noMatch, pagesLine);
  const tableView = createTextTable(table, words.shell, {
    describe: (row) => rowView(row, currentEntry(row), context()),
    commit(row, language, value, joined) {
      deps.commitText(currentEntry(row), language, value);
      // A name the format requires keeps its last language, so emptying it changed nothing.
      const kept = value.trim() === '' && currentEntry(row).words[language] !== undefined;
      if (kept) deps.toast(words.rules.things.nameEmpty);
      else if (joined) deps.toast(table.joinedLines);
    },
    open: openRow,
    drop(row) {
      const { place } = row.entry;
      if (place.kind !== 'record' || !row.unnamed) return;
      const at = listed.indexOf(row);
      deps.commit(dropText(model, place.subMap, place.text), null);
      relistAndDraw();
      deps.toast(table.dropped, { label: words.shell.undo, run: () => deps.undo(), undoesStep: true });
      const next = listed[Math.min(at, listed.length - 1)];
      if (next === undefined) unusedButton.focus();
      else tableView.focus({ key: next.key, slot: 0 });
    },
  });
  const emptyNote = element('div', 'editor-texts__empty');
  const hint = element('p', 'editor-note editor-texts__hint');
  write(hint, table.oneLanguage);
  const keysHint = element('p', 'editor-note editor-texts__hint editor-texts__hint--keys');
  write(keysHint, table.keysHint);
  deps.panel.append(tools, tableView.element, emptyNote, keysHint, hint);

  missingButton.addEventListener('click', () => {
    if (isDisabled(missingButton)) return;
    if (filter === 'missing') filter = 'rules';
    else {
      filter = 'missing';
      if (languages.beside() === null) languages.showBeside(languages.optional()[0] ?? null);
    }
    relistAndDraw();
  });
  unusedButton.addEventListener('click', () => {
    filter = filter === 'unused' ? 'rules' : 'unused';
    relistAndDraw();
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
    if (where.kind === 'rule' || where.kind === 'group') {
      left = tableView.focused() ?? { key: row.key, slot: 0 };
      if (where.kind === 'rule') deps.openRule(where.rule, { trail: table.trail });
      else deps.openInRules({ kind: 'group', group: where.group }, table.trail);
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
    deps.openMap(mapTabFieldOf(row.kind));
  }

  function showEmpty(): void {
    const skirmish = model.editor.kind === 'skirmish';
    const card = noteCard(table.empty.title, skirmish ? table.empty.skirmish : table.empty.scenario);
    const nodes: HTMLElement[] = [card];
    // The chip counts the texts outside the rules too: say where they are.
    const beside = languages.beside();
    const missing = beside === null ? 0 : texts.missingCount(beside);
    if (missing > 0) {
      const line = noteLine(countText(table.empty.missingElsewhere, missing, tag));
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

  function relist(): void {
    const query = searchWords(search);
    listed = filteredRows(allRows(), rowFilter()).filter((row) => matches(row, query));
  }
  function relistAndDraw(): void {
    relist();
    deps.render();
  }

  function settle(): void {
    if (filter === 'missing' && languages.beside() === null) filter = 'rules';
  }

  return {
    count: () => filteredRows(allRows(), { kind: 'rules' }).length,
    relist,
    show(others) {
      settle();
      const main = required();
      const other = languages.beside();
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
      const searching = searchWords(search).length > 0;
      const nothingAtAll = filter === 'rules' && !searching && listed.length === 0;
      setHidden(tableView.element, nothingAtAll);
      setHidden(emptyNote, !nothingAtAll);
      if (nothingAtAll) showEmpty();
      setHidden(noMatch, !searching || listed.length > 0);
      setHidden(hint, others.length > 0);
    },
    showCount() {
      const beside = languages.beside();
      const text = tableCount(allRows(), listed.length, filter, searchWords(search).length > 0, context());
      const inPages = filter === 'missing' && beside !== null ? deps.missingCount(beside) : 0;
      // „Wszystko jest przetłumaczone” would be false beside paragraphs of pages that wait.
      const onlyPages = inPages > 0 && beside !== null && texts.missingCount(beside) === 0;
      write(countLine, onlyPages ? '' : text);
      setHidden(pagesLine, inPages === 0);
      setHidden(pagesOpen, inPages === 0);
      if (beside !== null) {
        write(
          pagesCount,
          `${countText(table.missingPages, inPages, tag, { inLanguage: own.inLanguage[beside] })} `,
        );
      }
    },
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
