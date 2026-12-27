import type { AssetId, SubMapId } from '@open-northland/data';
import { LANGUAGES, type Language } from '@open-northland/data';
import type { AssetStep } from '@open-northland/editor/assets';
import { createStepWatch, type History, swapChanges } from '@open-northland/editor/history';
import type { CatalogueText, MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  changedText,
  clearMode,
  commitTextEdit,
  type MapTextEntry,
  type MissingParagraph,
  mapTexts,
  missingParagraphs,
  type PagePlace,
  setAuthor,
  setModeOf,
  setMusic,
  setText,
  setTrait,
  type TextChange,
  type TextEdit,
  textDocuments,
} from '@open-northland/editor/texts';
import { bcp47Tag, messages } from '@open-northland/i18n';
import {
  type BriefingDocument,
  type GroupId,
  MapId,
  type PageId,
  type QuestionId,
  type RuleId,
  type TextId,
} from '@open-northland/map-format';
import { element, setHidden } from '@open-northland/ui/parts/dom';
import type { EditorDialog } from '../../controls/dialog.js';
import type { FilmPreview } from '../../controls/film-preview.js';
import { createTabRow } from '../../controls/tab-row.js';
import type { ToastAction } from '../../controls/toast.js';
import type { EditorMessages } from '../../i18n/index.js';
import type { MapChoice } from '../../reading/map-choices.js';
import type { GameSoundPlayer } from '../../shell/game-sound.js';
import type { MapPick } from '../../shell/map/armed.js';
import { typedMapName } from '../../shell/map-text.js';
import type { UploadConverter } from '../../uploads/convert.js';
import type { FilmJobs } from '../../uploads/film/jobs.js';
import type { RecipeId } from '../rules/recipes/view.js';
import { createFilesPanel, type PageFiles } from './files/panel.js';
import type { RoomSize } from './files/room-size.js';
import { openKindDialog } from './kind-dialog.js';
import { createLanguages } from './languages/languages.js';
import { createMapTab, mapTabView } from './map-tab.js';
import { createPagesTab, type RuleLineAt } from './pages/tab.js';
import type { RowContext } from './row-words.js';
import { placeKey } from './rows.js';
import { createRuleTexts } from './rule-texts.js';
import { createStaleMarks } from './stale.js';
import './texts.css';

/** The tabs of the stage, in their order. */
const TEXTS_TABS = ['map', 'ruleTexts', 'pages', 'files'] as const;
/** The steps of the list of files: a file added there, removed, renamed or put in another's place. */
const FILE_STEPS: ReadonlySet<string> = new Set(
  (
    [
      'newFile',
      'removeFile',
      'removeUnused',
      'replaceFile',
      'renameFile',
      'filmSubtitles',
    ] satisfies readonly AssetStep[]
  ).map((step) => `texts.steps.${step}`),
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
  /** Show the main map or sub-map `subMap` in place of the one shown, Reguły open on its question
   *  `question`. */
  readonly openQuestionIn: (subMap: SubMapId | null, question: QuestionId) => void;
  /** Move the view to `nodes` of the main map or sub-map `subMap`, showing that map first. */
  readonly showNodes: (
    subMap: SubMapId | null,
    nodes: readonly { readonly hx: number; readonly hy: number }[],
  ) => void;
  /** Arm the map the view shows for `pick`: the place a map view of a page shows. */
  readonly arm: (pick: MapPick) => void;
  /** End the armed pick without calling it cancelled: the row it waited for shows otherwise or went. */
  readonly release: () => void;
  /** Open the Rules stage on a people group or the recipes of the main map, leaving the trail `trail`
   *  back here. */
  readonly openInRules: (thing: RulesThing, trail: string) => void;
  /** Open the Players stage on the name of `seat` of the main map, leaving the trail `trail` back
   *  here. */
  readonly openPlayer: (seat: number, trail: string) => void;
  /** Show a passing note, with at most one action. */
  readonly toast: (text: string, action?: ToastAction) => void;
  /** Converts the files the author uploads; the stage stops it when it goes. */
  readonly uploads: UploadConverter;
  /** What a room sends a joining player, the session's. */
  readonly room: RoomSize;
  /** The films the session converts. */
  readonly films: FilmJobs;
  /** Plays a film of the map in a window, the one player of every stage. */
  readonly filmPreview: FilmPreview;
  /** The player of the game's sounds, which the music piece plays through. */
  readonly sounds: GameSoundPlayer;
  /** The maps the game lists, which this map may be a mode of. */
  readonly maps: readonly MapChoice[];
}

