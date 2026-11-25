import { LANGUAGES, type Language } from '@open-northland/data';
import type { RuleId } from '@open-northland/data/map-format';
import type { History } from '@open-northland/editor/history';
import type { CatalogueText, MapModel } from '@open-northland/editor/model';
import {
  commitTextEdit,
  dropText,
  type MapTextEntry,
  mapTexts,
  missingTexts,
  removeLanguage,
  setAuthor,
  setMusic,
  setText,
  type TextEdit,
  textStep,
} from '@open-northland/editor/texts';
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
import { bcp47Tag, formatMessage, messages } from '../../../../i18n/index.js';
import type { EditorDialog } from '../../shell/dialog.js';
import { notBuiltCard } from '../../shell/panels.js';
import { createSearchField } from '../../shell/search-field.js';
import { createTabRow } from '../../shell/tab-row.js';
import { createLanguageBar } from './language-bar.js';
import { createMapTab, mapTabView } from './map-tab.js';
import { openRemovalDialog } from './removal-dialog.js';
import { countText, type RowContext, rowLeads, rowSearchText, rowView } from './row-words.js';
import { filteredRows, placeKey, type RowFilter, type TableFilter, type TextRow, textRows } from './rows.js';
import { createStaleMarks } from './stale.js';
import { createTextTable } from './table.js';
import './texts.css';

/** The tabs of the stage (UI.md "Teksty i pliki"), in their order. */
const TEXTS_TABS = ['map', 'ruleTexts', 'pages', 'files'] as const;
type TextsTab = (typeof TEXTS_TABS)[number];

export interface TextsStageDeps {
  readonly words: EditorMessages;
  /** The open map; null while the editor reads no documents of a map it opens. */
  readonly model: MapModel | null;
  readonly history: History;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** Open the Rules stage on a rule of the main map, leaving the way back here. */
  readonly openRule: (rule: RuleId) => void;
}

/** The Teksty i pliki stage. */
export interface TextsStage {
  readonly element: HTMLElement;
  /** The stage's popover or dialog that is open, which takes the keys. */
  openPopover(): { close(): void } | undefined;
  dispose(): void;
}

/**
 * The Teksty i pliki stage (UI.md "Teksty i pliki"): the language bar over the tabs „Mapa”, „Teksty
 * reguł”, „Odprawy” and „Pliki”. Every edit is one undo step through the texts model, and the stage
 * follows the documents the model holds, an undo included. A map the editor reads no documents of yet
 * says so.
 */
export function createTextsStage(deps: TextsStageDeps): TextsStage {
  const { words, model } = deps;
  if (model === null) {
    const body = element('div', 'editor-stage__body');
    body.append(notBuiltCard(words.shell.notBuiltTitle, words.texts.unavailable).card);
    return { element: body, openPopover: () => undefined, dispose: () => {} };
  }
  return createTextsWorkspace(deps, model);
}

