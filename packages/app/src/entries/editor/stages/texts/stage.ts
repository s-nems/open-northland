import { LANGUAGES, type Language } from '@open-northland/data';
import type {
  AssetId,
  BriefingDocument,
  GroupId,
  PageId,
  RuleId,
  SubMapId,
  TextId,
} from '@open-northland/data/map-format';
import type { AssetStep } from '@open-northland/editor/assets';
import { type History, swapChanges } from '@open-northland/editor/history';
import type { CatalogueText, MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  commitTextEdit,
  dropText,
  type MapTextEntry,
  type MissingParagraph,
  mapTexts,
  missingParagraphs,
  removeLanguage,
  setAuthor,
  setMusic,
  setText,
  type TextEdit,
  textStep,
} from '@open-northland/editor/texts';
import type { EnvelopeWriter } from '../../../../content/transfer/index.js';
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
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../i18n/index.js';
import type { EditorDialog } from '../../shell/dialog.js';
import type { GameSoundPlayer } from '../../shell/game-sound.js';
import { typedMapName } from '../../shell/map-text.js';
import { notBuiltCard } from '../../shell/panels.js';
import { createSearchField } from '../../shell/search-field.js';
import { createStepWatch } from '../../shell/step-watch.js';
import { createTabRow } from '../../shell/tab-row.js';
import type { ToastAction } from '../../shell/toast.js';
import type { UploadConverter } from '../../uploads/convert.js';
import type { RecipeId } from '../rules/recipes/view.js';
import { createFilesPanel } from './files/panel.js';
import { openKindDialog } from './kind-dialog.js';
import { createLanguageBar } from './language-bar.js';
import { createMapTab, mapTabView } from './map-tab.js';
import type { PagePlace } from './pages/rows.js';
import { createPagesTab, type RuleLineAt } from './pages/tab.js';
import { openRemovalDialog } from './removal-dialog.js';
import { countText, type RowContext, rowLeads, rowSearchText, rowView } from './row-words.js';
import {
  type AddonWithTexts,
  createRowMaker,
  filteredRows,
  placeKey,
  type RowFilter,
  type TableFilter,
  type TextRow,
} from './rows.js';
import { createStaleMarks } from './stale.js';
import { createTextTable, type TableCell } from './table.js';
import { changedText, type TextChange, textDocuments } from './travel.js';
import './texts.css';

/** The tabs of the stage (UI.md "Teksty i pliki"), in their order. */
const TEXTS_TABS = ['map', 'ruleTexts', 'pages', 'files'] as const;
/** The steps of the list of files: a file added there, removed or put in another's place. */
const FILE_STEPS: ReadonlySet<string> = new Set(
  (['newFile', 'removeFile', 'removeUnused', 'replaceFile'] satisfies readonly AssetStep[]).map(
    (step) => `texts.steps.${step}`,
  ),
);
type TextsTab = (typeof TEXTS_TABS)[number];

export interface TextsStageDeps {
  readonly words: EditorMessages;
  /** The open map. */
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which a new page and the rules' links belong to. */
  readonly scope: MapScopeModel;
  readonly history: History;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** Open the Rules stage on a rule of the scope shown, at a line of it when `from` names one, leaving
   *  the trail `from.trail` back here. */
  readonly openRule: (rule: RuleId, from: RuleOpening) => void;
  /** Show the main map or sub-map `subMap` in place of the one shown, open on its rule `rule`. */
  readonly openRuleIn: (subMap: SubMapId | null, rule: RuleId) => void;
  /** Open the Rules stage on a people group or an add-on of the main map, leaving the trail `trail`
   *  back here. */
  readonly openInRules: (thing: RulesThing, trail: string) => void;
  /** Open the Players stage on the name of `seat` of the main map, leaving the trail `trail` back
   *  here. */
  readonly openPlayer: (seat: number, trail: string) => void;
  /** Show a passing note, with at most one action. */
  readonly toast: (text: string, action?: ToastAction) => void;
  /** Converts the files the author uploads; the stage stops it when it goes. */
  readonly uploads: UploadConverter;
  /** Measures what a room sends a joining player; the stage stops it when it goes. */
  readonly envelopes: EnvelopeWriter;
  /** The player of the game's sounds, which the music piece plays through. */
  readonly sounds: GameSoundPlayer;
}

/** What else of the Rules stage a text belongs to, a people group's name or an add-on's text, or the
 *  recipes it opens from a button of its own. */
export type RulesThing =
  | { readonly kind: 'group'; readonly group: GroupId }
  | { readonly kind: 'addon'; readonly addon: AddonWithTexts }
  | { readonly kind: 'recipes'; readonly recipe: RecipeId | null };

/** Where a rule opens and the trail that leads back. */
export interface RuleOpening {
  readonly trail: string;
  readonly line?: RuleLineAt;
}