/** What else of the Rules stage a text belongs to, a people group's name, or the recipes it opens from
 *  a button of its own. */
export type RulesThing =
  | { readonly kind: 'group'; readonly group: GroupId }
  | { readonly kind: 'recipes'; readonly recipe: RecipeId | null };

/** Where a rule opens and the trail that leads back. */
export interface RuleOpening {
  readonly trail: string;
  readonly line?: RuleLineAt;
}

/** The Teksty i pliki stage. */
export interface TextsStage {
  readonly element: HTMLElement;
  /** The map's files as a slot of another stage takes them: a question's picture in Reguły. */
  readonly files: PageFiles;
  /** The stage's popover or dialog that is open, which takes the keys. */
  openPopover(): { close(): void } | undefined;
  /** Back from a place „Gdzie” led to: the keyboard returns to the cell it left. */
  returned(): void;
  /** An undo or redo of step `step` of this stage just changed the map: a step of the list of files
   *  opens „Pliki” on the file it changed, a page another step changed opens in „Odprawy”. */
  travelled(step: CatalogueText): void;
  /** The stage shows again: what the documents changed while it was closed is listed now. */
  opened(): void;
  /** Another stage opened: no recording or music plays on out of view. */
  left(): void;
  /** Open page `page` of the main map (null) or sub-map `subMap` in „Odprawy”, the keyboard on its
   *  title in the required language. */
  openPage(subMap: SubMapId | null, page: PageId): void;
  /** Open text `text` of the main map (null) or sub-map `subMap` in „Teksty reguł”, the keyboard on
   *  its row in the second language shown, else in the required one. */
  openText(subMap: SubMapId | null, text: TextId): void;
  /** Open „Teksty reguł” on the texts `language` misses, that language beside the required one, the
   *  keyboard on the first of them. */
  showMissing(language: Language): void;
  /** Open „Mapa”, the keyboard on the description in the required language. */
  openDescription(): void;
  /** Open „Mapa”, the keyboard on the map this one is a mode of. */
  openMode(): void;
  /** Open „Pliki”, the keyboard on the row of file `asset`. */
  openFile(asset: AssetId): void;
  /** Writes „Nazwa mapy” in the required language as the stage's own field writes it, for the top
   *  bar's field. */
  renameMap(name: string): void;
  dispose(): void;
}

/**
 * The Teksty i pliki stage: the language bar over the tabs „Mapa”, „Teksty
 * reguł”, „Odprawy” and „Pliki”. Every edit is one undo step through the texts model, and the stage
 * follows the documents the model holds, an undo included.
 */
