import type { Seat } from '@open-northland/data';
import type { ProblemRow } from '@open-northland/editor/check';
import { createStepWatch, type History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, type StageId, touchesScope } from '@open-northland/editor/model';
import type { HeadquartersTest } from '@open-northland/editor/players';
import {
  commitEndingEdit,
  commitScriptAndPageEdit,
  commitScriptAndTextsEdit,
  commitScriptEdits,
  declaresVerdict,
  GAP,
  labelTaken,
  namingRules,
  outOfPlay,
  type PlanUse,
  planFlow,
  readEnding,
  ruleFlow,
  type ScriptEdit,
  type ScriptEdits,
  scriptIndex,
  type TextScriptEdit,
  type ThingLine,
} from '@open-northland/editor/rules';
import { bcp47Tag, formatMessage } from '@open-northland/i18n';
import {
  type GroundTable,
  idNumber,
  type PageId,
  type Rule,
  RuleId,
  type ScriptDocument,
  type TextId,
} from '@open-northland/map-format';
import { element, setHidden, setStyleVar, write } from '@open-northland/ui/parts/dom';
import { nodeBounds } from '@open-northland/world-view/picking';
import type { FilmPreview } from '../../controls/film-preview.js';
import { createTabRow } from '../../controls/tab-row.js';
import type { ToastActions } from '../../controls/toast.js';
import type { EditorMessages } from '../../i18n/index.js';
import { createRuleMarks, guardPicks, type RulesMap, type TabMarks } from '../../marks/rule-marks.js';
import type { ScriptMoves } from '../../marks/script-moves.js';
import type { ContentChoices } from '../../reading/choices.js';
import type { ContentNames } from '../../reading/content-names.js';
import { shownLabel } from '../../reading/names.js';
import { keptPlanReaders, type PlanReader } from '../../reading/plan-names.js';
import { ruleReading } from '../../reading/reading.js';
import { placeWhere } from '../../rule-lines/entries.js';
import type { LineList } from '../../rule-lines/lines.js';
import { RULES_LIST_MIN_PX, RULES_OPENED_MIN_PX } from '../../shell/frame/layout.js';
import { noteCard } from '../../shell/frame/panels.js';
import type { GameSoundPlayer } from '../../shell/game-sound.js';
import { shownMapText } from '../../shell/map-text.js';
import type { Clothing } from '../../units/clothing.js';
import type { EquipmentContent } from '../objects/owned/equipment.js';
import { createEndingLine } from './ending/line.js';
import type { PlanGuest } from './flow/editing/form-pane.js';
import { createRuleFlowView } from './flow/view.js';
import { createFlowWindow, type FlowPresence } from './flow/window.js';
import { createListPanel } from './list/panel.js';
import type { RuleFilter } from './list/query.js';
import { createRuleSelection } from './list/selection.js';
import type { UseCandidate } from './list/use-candidates.js';
import { GOAL_KEY } from './opened/about.js';
import { createRuleColumn } from './opened/column.js';
import { changedByStep, changedFolder } from './opened/travel.js';
import { createRecipePanel, madeText } from './recipes/panel.js';
import type { RecipeId } from './recipes/view.js';
import { ruleRefusalText } from './refusal.js';
import type { QuestionFiles } from './signals/question-form.js';
import { createThingTabs, RULES_TABS, type RulesTab } from './thing-tabs.js';
import './rules.css';
import type { HousePicture } from '../objects/picker/kind-picker.js';