/** The Teksty i pliki stage. */
export interface TextsStage {
  readonly element: HTMLElement;
  /** The stage's popover or dialog that is open, which takes the keys. */
  openPopover(): { close(): void } | undefined;
  /** Back from a place „Gdzie” led to: the keyboard returns to the cell it left. */
  returned(): void;
  /** An undo or redo of step `step` of this stage just changed the map: a step of the list of files
   *  opens „Pliki” on the file it changed, a page another step changed opens in „Odprawy”. */
  travelled(step: CatalogueText): void;
  /** Another stage opened: no recording or music plays on out of view. */
  left(): void;
  /** Open page `page` of the main map (null) or sub-map `subMap` in „Odprawy”, the keyboard on its
   *  title in the required language. */
  openPage(subMap: SubMapId | null, page: PageId): void;
  /** Open text `text` of the main map (null) or sub-map `subMap` in „Teksty reguł”, the keyboard on
   *  its row in the second language shown, else in the required one. */
  openText(subMap: SubMapId | null, text: TextId): void;
  /** Open „Teksty reguł” on the texts `language` misses, the keyboard on the first of them, as the
   *  language's chip does. */
  showMissing(language: Language): void;
  /** Open „Mapa”, the keyboard on the description in the required language. */
  openDescription(): void;
  /** Open „Pliki”, the keyboard on the row of file `asset`. */
  openFile(asset: AssetId): void;
  /** Writes „Nazwa mapy” in the required language as the stage's own field writes it, for the top
   *  bar's field. */
  renameMap(name: string): void;
  dispose(): void;
}

/**
 * The Teksty i pliki stage (UI.md "Teksty i pliki"): the language bar over the tabs „Mapa”, „Teksty
 * reguł”, „Odprawy” and „Pliki”. Every edit is one undo step through the texts model, and the stage
 * follows the documents the model holds, an undo included.
 */