export function createTextsStage(deps: TextsStageDeps): TextsStage {
  const { words, history, model, scope } = deps;
  const own = words.texts;
  const tag = bcp47Tag();
  const names: Readonly<Record<Language, string>> = messages().mainMenu.settings.languageNames;
  const texts = mapTexts(model);
  const stale = createStaleMarks();

  let tab: TextsTab = 'map';
  /** The tab last drawn, whose recording stops when another one opens. */
  let drawnTab: TextsTab = tab;
  /** Set while the stage commits a field of its own, which redraws only what the field changed. */
  let committing = false;
  /** Whether the stage shows, and whether a document changed while it did not: a closed stage lists
   *  the texts when it opens, not on every edit of another stage. */
  let shown = false;
  let behind = false;
  let dialog: EditorDialog | null = null;

  const required = (): Language => model.meta.language;

  // ---------- the frame: language bar, tabs, panels ----------
  const root = element('div', 'editor-texts');
  const languages = createLanguages({
    words: own,
    model,
    history,
    texts,
    names,
    localeTag: tag,
    frame: deps.frame,
    scale: deps.scale,
    missingCount,
    quietly,
    render,
    relist,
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
  root.append(tabs.element, languages.element, ...Object.values(panels));

  // ---------- „Pliki” and the menu picture ----------
  const files = createFilesPanel({
    words: own,
    shell: words.shell,
    names,
    localeTag: tag,
    model,
    history,
    uploads: deps.uploads,
    room: deps.room,
    films: deps.films,
    filmPreview: deps.filmPreview,
    languages: () => [required(), ...languages.optional()],
    scale: deps.scale,
    toast: deps.toast,
    open(next) {
      if (tab === next) return;
      tab = next;
      render();
    },
    shown: () => tab === 'files',
    slotsChanged() {
      if (tab === 'pages') pages.showFiles();
      // The music line lists the recordings and shows an upload converting and its refusals.
      if (tab === 'map') showMap();
    },
    musicRefused() {
      tab = 'map';
      render();
    },
    pageRefused(place) {
      if (tab === 'pages') pages.refused(place);
    },
    openRule: (subMap, rule) => deps.openRuleIn(subMap, rule),
    openQuestion: (subMap, question) => deps.openQuestionIn(subMap, question),
    openPage(use) {
      tab = 'pages';
      render();
      pages.revealFile(use);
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
        const typed = field === 'title' ? typedMapName(value) : value;
        if (entry !== undefined) commitText(entry, language, typed);
        showMap();
        // A name the format requires keeps its last language, so emptying that one changed nothing.
        const kept = typed.trim() === '' && texts.entryOf({ kind: field })?.words[language] !== undefined;
        if (!kept) return null;
        return field === 'title' ? words.shell.mapNameEmpty : words.rules.things.nameEmpty;
      },
      author(value) {
        const edit = setAuthor(model, value);
        commit(edit, null);
        if (edit.clipped) deps.toast(own.map.clipped);
        showMap();
      },
      trait(label, value) {
        commit(setTrait(model, label, value), null);
        showMap();
      },
      music(subMap, piece) {
        commit(setMusic(model, subMap, piece), null);
        showMap();
      },
      musicUpload: (subMap, file) => files.pages.upload(file, { kind: 'music', subMap }),
      musicDismiss(subMap) {
        files.pages.dismiss({ kind: 'music', subMap });
        showMap();
      },
      modeOf(of) {
        commit(of === null ? clearMode(model) : setModeOf(model, of), null);
        showMap();
      },
    },
    files.slot,
    { player: deps.sounds, words: words.shell.preview },
    files.pages.context,
    deps.maps.filter((map) => map.id !== model.meta.header.map && MapId.safeParse(map.id).success),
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
    beside: languages.beside,
    stale,
    scale: deps.scale,
    commit: (edit) => commit(edit, null),
    commitText,
    openRuleIn: deps.openRuleIn,
    openRule(rule, line, trail) {
      ruleTexts.forget();
      deps.openRule(rule, { trail, line });
    },
    openOpening(trail) {
      ruleTexts.forget();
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
    showNodes: deps.showNodes,
    arm: deps.arm,
    release: deps.release,
  });
  panels.pages.append(pages.element);

  // ---------- „Teksty reguł” ----------
  const ruleTexts = createRuleTexts({
    words,
    model,
    scope,
    texts,
    names,
    localeTag: tag,
    panel: panels.ruleTexts,
    languages,
    context: rowContext,
    missingCount,
    openMissingParagraph,
    commit,
    commitText,
    render,
    toast: deps.toast,
    undo: () => history.undo(),
    openRule: deps.openRule,
    openRuleIn: deps.openRuleIn,
    openInRules: deps.openInRules,
    openPlayer: deps.openPlayer,
    openPage(place, text) {
      tab = 'pages';
      render();
      pages.reveal(place, text, languages.beside() ?? required());
    },
    openMap(field) {
      tab = 'map';
      render();
      mapTab.focus(field, languages.beside() ?? required());
    },
  });

  /** What a row's words read now, but for „Nieużywane”, which „Teksty reguł” holds. */
  function rowContext(): Omit<RowContext, 'unused'> {
    return {
      map: model,
      shown: scope.subMap,
      words: own,
      shell: words.shell,
      names,
      required: required(),
      beside: languages.beside(),
      stale,
      localeTag: tag,
    };
  }

  /** The text an undo or redo changed, in the language it changed in: the map's name or description on
   *  „Mapa”, a record's cell in „Teksty reguł”. */
  function showChanged({ place, language }: TextChange): void {
    if (language !== required() && languages.optional().includes(language)) languages.showBeside(language);
    if (
      place.kind === 'title' ||
      place.kind === 'description' ||
      place.kind === 'modeTitle' ||
      place.kind === 'modeDescription'
    ) {
      tab = 'map';
      render();
      mapTab.focus(place.kind, language);
      return;
    }
    if (place.kind !== 'record') return;
    const key = placeKey(place);
    tab = 'ruleTexts';
    // A text no rule or player shows is listed among „Nieużywane”.
    ruleTexts.list(ruleTexts.ofRules(key) ? 'rules' : 'unused');
    relist();
    ruleTexts.focus({ key, slot: language === languages.beside() ? 1 : 0 });
  }

  // ---------- edits ----------
  function quietly(change: () => void): void {
    committing = true;
    try {
      change();
    } finally {
      committing = false;
    }
  }

  /** Commit `edit` as the stage's own: the table keeps its rows, and only what changed is drawn. */
  function commit(edit: TextEdit, key: string | null): void {
    quietly(() => commitTextEdit(model, history, edit));
    drawCounts();
    if (key !== null) ruleTexts.refresh(key);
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
  function missingCount(language: Language): number {
    return missingIn(language).length;
  }
  /** Open the first paragraph of a converted page `language` misses, beside the required language. */
  function openMissingParagraph(language: Language): void {
    const [first] = missingIn(language);
    if (first === undefined) return;
    languages.showBeside(language);
    tab = 'pages';
    render();
    pages.revealParagraph(first.place, language, first.block);
  }

  // ---------- drawing ----------
  function drawTabs(): void {
    const pages = [model.main, ...model.subMaps.values()].reduce(
      (count, scope) => count + scope.briefing.pages.length,
      0,
    );
    tabs.update(tab, {
      map: null,
      ruleTexts: ruleTexts.count(),
      pages,
      files: model.meta.assets.length,
    });
    for (const id of TEXTS_TABS) setHidden(panels[id], id !== tab);
    if (tab === 'files') languages.openPopover()?.close();
    setHidden(languages.element, tab === 'files');
    files.show();
  }

  function showMap(): void {
    mapTab.show(
      mapTabView(model, rowContext(), files.showSlot(), (subMap, chosen) =>
        files.pages.view(chosen, { kind: 'music', subMap }),
      ),
    );
  }

  /** The count line, the language bar and the tabs: what a commit changes besides its own cells. */
  function drawCounts(): void {
    languages.show();
    drawTabs();
    ruleTexts.showCount();
    if (tab === 'map') showMap();
    if (tab === 'pages') pages.show();
    pages.remember();
  }

  /** List the table's rows anew from the filter and the search. */
  function relist(): void {
    behind = false;
    ruleTexts.relist();
    render();
  }

  function render(): void {
    if (tab !== drawnTab) {
      files.silence();
      deps.sounds.stop();
    }
    drawnTab = tab;
    const others = languages.optional();
    const beside = languages.beside();
    if (beside !== null && !others.includes(beside)) languages.showBeside(null);
    ruleTexts.show(others);
    drawCounts();
  }

  // The stage follows the documents in place, an undo or redo of any stage's step included; the
  // documents one step changes are listed once, after the step.
  let relisting = false;
  const steps = createStepWatch(() => textDocuments(model), history);
  const unlisten = model.listen((change) => {
    if (change.kind !== 'document') return;
    steps.heard();
    if (committing || relisting) return;
    if (!shown) {
      behind = true;
      return;
    }
    relisting = true;
    queueMicrotask(() => {
      relisting = false;
      relist();
    });
  });
  relist();

  return {
    element: root,
    files: files.pages,
    openPopover() {
      return dialog ?? languages.dialog() ?? pages.dialog() ?? files.dialog ?? languages.openPopover();
    },
    returned() {
      if (!ruleTexts.returned()) pages.returned();
    },
    opened() {
      shown = true;
      if (behind) relist();
    },
    left() {
      shown = false;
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
      pages.reveal({ subMap, id: page }, null, required());
    },
    openText(subMap, text) {
      tab = 'ruleTexts';
      ruleTexts.list('rules');
      relist();
      ruleTexts.focus({
        key: placeKey({ kind: 'record', subMap, text }),
        slot: languages.beside() === null ? 0 : 1,
      });
    },
    showMissing(language) {
      ruleTexts.list('missing');
      languages.showBeside(language);
      tab = 'ruleTexts';
      relist();
      ruleTexts.focusFirstMissing();
    },
    openDescription() {
      tab = 'map';
      render();
      mapTab.focus('description', required());
    },
    openMode() {
      tab = 'map';
      render();
      mapTab.focusMode();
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
      languages.dispose();
      ruleTexts.dispose();
      pages.dispose();
      files.dispose();
      mapTab.dispose();
    },
  };
}