export interface RulesStageDeps {
  readonly words: EditorMessages;
  /** The open map. */
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly content: ContentNames;
  /** What the rule forms offer from the content. */
  readonly choices: ContentChoices;
  /** Which building is a headquarters, the main building „Jak kończy się gra” starts from. */
  readonly isHeadquarters: HeadquartersTest;
  /** What the equipment of a line that gives people offers, as the Obiekty stage offers it. */
  readonly equipment: EquipmentContent;
  /** The ground of the content's patterns, which tells a recipe's place on water from one on land. */
  readonly grounds: GroundTable;
  /** The looks a people group may wear. */
  readonly clothing: Clothing;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** The part of the frame where the map shows. */
  readonly mapView: () => HTMLElement;
  /** A passing note at the bottom of the window, with the actions it carries. */
  readonly toast: (text: string, actions?: ToastActions) => void;
  /** Undo the last step of the history, as a toast's „Cofnij” does. */
  readonly undo: () => void;
  /** Open another stage of the editor. */
  readonly openStage: (stage: StageId) => void;
  /** Open briefing page `page` in Teksty i pliki, leaving the trail `trail` back here, where `back`
   *  gives the keyboard back. */
  readonly openPage: (page: PageId, trail: string, back: () => void) => void;
  /** Open the computer plan of `use.seat` in Gracze, the keyboard on the field `use.path`, with the
   *  trail back here, where `back` gives the keyboard back. */
  readonly openPlan: (use: PlanUse, back: () => void) => void;
  /** Open text `text`'s row in Teksty i pliki, leaving the trail `trail` back here, where `back` gives
   *  the keyboard back. */
  readonly openText: (text: TextId, trail: string, back: () => void) => void;
  /** Show the map of scope `subMap` with rule `rule` open here. */
  readonly openRuleIn: (subMap: MapScopeModel['subMap'], rule: RuleId) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The map the stage draws its marks on and picks places from. */
  readonly map: RulesMap;
  /** The movements the script orders on the map: the open rule's are lit, and a click on one finds it. */
  readonly moves: Pick<ScriptMoves, 'light' | 'at'>;
  /** The player of the game's sounds, which a sound slot's list plays through. */
  readonly sounds: GameSoundPlayer;
  /** Plays a film of the map in a window, which a film slot's list offers. */
  readonly filmPreview: FilmPreview;
  /** The map's files, which a question's picture is one of; read once a question's form shows. */
  readonly files: () => QuestionFiles;
  /** Paints the picture of a building's look, which a building slot's list shows. */
  readonly housePicture: HousePicture;
  /** The Gracze stage's plan editor, which „Przebieg” holds in its pane to edit a plan there. */
  readonly plan: () => PlanGuest;
  /** What „Przebieg” shows now, which the map's layers follow. */
  readonly flowPresence: (shown: FlowPresence) => void;
  /** Hand the keyboard to the open stage's panel. */
  readonly keyboardBack: () => void;
  /** Leave the trail `label` in the status bar, whose way back `back` runs inside this stage; what it
   *  gives takes the trail away. */
  readonly trail: (
    label: string,
    back: { readonly label: string; readonly run: () => void },
  ) => { leave(): void };
}

/** The Reguły stage. */
export interface RulesStage {
  /** The stage's panel content. */
  readonly element: HTMLElement;
  /** Read the map's problems: a rule's warnings. */
  showProblems(rows: readonly ProblemRow[]): void;
  /** Open rule `id` of the main map, shown in the list, the keyboard on `line` of it when given, else
   *  on its name; any other id is left alone. */
  select(id: string, line?: { readonly list: LineList; readonly index: number }): void;
  /** Show how the match ends: the rule list, filtered to the rules that give a win or a defeat while
   *  the map's own rules decide it, the keyboard in it. */
  showEnding(): void;
  /** Show the rule list filtered to the rules with a field left empty, „Do uzupełnienia”, the keyboard
   *  in it. */
  showUnfilled(): void;
  /** Show „Gotowe reguły” in the right column: recipe `recipe`'s form, or the list for null, the
   *  keyboard on it. */
  openRecipe(recipe: RecipeId | null): void;
  /** After an undo or redo of a Reguły step: open the rule it changed and put the keyboard on the
   *  first line that changed, or on the rule's name. */
  travelled(): void;
  /** Whether the „Przebieg” window is open maximised, over the whole map. */
  flowCoversMap(): boolean;
  /** Open group `id` of the main map in „Grupy”, the keyboard in its form; any other id is left alone. */
  openGroup(id: string): void;
  /** Open place, group, button or question `id` of the map shown in its tab, a button or a question in
   *  its part of „Akcje”, the keyboard in its form; any other id is left alone. */
  openThing(id: string): void;
  /** The rule open on the Reguły tab; null while another tab shows or no rule is open. */
  openedRule(): RuleId | null;
  /** A click on the map at node `(hx, hy)`: while „Przebieg” is open, a place's mark there narrows it to
   *  the rules that name the place; otherwise a drawn movement there opens its rule on the line that
   *  orders it. Whether the click landed on either. */
  placeClicked(hx: number, hy: number): boolean;
  /** The stage's popover or dialog that is open, which takes the keys. */
  openPopover(): { close(): void } | undefined;
  /** Open „Przebieg” on `seat`'s plan card, its plan in the pane; its closing gives the keyboard to
   *  `opener`. */
  openFlowPlan(seat: Seat, opener: HTMLElement): void;
  /** The author opened Reguły: a match ending that waited for players is written now. */
  opened(): void;
  /** Another stage opened: no sound plays on out of view. */
  left(): void;
  dispose(): void;
}