export function createTextsStage(deps: TextsStageDeps): TextsStage {
  const { words, history, model, scope } = deps;
  const own = words.texts;
  const table = own.table;
  const tag = bcp47Tag();
  const names: Readonly<Record<Language, string>> = messages().mainMenu.settings.languageNames;
  const texts = mapTexts(model);
  const stale = createStaleMarks();

  let tab: TextsTab = 'map';
  /** The tab last drawn, whose recording stops when another one opens. */
  let drawnTab: TextsTab = tab;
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
  /** The cell the keyboard left for a place „Gdzie” led to. */
  let left: TableCell | null = null;

  const required = (): Language => model.meta.language;
  const optional = (): Language[] => {
    const written = new Set<Language>([...texts.languages(), ...added]);
    return LANGUAGES.filter((language) => language !== required() && written.has(language));
  };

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
    pick(language, byKeyboard) {
      // A language that misses only paragraphs of converted pages: the first of them opens.
      if (texts.missingCount(language) === 0 && missingIn(language).length > 0) {
        openMissingParagraph(language);
        return;
      }
      const off = tab === 'ruleTexts' && filter === 'missing' && beside === language;
      filter = off ? 'rules' : 'missing';
      beside = language;
      besideChosen = true;
      tab = 'ruleTexts';
      clearSearch();
      relist();
      if (byKeyboard && !off) tableView.focusFirstMissing();
    },
    remove: askToRemove,
    add(language) {
      const step = textStep('newLanguage', { language: names[language] });
      const previous = beside;
      const put = (on: boolean) => {
        if (on) added.add(language);
        else added.delete(language);
        // Undoing the language shows beside what stood there before it.
        beside = on ? language : previous;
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
    pages: element('div', 'editor-texts__panel'),
    files: element('div', 'editor-texts__panel'),
  };
  root.append(bar.element, tabs.element, ...Object.values(panels));

  // ---------- „Pliki” and the menu picture ----------
  const files = createFilesPanel({
    words: own,
    shell: words.shell,
    names,
    localeTag: tag,
    model,
    history,
    uploads: deps.uploads,
    envelopes: deps.envelopes,
    scale: deps.scale,
    toast: (text) => deps.toast(text),
    open(next) {
      if (tab === next) return;
      tab = next;
      render();
    },
    shown: () => tab === 'files',
    slotsChanged() {
      if (tab === 'pages') pages.showFiles();
    },
    pageRefused(place) {
      if (tab === 'pages') pages.refused(place);
    },
    openPage(place) {
      tab = 'pages';
      render();
      pages.revealFile(place);
    },
    pageName: (subMap, id) => pages.nameOf({ subMap, id }),
  });
  panels.files.append(files.tab);

  // ---------- „Mapa” ----------
  const mapTab = createMapTab(
    own,
    words.first.newMap.kinds,
    names,
    {
      kind(kind) {
        dialog = openKindDialog({
          words,
          model,
          history,
          kind,
          scale: deps.scale(),
          closed: () => {
            dialog = null;
            showMap();
          },
        });
      },
      text(field, language, value) {
        const entry = texts.entryOf({ kind: field });
        // The map's name takes typing as the top bar and „Nowa mapa” take it.
        if (entry !== undefined) commitText(entry, language, field === 'title' ? typedMapName(value) : value);
        showMap();
      },
      author(value) {
        const edit = setAuthor(model, value);
        commit(edit, null);
        if (edit.clipped) deps.toast(own.map.clipped);
        showMap();
      },
      music(piece) {
        commit(setMusic(model, piece), null);
        showMap();
      },
    },
    files.slot,
    { player: deps.sounds, words: words.shell.preview },
  );
  panels.map.append(mapTab.element);

  // ---------- „Odprawy” ----------
  const pages = createPagesTab({
    words,
    model,
    scope,
    texts,
    names,
    localeTag: tag,
    beside: () => beside,
    stale,
    scale: deps.scale,
    commit: (edit) => commit(edit, null),
    commitText,
    openRuleIn: deps.openRuleIn,
    openRule(rule, line, trail) {
      left = null;
      deps.openRule(rule, { trail, line });
    },
    openOpening(trail) {
      left = null;
      deps.openInRules({ kind: 'recipes', recipe: 'opening' }, trail);
    },
    toast: deps.toast,
    undo: () => history.undo(),
    files: files.pages,
    openFile(id) {
      tab = 'files';
      render();
      files.reveal(id);
    },
  });
  panels.pages.append(pages.element);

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
  // Under „Tylko brakujące”: the paragraphs of briefing pages the language misses, which the table
  // of the map's texts does not hold, with the way to the first of them.
  const pagesLine = element('p', 'editor-note editor-texts__pagesline');
  const pagesCount = element('span', '');
  const pagesOpen = button('editor-texts__link');
  write(pagesOpen, table.missingPagesOpen);
  pagesOpen.addEventListener('click', () => {
    if (beside !== null) openMissingParagraph(beside);
  });
  pagesLine.append(pagesCount, pagesOpen);
  tools.append(searchField.element, missingButton, unusedButton, countLine, pagesLine);
  const tableView = createTextTable(table, words.shell, {
    describe: (row) => rowView(row, currentEntry(row), rowContext()),
    commit(row, language, value, joined) {
      commitText(currentEntry(row), language, value);
      if (joined) deps.toast(table.joinedLines);
    },
    open: openRow,
    drop(row) {
      const { place } = row.entry;
      if (place.kind !== 'record' || !row.unnamed) return;
      const at = listed.indexOf(row);
      commit(dropText(model, place.subMap, place.text), null);
      relist();
      deps.toast(table.dropped, { label: words.shell.undo, run: () => history.undo() });
      const next = listed[Math.min(at, listed.length - 1)];
      if (next !== undefined) tableView.focus({ key: next.key, slot: 0 });
    },
  });
  const emptyNote = element('div', 'editor-texts__empty');
  const hint = element('p', 'editor-note editor-texts__hint');
  write(hint, table.oneLanguage);
  const keysHint = element('p', 'editor-note editor-texts__hint');
  write(keysHint, table.keysHint);
  panels.ruleTexts.append(tools, tableView.element, emptyNote, keysHint, hint);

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
      shown: scope.subMap,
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
      tab = 'pages';
      render();
      pages.reveal({ subMap: row.subMap, id: page.page }, page.block, beside ?? required());
      return;
    }
    tab = 'map';
    render();
    mapTab.focus(row.kind === 'mapName' ? 'title' : 'description', beside ?? required());
  }

  /** The text an undo or redo changed, in the language it changed in: the map's name or description on
   *  „Mapa”, a record's cell in „Teksty reguł”. */
  function showChanged({ place, language }: TextChange): void {
    if (language !== required() && optional().includes(language)) {
      beside = language;
      besideChosen = true;
    }
    if (place.kind === 'title' || place.kind === 'description') {
      tab = 'map';
      render();
      mapTab.focus(place.kind, language);
      return;
    }
    if (place.kind !== 'record') return;
    const key = placeKey(place);
    // A text no rule or player shows is listed among „Nieużywane”.
    const ofRules = filteredRows(allRows(), { kind: 'rules' }).some((row) => row.key === key);
    tab = 'ruleTexts';
    filter = ofRules ? 'rules' : 'unused';
    clearSearch();
    relist();
    tableView.focus({ key, slot: language === beside ? 1 : 0 });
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
    if (edit.clipped) deps.toast(own.map.clipped);
    if (!edit.swaps.some(swapChanges)) return;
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
    if (removal.texts + removal.pages + removal.voices === 0) {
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

  /** Per briefing read, the paragraphs of its converted pages each language misses. */
  const missed = new WeakMap<BriefingDocument, Map<Language, readonly MissingParagraph[]>>();
  /** The paragraphs of converted pages a reader of `language` does not read in it, the main map's first. */
  function missingIn(language: Language): { readonly place: PagePlace; readonly block: number }[] {
    return [model.main, ...model.subMaps.values()].flatMap(({ subMap, briefing }) => {
      const known = missed.get(briefing) ?? new Map<Language, readonly MissingParagraph[]>();
      missed.set(briefing, known);
      const found = known.get(language) ?? missingParagraphs(briefing, language);
      known.set(language, found);
      return found.map(({ page, block }) => ({ place: { subMap, id: page }, block }));
    });
  }
  /** Open the first paragraph of a converted page `language` misses, beside the required language. */
  function openMissingParagraph(language: Language): void {
    const [first] = missingIn(language);
    if (first === undefined) return;
    beside = language;
    besideChosen = true;
    tab = 'pages';
    render();
    pages.revealParagraph(first.place, language, first.block);
  }

  // ---------- drawing ----------
  function barView() {
    const main = required();
    const others = optional();
    return {
      required: main,
      optional: others.map((language) => ({
        language,
        // A paragraph of a converted page emptied in the language shows the player nothing.
        missing: texts.missingCount(language) + missingIn(language).length,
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
    files.show();
  }

  function showMap(): void {
    mapTab.show(mapTabView(model, rowContext(), files.showSlot()));
  }

  /** The count line, the language bar and the tabs: what a commit changes besides its own cells. */
  function drawCounts(): void {
    bar.show(barView());
    drawTabs();
    const text = countText(allRows(), listed.length, filter, searchWords(search).length > 0, rowContext());
    const inPages = filter === 'missing' && beside !== null ? missingIn(beside).length : 0;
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
    if (tab === 'map') showMap();
    if (tab === 'pages') pages.show();
    pages.remember();
  }

  /** List the table's rows anew from the filter and the search. */
  function relist(): void {
    const query = searchWords(search);
    listed = filteredRows(allRows(), rowFilter()).filter((row) => matches(row, query));
    render();
  }

  function render(): void {
    if (tab !== drawnTab) {
      files.silence();
      deps.sounds.stop();
    }
    drawnTab = tab;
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
    tableView.show(listed, filter === 'missing');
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
    // The chip counts the texts outside the rules too: say where they are.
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

  // The stage follows the documents in place, an undo or redo of any stage's step included; the
  // documents one step changes are listed once, after the step.
  let relisting = false;
  const steps = createStepWatch(() => textDocuments(model), history);
  const unlisten = model.listen((change) => {
    if (change.kind !== 'document') return;
    steps.heard();
    if (committing || relisting) return;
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
      return dialog ?? pages.dialog() ?? files.dialog ?? bar.openPopover();
    },
    returned() {
      if (left !== null) tableView.focus(left);
      else pages.returned();
      left = null;
    },
    left() {
      files.silence();
      deps.sounds.stop();
    },
    travelled(step) {
      files.travelled();
      // A step of the list of files changed a file, whatever pages show it.
      if (FILE_STEPS.has(step.key)) {
        tab = 'files';
        render();
        files.revealChange(steps.before().meta.assets);
        return;
      }
      const change = pages.changed();
      if (change !== null) {
        tab = 'pages';
        render();
        pages.open(change);
        return;
      }
      const text = changedText(steps.before(), textDocuments(model));
      if (text !== null) showChanged(text);
    },
    openPage(subMap, page) {
      tab = 'pages';
      render();
      pages.reveal({ subMap, id: page }, 'title', required());
    },
    openText(subMap, text) {
      tab = 'ruleTexts';
      filter = 'rules';
      clearSearch();
      relist();
      tableView.focus({
        key: placeKey({ kind: 'record', subMap, text }),
        slot: beside === null ? 0 : 1,
      });
    },
    showMissing(language) {
      filter = 'missing';
      beside = language;
      besideChosen = true;
      tab = 'ruleTexts';
      clearSearch();
      relist();
      tableView.focusFirstMissing();
    },
    openDescription() {
      tab = 'map';
      render();
      mapTab.focus('description', required());
    },
    openFile(asset) {
      tab = 'files';
      render();
      files.reveal(asset);
    },
    renameMap(name) {
      const entry = texts.entryOf({ kind: 'title' });
      if (entry !== undefined) commitText(entry, required(), name);
      showMap();
    },
    dispose() {
      unlisten();
      dialog?.close();
      bar.dispose();
      tableView.dispose();
      pages.dispose();
      files.dispose();
      mapTab.dispose();
    },
  };
}