function createTextsWorkspace(deps: TextsStageDeps, model: MapModel): TextsStage {
  const { words, history } = deps;
  const own = words.texts;
  const table = own.table;
  const tag = bcp47Tag();
  const names: Readonly<Record<Language, string>> = messages().mainMenu.settings.languageNames;
  const texts = mapTexts(model);
  const stale = createStaleMarks();

  let tab: TextsTab = 'map';
  let filter: TableFilter = 'rules';
  /** The second column, a view choice of the session. */
  let beside: Language | null = null;
  let besideChosen = false;
  /** Languages the author added that no text carries yet; they last for the session. */
  const added = new Set<Language>();
  let search = '';
  /** The rows the table lists, kept while the author commits cells so no row jumps away. */
  let listed: readonly TextRow[] = [];
  /** Set while the stage commits a field of its own, which redraws only what the field changed. */
  let committing = false;
  let dialog: EditorDialog | null = null;

  const required = (): Language => model.meta.language;
  const optional = (): Language[] => {
    const written = new Set<Language>([...texts.languages(), ...added]);
    return LANGUAGES.filter((language) => language !== required() && written.has(language));
  };

  // ---------- the rows, read again when the map's texts change ----------
  let rowsOf: { readonly entries: readonly MapTextEntry[]; readonly rows: readonly TextRow[] } | null = null;
  const allRows = (): readonly TextRow[] => {
    const entries = texts.entries();
    if (rowsOf?.entries !== entries) rowsOf = { entries, rows: textRows(model, entries) };
    return rowsOf.rows;
  };
  let byKey: {
    readonly entries: readonly MapTextEntry[];
    readonly map: ReadonlyMap<string, MapTextEntry>;
  } | null = null;
  /** A text as the map holds it now: a listed row may stand from before the author's last commits. */
  const currentEntry = (row: TextRow): MapTextEntry => {
    const entries = texts.entries();
    if (byKey?.entries !== entries) {
      byKey = { entries, map: new Map(entries.map((entry) => [placeKey(entry.place), entry])) };
    }
    return byKey.map.get(row.key) ?? row.entry;
  };
  const rowFilter = (): RowFilter => {
    const language = beside;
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
    const language = beside;
    let cached = searchCache.get(row);
    if (cached === undefined || cached.words !== entry.words || cached.second !== language) {
      const text = rowSearchText(row, entry, required(), language, model, own);
      cached = { words: entry.words, second: language, text };
      searchCache.set(row, cached);
    }
    const { text } = cached;
    return query.every((word) => text.includes(word));
  };

  // ---------- the frame: language bar, tabs, panels ----------
  const root = element('div', 'editor-texts');
  const bar = createLanguageBar(own, names, deps.frame, {
    pick(language) {
      const off = tab === 'ruleTexts' && filter === 'missing' && beside === language;
      filter = off ? 'rules' : 'missing';
      beside = language;
      besideChosen = true;
      tab = 'ruleTexts';
      clearSearch();
      relist();
    },
    remove: askToRemove,
    add(language) {
      const step = textStep('newLanguage', { language: names[language] });
      const put = (on: boolean) => {
        if (on) added.add(language);
        else added.delete(language);
        render();
      };
      added.add(language);
      beside = language;
      besideChosen = true;
      history.record(
        sessionChange(
          step,
          () => put(true),
          () => put(false),
        ),
      );
      render();
    },
    beside(language) {
      beside = language;
      besideChosen = true;
      if (language === null && filter === 'missing') filter = 'rules';
      relist();
    },
  });
  const tabs = createTabRow(TEXTS_TABS, own.tabs, own.tabsLabel, (next) => {
    tab = next;
    render();
  });
  const panels: Record<TextsTab, HTMLElement> = {
    map: element('div', 'editor-texts__panel'),
    ruleTexts: element('div', 'editor-texts__panel editor-texts__ruletexts'),
    pages: element('div', 'editor-texts__panel editor-texts__other'),
    files: element('div', 'editor-texts__panel editor-texts__other'),
  };
  panels.pages.append(notBuiltCard(words.shell.notBuiltTitle, own.pagesNotBuilt).card);
  panels.files.append(notBuiltCard(words.shell.notBuiltTitle, own.filesNotBuilt).card);
  root.append(bar.element, tabs.element, ...Object.values(panels));

  // ---------- „Mapa” ----------
  const mapTab = createMapTab(own, names, {
    text(field, language, value) {
      const entry = texts.entries().find((each) => each.place.kind === field);
      if (entry !== undefined) commitText(entry, language, value);
      showMap();
    },
    author(value) {
      commit(setAuthor(model, value), null);
      showMap();
    },
    music(piece) {
      commit(setMusic(model, piece), null);
      showMap();
    },
  });
  panels.map.append(mapTab.element);

  // ---------- „Teksty reguł” ----------
  const tools = element('div', 'editor-texts__tools');
  tools.setAttribute('role', 'toolbar');
  tools.setAttribute('aria-label', table.listLabel);
  const searchField = createSearchField(
    { placeholder: table.search, label: table.searchLabel, tip: table.searchTip },
    'editor-texts__search',
    () => {
      search = searchField.input.value;
      relist();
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
  tools.append(searchField.element, missingButton, unusedButton, countLine);
  const tableView = createTextTable(table, {
    describe: (row) => rowView(row, currentEntry(row), rowContext()),
    commit(row, language, value) {
      commitText(currentEntry(row), language, value);
    },
    open: openRow,
    drop(row) {
      const { place } = row.entry;
      if (place.kind !== 'record' || !row.unnamed) return;
      commit(dropText(model, place.subMap, place.text), null);
      relist();
    },
  });
  const emptyNote = element('div', 'editor-texts__empty');
  const hint = element('p', 'editor-note editor-texts__hint');
  write(hint, table.oneLanguage);
  panels.ruleTexts.append(tools, tableView.element, emptyNote, hint);

  missingButton.addEventListener('click', () => {
    if (isDisabled(missingButton)) return;
    if (filter === 'missing') filter = 'rules';
    else {
      filter = 'missing';
      beside ??= optional()[0] ?? null;
    }
    relist();
  });
  unusedButton.addEventListener('click', () => {
    filter = filter === 'unused' ? 'rules' : 'unused';
    relist();
  });

  function clearSearch(): void {
    search = '';
    searchField.input.value = '';
  }

  /** What the table's words read now. */
  function rowContext(): RowContext {
    return {
      map: model,
      words: own,
      names,
      required: required(),
      beside,
      unused: filter === 'unused',
      stale,
      localeTag: tag,
    };
  }

  function openRow(row: TextRow): void {
    if (!rowLeads(row)) return;
    if (row.where.kind === 'rule') {
      deps.openRule(row.where.rule);
      return;
    }
    tab = 'map';
    render();
    mapTab.focus(row.kind === 'mapName' ? 'title' : 'description', beside ?? required());
  }

  // ---------- edits ----------
  function sessionChange(name: CatalogueText, apply: () => void, revert: () => void) {
    return { stage: 'texts', subMap: null, name, bytes: 0, apply, revert } as const;
  }

  /** Commit `edit` as the stage's own: the table keeps its rows, and only what changed is drawn. */
  function commit(edit: TextEdit, key: string | null): void {
    committing = true;
    try {
      commitTextEdit(model, history, edit);
    } finally {
      committing = false;
    }
    drawCounts();
    if (key !== null) tableView.refresh(key);
  }

  /** Write a text, marking its translations „do sprawdzenia” when the required language changed. */
  function commitText(entry: MapTextEntry, language: Language, value: string): void {
    const edit = setText(model, entry, language, value);
    if (!edit.swaps.some((swap) => swap.next !== swap.base)) return;
    const key = placeKey(entry.place);
    const main = required();
    if (language === main) {
      const translated = LANGUAGES.filter((each) => each !== main && entry.words[each] !== undefined);
      stale.requiredChanged(key, entry.words[main], translated);
    } else stale.translated(key, language);
    commit(edit, key);
  }

  function askToRemove(language: Language): void {
    const removal = removeLanguage(model, language, names[language]);
    const run = (): void => {
      if (beside === language) beside = null;
      if (filter === 'missing' && beside === null) filter = 'rules';
      const put = (on: boolean) => {
        if (on) added.delete(language);
        else added.add(language);
      };
      const wasAdded = added.has(language);
      committing = true;
      history.begin(removal.edit.step);
      try {
        if (wasAdded) {
          put(true);
          history.record(
            sessionChange(
              removal.edit.step,
              () => put(true),
              () => put(false),
            ),
          );
        }
        commitTextEdit(model, history, removal.edit);
      } finally {
        history.end();
        committing = false;
      }
      relist();
    };
    if (removal.texts + removal.voices === 0) {
      run();
      return;
    }
    dialog = openRemovalDialog({
      words: own.languages.dialog,
      language: names[language],
      removal,
      localeTag: tag,
      scale: deps.scale(),
      confirm: run,
      closed: () => {
        dialog = null;
      },
    });
  }

  // ---------- drawing ----------
  function barView() {
    const main = required();
    const others = optional();
    const entries = texts.entries();
    return {
      required: main,
      optional: others.map((language) => ({
        language,
        missing: missingTexts(entries, language, main).length,
      })),
      pressed: tab === 'ruleTexts' && filter === 'missing' ? beside : null,
      beside,
      free: LANGUAGES.filter((language) => language !== main && !others.includes(language)),
    };
  }

  function drawTabs(): void {
    const pages = [model.main, ...model.subMaps.values()].reduce(
      (count, scope) => count + scope.briefing.pages.length,
      0,
    );
    tabs.update(tab, {
      map: null,
      ruleTexts: filteredRows(allRows(), { kind: 'rules' }).length,
      pages,
      files: model.meta.assets.length,
    });
    for (const id of TEXTS_TABS) setHidden(panels[id], id !== tab);
  }

  function showMap(): void {
    mapTab.show(mapTabView(model, rowContext()));
  }

  /** The count line, the language bar and the tabs: what a commit changes besides its own cells. */
  function drawCounts(): void {
    bar.show(barView());
    drawTabs();
    const text = countText(allRows(), listed.length, filter, searchWords(search).length > 0, rowContext());
    write(countLine, text);
    if (tab === 'map') showMap();
  }

  /** List the table's rows anew from the filter and the search. */
  function relist(): void {
    const query = searchWords(search);
    listed = filteredRows(allRows(), rowFilter()).filter((row) => matches(row, query));
    render();
  }

  function render(): void {
    const others = optional();
    if (beside !== null && !others.includes(beside)) beside = null;
    if (!besideChosen && beside === null) beside = others[0] ?? null;
    if (filter === 'missing' && beside === null) filter = 'rules';
    const main = required();
    const other = beside;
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
    tableView.show(listed);
    const nothingAtAll = filter === 'rules' && searchWords(search).length === 0 && listed.length === 0;
    setHidden(tableView.element, nothingAtAll);
    setHidden(emptyNote, !nothingAtAll);
    if (nothingAtAll) showEmpty();
    setHidden(hint, others.length > 0);
    drawCounts();
  }

  function showEmpty(): void {
    const skirmish = model.meta.kind === 'skirmish';
    const { card } = notBuiltCard(table.empty.title, skirmish ? table.empty.skirmish : table.empty.scenario);
    const nodes: HTMLElement[] = [card];
    if (!skirmish) {
      const recipes = button('on-button on-button--primary');
      write(recipes, table.empty.recipes);
      setDisabled(recipes, true);
      setTip(recipes, words.rules.list.recipesNotBuilt);
      nodes.push(recipes);
    }
    emptyNote.replaceChildren(...nodes);
  }

  // The stage follows the documents in place, an undo or redo of any stage's step included; the
  // documents one step changes are listed once, after the step.
  let relisting = false;
  const unlisten = model.listen((change) => {
    if (change.kind !== 'document' || committing || relisting) return;
    relisting = true;
    queueMicrotask(() => {
      relisting = false;
      relist();
    });
  });
  relist();

  return {
    element: root,
    openPopover() {
      if (dialog !== null) return dialog;
      return bar.openPopover();
    },
    dispose() {
      unlisten();
      dialog?.close();
      bar.dispose();
      tableView.dispose();
    },
  };
}