/**
 * The Reguły stage: on the left the tabs and the rule list of the main map's script,
 * with search, filters, folders and a bulk selection; on the right what is opened. Every edit is one
 * undo step through `commitScriptEdit`, and the list follows the script the model holds, undo
 * included.
 */
export function createRulesStage(deps: RulesStageDeps): RulesStage {
  const { words, history, model } = deps;
  const list = words.rules.list;
  const { scope } = deps;
  const index = scriptIndex(scope);
  const reading = ruleReading(model, scope, index, deps.content, words);

  let tab: RulesTab = 'rules';
  const selection = createRuleSelection(index);
  /** The rule the right column last scrolled to the top for. */
  let scrolledFor: RuleId | null = null;
  /** The rule last open, which closing „Gotowe reguły” opens again. */
  let lastOpened: RuleId | null = null;
  /** Whether the stage or „Przebieg” shows, and whether the terrain or the problems changed since the
   *  last render while neither did: a closed stage draws them when it opens, not on every stamp of a
   *  stroke or every check. */
  let shown = false;
  let flowShown = false;
  let behind = false;
  const seen = (): boolean => shown || flowShown;
  /** „Gotowe reguły” closed with no rule to go back to: the right column says nothing is open. */
  let recipesClosed = false;
  let dialog: { close(): void } | null = null;
  const setDialog = (open: { close(): void } | null): void => {
    dialog = open;
  };
  /** A passing note of a step, with „Cofnij”, which takes the step back. */
  const toastUndo = (text: string): void =>
    deps.toast(text, { label: words.shell.undo, run: deps.undo, undoesStep: true });

  const script = (): ScriptDocument => scope.script;
  const rules = (): Rule[] => script().folders.flatMap((folder) => folder.rules);
  // A shared counter changes in the main script from a sub-map too; the step stays the shown map's.
  const commitScripts = (edits: ScriptEdits): void => commitScriptEdits(model, history, scope.subMap, edits);
  const commit = (edit: ScriptEdit): void => commitScripts({ step: edit.step, edits: [edit] });
  /** The rule each text was last written from in the opened rule. */
  const writtenFrom = new Map<string, RuleId>();
  const commitText = (edit: TextScriptEdit): void => commitScriptAndTextsEdit(model, history, edit);

  // ---------- the columns: the tabs and their lists on the left, what is opened on the right ----------
  const root = element('div', 'editor-rules');
  // The columns' least widths, which the panel's least width on this stage holds side by side.
  setStyleVar(root, '--editor-rules-list-min', `${RULES_LIST_MIN_PX}px`);
  setStyleVar(root, '--editor-rules-opened-min', `${RULES_OPENED_MIN_PX}px`);
  const left = element('div', 'editor-rules__left');
  // A pick ends as soon as the open rule, the tab, the place or group chosen or the script it was armed
  // for changes.
  const map = guardPicks(deps.map, script, () => [
    selection.open(),
    tab,
    things.places.chosen(),
    things.groups.chosen(),
    recipes.current(),
  ]);
  const marks = createRuleMarks({
    map,
    index,
    names: reading.names,
    script,
    words: words.rules,
    where: (place) => placeWhere(place, { reading, words: words.rules }),
    nodes: nodeBounds(scope.terrain),
  });
  const recipes = createRecipePanel({
    context: {
      words,
      model,
      scope,
      reading,
      choices: deps.choices,
      picks: {
        words: words.rules.slots,
        map,
        marks,
        nodes: nodeBounds(scope.terrain),
        scale: deps.scale,
        taken: (kind, name) =>
          labelTaken(
            script().places.filter((place) => place.kind === kind),
            name,
          ),
        dialog: setDialog,
        toast: (text) => deps.toast(text),
      },
      map,
      grounds: deps.grounds,
      frame: deps.frame,
      openRule(id) {
        listPanel.clear();
        tab = 'rules';
        listPanel.select(id);
        opened.focusName();
      },
      languageTag: bcp47Tag(model.meta.language).toUpperCase(),
      toast: deps.toast,
    },
    history,
    content: deps.content,
    made(made, folder) {
      const [first] = made;
      listPanel.unfold(folder);
      if (first !== undefined) {
        listPanel.clear();
        tab = 'rules';
        listPanel.select(first);
        opened.focusName();
      }
      const at = script().folders.findIndex((each) => each.id === folder);
      const name = listPanel.folderName(script().folders[at]?.label, at);
      toastUndo(
        madeText(words, made.length, formatMessage(words.rules.vocabulary.values.quoted, { text: name })),
      );
    },
    openPlayers: () => deps.openStage('players'),
    marked: () => {
      if (tab === 'rules') marks.showTab(tabMarks());
    },
  });
  // While no rule is open the right column shows „Gotowe reguły”, or once they are closed a note.
  const nothingOpen = element('div', 'editor-rules__nothing');
  const closedNote = noteCard(
    list.nothingOpen.title,
    formatMessage(list.nothingOpen.text, { recipes: list.recipes }),
  );
  nothingOpen.append(recipes.element, closedNote);
  const opened = createRuleColumn({
    words,
    model,
    scope,
    reading,
    index,
    map,
    marks: {
      ...marks,
      showRule(id) {
        marks.showRule(id);
        deps.moves.light(id);
      },
    },
    area: () => flowWindow.formArea() ?? right,
    sounds: deps.sounds,
    filmPreview: deps.filmPreview,
    housePicture: deps.housePicture,
    nothingOpen,
    equipment: deps.equipment,
    clothing: deps.clothing,
    commit,
    commitText(edit) {
      // An undo or redo of a text the opened rule writes opens that rule while it still names the text.
      const selected = selection.open();
      if (selected !== null) for (const text of edit.records.keys()) writtenFrom.set(text, selected);
      commitText(edit);
    },
    commitPage: (edit, made) => commitScriptAndPageEdit(model, history, edit, made),
    choices: deps.choices,
    frame: deps.frame,
    toast: deps.toast,
    scale: deps.scale,
    select: (id) => listPanel.select(id),
    duplicate: (id) => listPanel.duplicate([id]),
    delete: (id) => listPanel.delete([id]),
    carry(line) {
      listPanel.carry(line);
    },
    outOfPlay: (rule) => outOfPlay(index, rule),
    openStage: deps.openStage,
    openPage: deps.openPage,
    openText: deps.openText,
    openTribute: (id) => leaveRule(() => things.tributes.open(id)),
    openThing: (id) => leaveRule(() => things.openThing(id)),
  });
  // The right column shows the opened rule, or what a tab of things has chosen.
  const right = element('div', 'editor-rules__right');
  right.append(opened.element);
  root.append(left, right);

  const { signals } = words.rules;
  const tabNames = {
    ...list.tabs,
    tributes: signals.tributes,
    signals: signals.signals,
    counters: signals.counters,
    actions: words.rules.buttons.tab,
  };
  const tabs = createTabRow(RULES_TABS, tabNames, list.tabsLabel, (next) => {
    tab = next;
    drawTabs();
  });
  /** The control of the stage the keyboard was last on, which a pick's end may have hidden. */
  let lastFocus: HTMLElement | null = null;
  root.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLElement) lastFocus = event.target;
  });
  /** Where the keyboard was on a control of the stage that a tab, a rule or an ended pick just hid, it
   *  goes to `fallback`, never to the page body. */
  function keepFocus(fallback: () => void): void {
    if (!root.isConnected || root.closest('[hidden]') !== null) return;
    const active = document.activeElement;
    const held = active instanceof HTMLElement && active !== document.body ? active : lastFocus;
    if (held === null || (held.isConnected && !root.contains(held))) return;
    if (held.isConnected && held.closest('[hidden]') === null) return;
    fallback();
  }
  const things = createThingTabs({
    words,
    model,
    scope,
    reading,
    index,
    goods: deps.choices.tributeGoods,
    clothing: deps.clothing,
    frame: deps.frame,
    commit,
    commitScripts,
    commitText,
    openRuleIn: deps.openRuleIn,
    commitPage: (edit, made) => commitScriptAndPageEdit(model, history, edit, made),
    toast: deps.toast,
    toastUndo,
    scale: deps.scale,
    map,
    marks,
    tab: () => tab,
    reveal(next) {
      tab = next;
      drawTabs();
    },
    openLine,
    openGoal,
    openPlan: deps.openPlan,
    showUsers,
    folder: () => listPanel.openFolder()?.id,
    folderName: (folder, at) => listPanel.folderName(folder.label, at),
    files: deps.files,
  });
  // How the match ends belongs to the main map; a sub-map's stage says so in its place.
  const ending =
    scope.subMap !== null
      ? null
      : createEndingLine({
          words,
          model,
          history,
          names: reading.names,
          context: reading.context,
          goods: deps.choices.goods,
          isHeadquarters: deps.isHeadquarters,
          map,
          showRules: () => showFiltered('ending'),
          openPlayers: () => deps.openStage('players'),
          toast: deps.toast,
          toastUndo,
          scale: deps.scale,
          dialog: setDialog,
        });
  const endingNote = element('p', 'editor-rules__ending editor-submaps__note');
  write(endingNote, words.subMaps.ending);
  const listPanel = createListPanel({
    words,
    model,
    scope,
    index,
    reading,
    selection,
    commit,
    commitEditor: (edit) => commitEndingEdit(model, history, edit),
    frame: deps.frame,
    toast: deps.toast,
    toastUndo,
    scale: deps.scale,
    dialog: setDialog,
    focusName: () => opened.focusName(),
    recipes() {
      if (selection.open() === null && !recipesClosed) closeRecipes();
      else showRecipes(null);
    },
    changed: render,
  });
  const stageKey = (event: KeyboardEvent): void => {
    if (tab === 'rules') listPanel.stageKey(event);
  };
  /** The problem rows last read, which the flow's cards count as the list does. */
  let problemRows: readonly ProblemRow[] = [];
  const planOf = (seat: Seat) => script().computer.find((each) => each.seat === seat);
  const planReaders = keptPlanReaders(reading.context);
  const planReaderOf = (seat: Seat): PlanReader | undefined => {
    const plan = planOf(seat);
    return plan === undefined ? undefined : planReaders(script(), plan);
  };
  const flowWindow = createFlowWindow({
    words: words.rules.flow,
    listWords: words.rules.list,
    tag: bcp47Tag(),
    frame: deps.frame,
    mapView: deps.mapView,
    button: listPanel.flowButton,
    matches: (search) => listPanel.matches(search),
    named: (search) => listPanel.named(search),
    listShown: () => listPanel.listShown(),
    title: (id) => reading.title(id),
    place(id) {
      const place = reading.names.place(id);
      if (place === undefined) return null;
      const name = shownLabel(place.label) ?? placeWhere(place, { reading, words: words.rules });
      return { rules: namingRules(index, id), name };
    },
    view: createRuleFlowView({
      words: words.rules,
      tag: bcp47Tag(),
      seatChip: (seat) => reading.names.seatChip(seat),
      seatText: (seat) => reading.names.seatText(seat),
      condition: (seat, row) => planReaderOf(seat)?.condition(row.ref) ?? GAP,
      task: (seat, at) => planReaderOf(seat)?.task(at) ?? { line: GAP, sentence: GAP },
      tasks: (seat) => planOf(seat)?.tasks,
      title: (id) => reading.title(id),
      tribute(id) {
        const tribute = script().tributes.find((each) => each.id === id);
        const slot = String(idNumber(id));
        const name =
          tribute?.label === undefined
            ? formatMessage(words.rules.slots.slot, { slot })
            : formatMessage(words.rules.vocabulary.values.quoted, { text: shownMapText(tribute.label) });
        return { slot, name };
      },
      row: (id) => listPanel.facts(id),
      short(id) {
        const found = index.rule(id);
        if (found === undefined) throw new Error(`rules: the flow shows a rule ${id} the script lacks`);
        return reading.short(found.rule);
      },
      open(id) {
        tab = 'rules';
        listPanel.select(id);
        // A rule chosen again brings its places back into view too.
        marks.frameRule(id);
      },
      focusName: () => opened.focusName(),
      hovered(target) {
        marks.hoverRule(target?.kind === 'rule' ? target.rule : null);
        map.previewPlan(target?.kind === 'plan' ? { seat: target.seat, only: target.ref } : null);
      },
      edits: { index, script, commit, refused: (why) => deps.toast(ruleRefusalText(words, why)) },
    }),
    read: () => ({
      flow: ruleFlow(index),
      plans: planFlow(index),
      // A card's short form names texts, briefing pages and sub-maps too.
      reads: [script(), scope.texts, scope.briefing, model.meta, problemRows],
    }),
    open: () => selection.open(),
    form: {
      guest: {
        element: opened.element,
        home() {
          right.prepend(opened.element);
          // At home the form shows on the Reguły tab alone.
          setHidden(opened.element, tab !== 'rules');
        },
      },
      popover: () => openPopover() !== undefined,
    },
    plan: deps.plan,
    presence(presence) {
      // The window covers the form or moves it, and a menu left open under it would take the first Esc.
      opened.closeMenu();
      flowShown = presence.kind !== 'closed';
      deps.flowPresence(presence);
      if (flowShown && behind) queueMicrotask(render);
    },
    keyboardBack: deps.keyboardBack,
    stageKey,
  });
  left.append(
    ending?.element ?? endingNote,
    tabs.element,
    listPanel.element,
    ...things.all.map(([, thingTab]) => thingTab.list),
  );
  right.append(...things.all.map(([, thingTab]) => thingTab.detail));
  /** What the map shows while the tab open is not Reguły. */
  function tabMarks(): TabMarks | null {
    if (tab === 'rules')
      return selection.open() === null && recipes.current() !== null
        ? { kind: 'places', places: recipes.places() }
        : null;
    return things.marks(tab);
  }
  /** The rule of `line` open on the Reguły tab, the keyboard on that line. */
  function openLine(line: ThingLine): void {
    tab = 'rules';
    listPanel.select(line.rule);
    opened.focusLine(line.list, line.index);
  }
  /** Rule `rule` open on the Reguły tab, the keyboard on its goal text. */
  function openGoal(rule: RuleId): void {
    tab = 'rules';
    listPanel.select(rule);
    opened.focusControl(GOAL_KEY);
  }
  /** The rule a trail of this stage leads back to, while the author is on another tab. */
  let trailedFrom: { readonly rule: RuleId; readonly entry: { leave(): void } } | null = null;
  /** Open what `go` opens from the open rule, a thing on another tab, leaving the trail back to the rule
   *  with the keyboard where the author left it. */
  function leaveRule(go: () => boolean): void {
    const rule = selection.open();
    const focused = document.activeElement;
    const left = focused instanceof HTMLElement && opened.element.contains(focused) ? focused : null;
    // The way back brings back the map's view too, which the thing shown there may have moved.
    const viewBack = map.keepView();
    if (!go() || rule === null) return;
    const entry = deps.trail(tabNames[tab], {
      label: formatMessage(words.shell.trailBack, { stage: reading.title(rule) }),
      run() {
        tab = 'rules';
        listPanel.select(rule);
        viewBack();
        if (left?.isConnected === true) left.focus();
        else opened.focusName();
      },
    });
    trailedFrom = { rule, entry };
  }
  /** The Reguły tab showing only the rules `filter` keeps, the keyboard in the list. */
  function showFiltered(filter: RuleFilter): void {
    listPanel.only(filter);
    tab = 'rules';
    render();
    listPanel.focus();
  }
  /** The Reguły tab showing only the rules that name `candidate`. */
  function showUsers(candidate: UseCandidate): void {
    listPanel.usersOf(candidate);
    tab = 'rules';
    render();
    listPanel.focus();
  }

  // ---------- drawing ----------
  function render(): void {
    behind = false;
    // The open rule went, deleted or undone: the rule it was copied from opens, else one beside it, and
    // the keyboard it had goes to the list.
    const lost = selection.settle() && opened.element.contains(document.activeElement);
    listPanel.draw();
    drawTabs();
    ending?.update();
    const selected = selection.open();
    if (selected !== null) {
      lastOpened = selected;
      recipesClosed = false;
    }
    opened.show(selected);
    const showsRecipes = selected === null && !recipesClosed;
    setHidden(recipes.element, !showsRecipes);
    setHidden(closedNote, !recipesClosed);
    listPanel.showRecipes(showsRecipes);
    if (showsRecipes) recipes.show();
    selection.follow(rules().map((rule) => rule.id));
    // A rule opened anew opens at its top, its places and members in view.
    if (selected !== scrolledFor) {
      right.scrollTop = 0;
      if (selected !== null && tab === 'rules') marks.frameRule(selected);
    }
    scrolledFor = selected;
    if (lost) listPanel.focus();
    keepFocus(() => (selected !== null && tab === 'rules' ? opened.focusName() : listPanel.focus()));
    flowWindow.update();
  }
  function drawTabs(): void {
    // Back on the rule the trail leads to, however the author came, the trail has said its part.
    if (trailedFrom !== null && tab === 'rules') {
      if (selection.open() === trailedFrom.rule) trailedFrom.entry.leave();
      trailedFrom = null;
    }
    map.check();
    marks.showTab(tabMarks());
    const current = script();
    tabs.update(tab, {
      rules: rules().length,
      places: current.places.length,
      groups: current.groups.length,
      tributes: current.tributes.length,
      signals: current.signals.length,
      counters: reading.counters().length,
      actions: (current.buttons?.length ?? 0) + (current.questions?.length ?? 0),
    });
    setHidden(listPanel.element, tab !== 'rules');
    // In „Przebieg”'s pane the open rule's form shows whatever tab the panel shows.
    const formHidden = tab !== 'rules' && flowWindow.formArea() === null;
    if (formHidden) opened.closeMenu();
    setHidden(opened.element, formHidden);
    for (const [own, thingTab] of things.all) {
      setHidden(thingTab.list, tab !== own);
      setHidden(thingTab.detail, tab !== own);
      thingTab.show(tab === own);
    }
    keepFocus(() => tabs.element.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  }

  /** „Gotowe reguły” in the right column, recipe `recipe`'s form or the list, the keyboard on it: no rule
   *  stays open and the Reguły tab shows. */
  function showRecipes(recipe: RecipeId | null): void {
    selection.only(null);
    recipesClosed = false;
    tab = 'rules';
    render();
    recipes.open(recipe);
  }
  /** „Gotowe reguły” pressed while they show: the rule open before them opens again, or with none the
   *  right column says nothing is open. */
  function closeRecipes(): void {
    const back = lastOpened !== null && index.rule(lastOpened) !== undefined ? lastOpened : null;
    if (back !== null) {
      listPanel.select(back);
      return;
    }
    recipesClosed = true;
    render();
  }
  root.addEventListener('keydown', stageKey);
  function travelled(): void {
    const before = steps.before();
    const picks = listPanel.picksOf(before.script, script());
    if (picks !== null && tab === 'rules') {
      listPanel.pickAgain(picks);
      return;
    }
    const changed = changedByStep(before, scope, index, (text) => writtenFrom.get(text), selection.open());
    const mains = { before: before.main, now: model.main.script };
    // The tab open answers first, so a step it changed lands where the author is.
    const order = [...things.all].sort(([a], [b]) => Number(b === tab) - Number(a === tab));
    for (const [own, thingTab] of order)
      if (thingTab.travelled(before.script, script(), mains, tab === own, changed?.id ?? null)) return;
    if (tab !== 'rules') return;
    const folder = changed === null ? changedFolder(before.script, script()) : null;
    if (folder !== null) {
      listPanel.focusFolder(folder);
      return;
    }
    if (changed === null || index.rule(changed.id) === undefined) return;
    if (selection.open() !== changed.id) listPanel.select(changed.id);
    const { focus } = changed;
    if (focus === null) opened.focusName();
    else if (typeof focus === 'string') opened.focusControl(focus);
    else opened.focusLine(focus.list, focus.at, focus.field);
  }
  function openPopover(): { close(): void } | undefined {
    if (dialog !== null) return dialog;
    for (const [, thingTab] of things.all) {
      const open = thingTab.dialog();
      if (open !== null) return open;
    }
    const picker = opened.picker();
    if (picker !== null) return picker;
    return listPanel.popover();
  }

  // The list follows the main map's documents in place, an undo or redo of another stage's step
  // included: the script, and the texts, briefing and meta document its sentences read.
  const steps = createStepWatch(
    () => ({ script: scope.script, texts: scope.texts, main: model.main.script }),
    history,
  );
  const unlisten = model.listen((change) => {
    if (!touchesScope(change, scope.subMap)) return;
    steps.heard();
    if (!seen() && change.kind !== 'document' && change.kind !== 'subMap') {
      behind = true;
      return;
    }
    render();
  });
  render();

  return {
    element: root,
    openedRule: () => (tab === 'rules' ? selection.open() : null),
    showProblems(rows) {
      // The check hands back the rows it read before while the map stands as it did.
      const changed = rows !== problemRows;
      problemRows = rows;
      const warned = listPanel.warn(rows);
      opened.showProblems(rows);
      if (!seen()) {
        if (changed) behind = true;
        return;
      }
      // The list shows the rows only as each rule's warnings; „Przebieg” reads them whole.
      if (warned || behind) render();
      else flowWindow.update();
    },
    select(id, line) {
      const rule = RuleId.safeParse(id);
      if (!rule.success || index.rule(rule.data) === undefined) return;
      // A link from another stage lands on the rule, whichever tab the stage was left on.
      tab = 'rules';
      listPanel.select(rule.data);
      if (line !== undefined) opened.focusLine(line.list, line.index);
      else opened.focusName();
    },
    showEnding() {
      if (
        readEnding(model.editor, script()).choice === 'ownRules' &&
        rules().some((rule) => declaresVerdict(rule))
      ) {
        showFiltered('ending');
        return;
      }
      if (tab !== 'rules') {
        tab = 'rules';
        drawTabs();
      }
      listPanel.focus();
    },
    showUnfilled: () => showFiltered('unfilled'),
    openRecipe: (recipe) => showRecipes(recipe),
    travelled: () => flowWindow.keepKeyboard(travelled),
    openGroup: (id) => things.groups.open(id),
    openThing(id) {
      things.openThing(id);
    },
    placeClicked(hx, hy) {
      const place = marks.placeAt(hx, hy);
      if (place !== null && flowWindow.filterPlace(place.id)) return true;
      const move = deps.moves.at(hx, hy);
      if (move === null) return false;
      openLine({ rule: move.rule, list: 'actions', index: move.line, skipped: false });
      drawTabs();
      return true;
    },
    openPopover,
    openFlowPlan: (seat, opener) => flowWindow.openPlan(seat, opener),
    flowCoversMap: () => flowWindow.coversMap(),
    opened() {
      shown = true;
      if (behind) render();
      ending?.opened();
    },
    left() {
      shown = false;
      opened.closeMenu();
      deps.sounds.stop();
      flowWindow.left();
    },
    dispose() {
      flowWindow.dispose();
      opened.dispose();
      unlisten();
      for (const [, thingTab] of things.all) thingTab.dispose();
      dialog?.close();
      listPanel.dispose();
    },
  };
}
