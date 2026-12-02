import {
  type Folder,
  type FolderId,
  type GroundTable,
  type PageId,
  type Rule,
  RuleId,
  type ScriptDocument,
  type SubMapId,
  type TextId,
} from '@open-northland/data/map-format';
import type { ProblemRow } from '@open-northland/editor/check';
import type { History } from '@open-northland/editor/history';
import { type MapModel, type MapScopeModel, type StageId, touchesScope } from '@open-northland/editor/model';
import {
  addFolder,
  addRule,
  commitEndingEdit,
  commitScriptAndPageEdit,
  commitScriptAndTextsEdit,
  commitScriptEdit,
  type DeletedLines,
  deleteRules,
  duplicateRules,
  hasEmptyField,
  labelTaken,
  lineTransferRefused,
  moveLineToRule,
  moveRules,
  outOfPlay as outOfPlayIn,
  pausedLast,
  type Referent,
  readEnding,
  replaceInRules,
  type ScriptEdit,
  scriptIndex,
  setFolderLabel,
  setRules,
  shiftPlan,
  type TextScriptEdit,
} from '@open-northland/editor/rules';
import {
  element,
  setAttribute,
  setHidden,
  setStyleVar,
  setTip,
  write,
} from '../../../../hud/dom/parts/dom.js';
import { foldPhrase } from '../../../../hud/dom/parts/name-search.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { nodeBounds } from '../../../../view/picking.js';
import type { GameSoundPlayer } from '../../shell/game-sound.js';
import { letterOf } from '../../shell/keys.js';
import { RULES_LIST_MIN_PX, RULES_OPENED_MIN_PX } from '../../shell/layout.js';
import { noteCard } from '../../shell/panels.js';
import { nodePlace } from '../../shell/show-on-map.js';
import { createStepWatch } from '../../shell/step-watch.js';
import { createTabRow } from '../../shell/tab-row.js';
import type { ToastActions } from '../../shell/toast.js';
import type { Clothing } from '../../units/clothing.js';
import type { EquipmentContent } from '../objects/owned/equipment.js';
import type { ContentChoices, MapChoice } from './addons/choices.js';
import type { FormPoint } from './addons/form.js';
import { type Addon, createAddonsTab } from './addons/tab.js';
import { createBulkBar } from './bulk.js';
import type { ContentNames } from './content-names.js';
import { copyName } from './copy-name.js';
import { openDeleteDialog } from './delete-dialog.js';
import { deletionOf } from './deletion.js';
import { createEndingLine } from './ending/line.js';
import { createFilterPopover } from './filters.js';
import { createFolderActions } from './folders.js';
import { type ListItem, listItems } from './layout.js';
import { DUPLICATE_LETTER } from './list/keys.js';
import { createRuleList, type RowPick } from './list/list.js';
import { createRuleMarks, guardPicks, type RulesMap, type TabMarks } from './map-marks.js';
import type { LineDropView } from './moving/line-drops.js';
import { type DropPlace, moveEdit, stepPlace } from './moving/place.js';
import { createRuleColumn } from './opened/column.js';
import type { CarriedLine } from './opened/editor.js';
import type { LineList } from './opened/lines.js';
import {
  declaresVerdict,
  isFiltering,
  type ListQuery,
  matchesQuery,
  parseSearch,
  type RuleFacts,
  type RuleFilter,
  type SearchQuery,
  searchedSeat,
} from './query.js';
import { ruleReading } from './reading.js';
import { createRecipePanel, madeText } from './recipes/panel.js';
import type { RecipeId } from './recipes/view.js';
import { openReplaceDialog, type ReplaceKind } from './replace-dialog.js';
import { openShiftDialog } from './shift-dialog.js';
import { placeWhere } from './slots/entries.js';
import { pickFormPoint } from './slots/map-picks.js';
import { RULES_TABS, type RulesTab } from './tabs.js';
import { createThingTabs } from './thing-tabs.js';
import type { PlanUse, ThingLine } from './things/lines.js';
import { createCountLine, createRuleToolbar } from './toolbar.js';
import { changedByStep, changedFolder, createBulkSteps } from './travel.js';
import { type UseCandidate, useCandidates } from './uses.js';
import './rules.css';

/** The filters that exclude each other: a rule is on or off at the start. */
const EXCLUSIVE: Readonly<Partial<Record<RuleFilter, RuleFilter>>> = { on: 'off', off: 'on' };

export interface RulesStageDeps {
  readonly words: EditorMessages;
  /** The open map. */
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly history: History;
  readonly content: ContentNames;
  /** What the add-on forms offer from the content. */
  readonly choices: ContentChoices;
  /** What the equipment of a line that gives people offers, as the Obiekty stage offers it. */
  readonly equipment: EquipmentContent;
  /** The ground of the content's patterns, which tells a recipe's place on water from one on land. */
  readonly grounds: GroundTable;
  /** The looks a people group may wear. */
  readonly clothing: Clothing;
  /** The maps the game lists, which the mode form offers. */
  readonly maps: readonly MapChoice[];
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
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
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The map the stage draws its marks on and picks places from. */
  readonly map: RulesMap;
  /** The player of the game's sounds, which a sound slot's list plays through. */
  readonly sounds: GameSoundPlayer;
  /** The „Mapy podrzędne” list, which stands under the add-ons. */
  readonly subMaps: HTMLElement;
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
  /** The stage's controls in its header: „Oryginalne nazwy”. */
  readonly head: HTMLElement;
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
  /** Open group `id` of the main map in „Grupy”, the keyboard in its form; any other id is left alone. */
  openGroup(id: string): void;
  /** Open add-on `addon` in „Mechaniki”, the keyboard in its form. */
  openAddon(addon: Addon): void;
  /** The stage's popover or dialog that is open, which takes the keys. */
  openPopover(): { close(): void } | undefined;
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
  let search = '';
  const filters = new Set<RuleFilter>();
  let uses: UseCandidate | null = null;
  /** Folders the author folded; kept for the session. */
  const folded = new Set<FolderId>();
  let selected: RuleId | null = null;
  /** The rule the right column last scrolled to the top for. */
  let scrolledFor: RuleId | null = null;
  /** The rules beside the open one in run order, which open when it goes. */
  let beside: { readonly before: RuleId | undefined; readonly after: RuleId | undefined } = {
    before: undefined,
    after: undefined,
  };
  /** The rule each copy the author made was copied from, which opens again when the copy goes. */
  const copiedFrom = new Map<RuleId, RuleId>();
  /** The rule last open, which closing „Gotowe reguły” opens again. */
  let lastOpened: RuleId | null = null;
  /** „Gotowe reguły” closed with no rule to go back to: the right column says nothing is open. */
  let recipesClosed = false;
  const picked = new Set<RuleId>();
  let warnings: ReadonlyMap<string, number> = new Map();
  let dialog: { close(): void } | null = null;

  const script = (): ScriptDocument => scope.script;
  const rules = (): Rule[] => script().folders.flatMap((folder) => folder.rules);
  const seats = createSeatSearch();
  const query = (): ListQuery => ({
    search: parseSearch(search, seats.of),
    filters,
    uses: uses?.referent ?? null,
  });
  const commit = (edit: ScriptEdit): void => commitScriptEdit(model, history, edit);
  /** The line of the opened rule a drag carries, which a rule of the list may take. */
  let carried: CarriedLine | null = null;
  const bulkSteps = createBulkSteps();
  /** The rule each text was last written from in the opened rule. */
  const writtenFrom = new Map<string, RuleId>();
  /** Commit an edit of the bulk selection, which an undo or redo of it selects again. */
  const commitBulk = (edit: ScriptEdit): void => {
    bulkSteps.made(edit, [...picked]);
    commit(edit);
  };
  const commitText = (edit: TextScriptEdit): void => commitScriptAndTextsEdit(model, history, edit);

  // ---------- the left column: tabs, tools, count line, list ----------
  const root = element('div', 'editor-rules');
  // The columns' least widths, which the panel's least width on this stage holds side by side.
  setStyleVar(root, '--editor-rules-list-min', `${RULES_LIST_MIN_PX}px`);
  setStyleVar(root, '--editor-rules-opened-min', `${RULES_OPENED_MIN_PX}px`);
  const left = element('div', 'editor-rules__left');
  /** The points of the add-on form that shows, which the map draws while the Mechaniki tab is open. */
  let addonPoints: readonly FormPoint[] = [];
  // A pick ends as soon as the open rule, the tab, the place or group chosen or the script it was armed
  // for changes.
  const map = guardPicks(deps.map, script, () => [
    selected,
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
        closeLabel: messages().hud.shell.close,
        taken: (kind, name) =>
          labelTaken(
            script().places.filter((place) => place.kind === kind),
            name,
          ),
        dialog(open) {
          dialog = open;
        },
      },
      map,
      grounds: deps.grounds,
      frame: deps.frame,
      openRule(id) {
        clearQuery();
        tab = 'rules';
        selectRule(id);
        opened.focusName();
      },
      languageTag: bcp47Tag(model.meta.language).toUpperCase(),
      toast: deps.toast,
    },
    history,
    content: deps.content,
    made(made, folder) {
      const [first] = made;
      folded.delete(folder);
      if (first !== undefined) {
        clearQuery();
        tab = 'rules';
        selectRule(first);
        opened.focusName();
      }
      const name = folderName(script().folders.find((each) => each.id === folder)?.label, 0);
      deps.toast(
        madeText(words, made.length, formatMessage(words.rules.vocabulary.values.quoted, { text: name })),
        {
          label: words.shell.undo,
          run: deps.undo,
        },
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
    marks,
    area: () => right,
    sounds: deps.sounds,
    nothingOpen,
    equipment: deps.equipment,
    commit,
    commitText(edit) {
      // An undo or redo of a text the opened rule writes opens that rule while it still names the text.
      if (selected !== null) for (const text of edit.records.keys()) writtenFrom.set(text, selected);
      commitText(edit);
    },
    commitPage: (edit, made) => commitScriptAndPageEdit(model, history, edit, made),
    choices: deps.choices,
    frame: deps.frame,
    toast: deps.toast,
    scale: deps.scale,
    select: (id) => selectRule(id),
    duplicate: (id) => duplicate([id]),
    delete: (id) => askToDelete([id]),
    carry(line) {
      carried = line;
    },
    outOfPlay,
    openStage: deps.openStage,
    openPage: deps.openPage,
    openText: deps.openText,
    openTribute: (id) => leaveRule(() => things.signals.open(id)),
    openThing: (id) => leaveRule(() => things.openThing(id)),
  });
  // The right column shows the opened rule, or what the Mechaniki or Trybuty i sygnały tab has chosen.
  const right = element('div', 'editor-rules__right');
  right.append(opened.element);
  root.append(left, right);

  const tabs = createTabRow(RULES_TABS, list.tabs, list.tabsLabel, (next) => {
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
  const rulesPanel = element('div', 'editor-rules__panel');
  const addons = createAddonsTab({
    words: words.rules.addons,
    shell: words.shell,
    model,
    scope,
    history,
    choices: deps.choices,
    maps: deps.maps,
    names: reading.names,
    toast: deps.toast,
    openPlayers: () => deps.openStage('players'),
    subMaps: deps.subMaps,
    map: {
      pick: (label, write, back) => pickFormPoint(map, words.rules.slots, label, write, back),
      showPoint: (point) => map.showPlace(nodePlace(point.hx, point.hy)),
      show(points) {
        addonPoints = points;
        if (tab === 'addons') marks.showTab(tabMarks());
      },
    },
  });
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
    commitText,
    commitPage: (edit, made) => commitScriptAndPageEdit(model, history, edit, made),
    toast: deps.toast,
    scale: deps.scale,
    map,
    marks,
    tab: () => tab,
    reveal(next) {
      tab = next;
      drawTabs();
    },
    openLine,
    openPlan: deps.openPlan,
    showUsers,
    folder: () => openFolder()?.id,
    folderName: (folder, at) => folderName(folder.label, at),
  });
  // How the match ends belongs to the main map; a sub-map's stage says so in its place.
  const ending =
    scope.subMap !== null
      ? null
      : createEndingLine({
          words,
          model,
          history,
          index,
          names: reading.names,
          context: reading.context,
          goods: deps.choices.goods,
          showRules: () => showFiltered('ending'),
          openPlayers: () => deps.openStage('players'),
          toast: deps.toast,
          undo: deps.undo,
          scale: deps.scale,
          dialog(open) {
            dialog = open;
          },
        });
  const endingNote = element('p', 'editor-rules__ending editor-submaps__note');
  write(endingNote, words.subMaps.ending);
  left.append(
    ending?.element ?? endingNote,
    tabs.element,
    rulesPanel,
    addons.list,
    ...things.all.map(([, thingTab]) => thingTab.list),
  );
  right.append(addons.detail, ...things.all.map(([, thingTab]) => thingTab.detail));
  /** What the map shows while the tab open is not Reguły. */
  function tabMarks(): TabMarks | null {
    if (tab === 'rules')
      return selected === null && recipes.current() !== null
        ? { kind: 'places', places: recipes.places() }
        : null;
    return tab === 'addons' ? { kind: 'points', points: addonPoints } : things.marks(tab);
  }
  /** The rule of `line` open on the Reguły tab, the keyboard on that line. */
  function openLine(line: ThingLine): void {
    tab = 'rules';
    selectRule(line.rule);
    opened.focusLine(line.list, line.index);
  }
  /** Open what `go` opens from the open rule, a thing on another tab, leaving the trail back to the rule
   *  with the keyboard where the author left it. */
  /** The rule a trail of this stage leads back to, while the author is on another tab. */
  let trailedFrom: { readonly rule: RuleId; readonly entry: { leave(): void } } | null = null;
  function leaveRule(go: () => boolean): void {
    const rule = selected;
    const focused = document.activeElement;
    const left = focused instanceof HTMLElement && opened.element.contains(focused) ? focused : null;
    // The way back brings back the map's view too, which the thing shown there may have moved.
    const viewBack = map.keepView();
    if (!go() || rule === null) return;
    const entry = deps.trail(list.tabs[tab], {
      label: formatMessage(words.shell.trailBack, { stage: reading.title(rule) }),
      run() {
        tab = 'rules';
        selectRule(rule);
        viewBack();
        if (left?.isConnected === true) left.focus();
        else opened.focusName();
      },
    });
    trailedFrom = { rule, entry };
  }
  /** The Reguły tab showing only the rules `filter` keeps, the keyboard in the list. */
  function showFiltered(filter: RuleFilter): void {
    clearQuery();
    filters.add(filter);
    tab = 'rules';
    render();
    ruleList.focus();
  }
  /** The Reguły tab showing only the rules that name `candidate`. */
  function showUsers(candidate: UseCandidate): void {
    clearQuery();
    uses = candidate;
    tab = 'rules';
    render();
    ruleList.focus();
  }

  const tools = createRuleToolbar(
    list,
    () => onSearch(),
    () => ruleList.focus(),
  );
  const bulk = createBulkBar({
    words: list.bulk,
    frame: deps.frame,
    folders: () =>
      script().folders.map((folder, at) => ({ id: folder.id, name: folderName(folder.label, at) })),
    allSkipped: () => [...picked].every((id) => index.rule(id)?.rule.skip === true),
    skip: (skip) => commitBulk(setRules(script(), [...picked], { setting: 'skip', value: skip })),
    move: (folder) => {
      folded.delete(folder);
      const moved = pickedInRunOrder();
      const before = folders.numbers(moved);
      commitBulk(moveRules(script(), moved, folder));
      folders.moved(moved, before);
      const [first] = moved;
      ruleList.reveal((item) => item.kind === 'rule' && item.rule === first);
    },
    duplicate: () => duplicate(pickedInRunOrder()),
    switchAtStart: (active) =>
      commitBulk(setRules(script(), [...picked], { setting: 'active', value: active })),
    replace: (kind) => askToReplace(kind),
    shiftTimes: () => askToShift(),
    shiftRefusal: () => (shiftPlan(script(), [...picked]).reach === null ? list.bulk.noTimes : null),
    delete: () => askToDelete(pickedInRunOrder()),
    clear: () => {
      picked.clear();
      render();
    },
  });
  const countLine = createCountLine(list, bulk.element);

  const emptyNote = element('div', 'editor-rules__empty');
  const ruleList = createRuleList(
    list,
    {
      rule: (id) =>
        reading.row(id, {
          selected: id === selected,
          picked: picked.has(id),
          warnings: warningsOf(id),
          phrase: markedPhrase(query().search),
        }),
      folder: (item) => {
        const folder = script().folders[item.at];
        const warned = folder?.rules.filter((rule) => warningsOf(rule.id) > 0).length ?? 0;
        const count = filtering()
          ? formatMessage(list.folderShown, { shown: item.shown, count: item.total })
          : String(item.total);
        const only = script().folders.length === 1;
        return { name: folderName(folder?.label, item.at), count, warned, only };
      },
      seatChip: (seat) => reading.names.seatChip(seat),
      kindName: (kind) => words.rules.vocabulary.categories[kind],
    },
    {
      rule: pickRow,
      folder: toggleFolder,
      pickAll() {
        for (const item of items) if (item.kind === 'rule') picked.add(item.rule);
        render();
      },
      duplicate: (id) => duplicate(picked.has(id) ? pickedInRunOrder() : [id]),
      // A folder's heading is about its folder alone, whatever rules are selected.
      delete(line) {
        if ('folder' in line) folders.remove(line.folder);
        else askToDelete(picked.size > 0 ? pickedInRunOrder() : [line.rule]);
      },
      renameFolder: (id, typed) => folders.rename(id, typed),
      removeFolder: (id) => folders.remove(id),
      moving: (id) => (picked.has(id) ? pickedInRunOrder() : [id]),
      moves: (ids, place) => moveEdit(script(), ids, place) !== null,
      move: (ids, place) => moveTo(ids, place, ids[0]),
      // As Delete does, the keys move the selection while there is one.
      step(id, by) {
        if (filtering()) return;
        const ids = picked.size > 0 ? pickedInRunOrder() : [id];
        const place = stepPlace(script(), ids, by);
        if (place !== null) moveTo(ids, place, id);
      },
      dropsBetween: () => !filtering(),
      lineDrop: (id) => (carried === null ? null : lineDropOf(carried, id)),
      takeLine(id) {
        const held = carried;
        if (held === null) return;
        const edit = moveLineToRule(script(), held.rule, held.list, held.index, id);
        if (edit.refused !== null) return;
        // The opened rule stays open: the author is sorting its lines out.
        commit(edit);
        deps.toast(formatMessage(list.lineMoved[held.list], { rule: ruleTitle(id) }), {
          label: words.shell.undo,
          run: deps.undo,
        });
      },
    },
  );
  const folders = createFolderActions({
    words,
    script,
    editor: () => model.editor,
    commit,
    commitEditor: (edit) => commitEndingEdit(model, history, edit),
    toast: deps.toast,
    scale: deps.scale,
    folderName,
    dialog(open) {
      dialog = open;
    },
    focusList: () => ruleList.focus(),
  });
  // On a map without rules the card stands under the folders.
  rulesPanel.append(tools.element, countLine.element, ruleList.element, emptyNote);

  const filterPopover = createFilterPopover({
    words: list,
    frame: deps.frame,
    anchor: tools.filters,
    state: () => ({ filters, uses }),
    candidates: () => useCandidates(script(), reading.names, reading.context),
    toggle(filter) {
      if (!filters.delete(filter)) filters.add(filter);
      const other = EXCLUSIVE[filter];
      if (other !== undefined && filters.has(filter)) filters.delete(other);
      render();
    },
    use(candidate) {
      uses = candidate;
      render();
    },
  });

  // ---------- what a row and a folder show ----------
  function folderName(label: string | undefined, at: number): string {
    return label ?? formatMessage(list.folderName, { number: at + 1 });
  }
  function warningsOf(id: RuleId): number {
    return warnings.get(id) ?? 0;
  }
  function filtering(): boolean {
    return isFiltering(query());
  }
  // ---------- drawing ----------
  /** Whether `rule` is off at the start and nothing brings it into play. */
  function outOfPlay(rule: Rule): boolean {
    return outOfPlayIn(index, rule);
  }
  /** The seats as the search knows them: the forms of the seat word, and each seat's running text from
   *  its number on, read again when the seats or their names change. */
  function createSeatSearch() {
    const forms = list.seatWords
      .split(',')
      .map((form) => foldPhrase(form).trim())
      .filter((form) => form !== '');
    let readFrom: readonly unknown[] = [];
    let tails: ReadonlyMap<number, string> = new Map();
    const read = (): ReadonlyMap<number, string> => {
      const { seats: entries } = script();
      if (readFrom[0] === entries && readFrom[1] === scope.texts) return tails;
      readFrom = [entries, scope.texts];
      tails = new Map(
        entries.flatMap(({ seat }): [number, string][] => {
          const text = foldPhrase(reading.names.seatText(seat));
          const at = text.indexOf(String(seat));
          return at < 0 ? [] : [[seat, text.slice(at)]];
        }),
      );
      return tails;
    };
    return {
      of: (phrase: string) => searchedSeat(phrase, forms, read()),
      tail: (seat: number) => read().get(seat) ?? '',
    };
  }
  /** What a row marks of the search: the phrase, or for a seat its running text, as its lines name it. */
  function markedPhrase({ phrase, seat }: SearchQuery): string {
    return seat === null ? phrase : seats.tail(seat);
  }
  function factsOf(
    rule: Rule,
    run: number,
    users: ReadonlySet<RuleId> | null,
    seatUsers: ReadonlySet<RuleId> | null,
  ): RuleFacts {
    return {
      rule,
      number: run + 1,
      namesSeat: () => seatUsers?.has(rule.id) === true,
      warnings: warningsOf(rule.id),
      unfilled: () => hasEmptyField(rule),
      unused: () => outOfPlay(rule),
      uses: users?.has(rule.id) === true,
      text: () => reading.search(rule),
    };
  }
  /** The rules whose lines name `referent`. */
  function lineUsers(referent: Referent): ReadonlySet<RuleId> {
    return new Set(index.usesOf(referent).flatMap((use) => (use.where === 'line' ? [use.rule] : [])));
  }
  function shownRules(current: ListQuery): ReadonlySet<RuleId> {
    const users = current.uses === null ? null : lineUsers(current.uses);
    const { seat } = current.search;
    const seatUsers = seat === null ? null : lineUsers(seat);
    return new Set(
      rules()
        .filter((rule, run) => matchesQuery(current, factsOf(rule, run, users, seatUsers)))
        .map((rule) => rule.id),
    );
  }

  let items: readonly ListItem[] = [];
  function render(): void {
    for (const id of picked) if (index.rule(id) === undefined) picked.delete(id);
    // The open rule went, deleted or undone: the rule it was copied from opens, else one beside it, and
    // the keyboard it had goes to the list.
    let lost = false;
    if (selected !== null && index.rule(selected) === undefined) {
      lost = opened.element.contains(document.activeElement);
      const next = [copiedFrom.get(selected), beside.after, beside.before].find(
        (id) => id !== undefined && index.rule(id) !== undefined,
      );
      selected = next ?? null;
    }
    const current = query();
    const narrowed = isFiltering(current);
    const all = rules();
    const shown = narrowed ? shownRules(current) : null;
    // A rule the search or a filter hides leaves the bulk selection.
    if (shown !== null) for (const id of picked) if (!shown.has(id)) picked.delete(id);
    items = listItems(
      script().folders,
      (rule) => shown?.has(rule) ?? true,
      (folder) => !folded.has(folder),
      narrowed,
    );
    const none = all.length === 0;
    ruleList.show(items, none);
    const missed = !none && narrowed && shown?.size === 0;
    setHidden(emptyNote, !none && !missed);
    setHidden(ruleList.element, missed === true);
    if (none) showEmpty();
    else if (missed) emptyNote.replaceChildren(paragraph(list.noMatch));
    bulk.show(picked.size);
    countLine.show(
      formatMessage(list.matching, { shown: shown?.size ?? 0, count: all.length }),
      none || !narrowed ? null : filters.size === 0 && uses === null ? 'search' : 'filters',
      picked.size > 0,
    );
    tools.showFilters(filters.size + (uses === null ? 0 : 1));
    filterPopover.redraw();
    drawTabs();
    ending?.update();
    if (selected !== null) {
      lastOpened = selected;
      recipesClosed = false;
    }
    opened.show(selected);
    const showsRecipes = selected === null && !recipesClosed;
    setHidden(recipes.element, !showsRecipes);
    setHidden(closedNote, !recipesClosed);
    setAttribute(tools.recipes, 'aria-pressed', String(showsRecipes));
    if (showsRecipes) recipes.show();
    const order = rules().map((rule) => rule.id);
    const at = selected === null ? -1 : order.indexOf(selected);
    beside = { before: order[at - 1], after: at < 0 ? undefined : order[at + 1] };
    // A rule opened anew opens at its top, its places and members in view.
    if (selected !== scrolledFor) {
      right.scrollTop = 0;
      if (selected !== null && tab === 'rules') marks.frameRule(selected);
    }
    scrolledFor = selected;
    if (lost) ruleList.focus();
    keepFocus(() => (selected !== null && tab === 'rules' ? opened.focusName() : ruleList.focus()));
  }
  function paragraph(text: string): HTMLElement {
    const node = element('p', 'editor-note');
    write(node, text);
    return node;
  }
  function showEmpty(): void {
    // A sub-map plays in single-player only, whatever the kind of its map.
    const note =
      scope.subMap !== null
        ? words.subMaps.emptyRules
        : model.editor.kind === 'skirmish'
          ? list.empty.skirmish
          : list.empty.scenario;
    emptyNote.replaceChildren(noteCard(list.empty.title, note), paragraph(list.empty.later));
  }
  function drawTabs(): void {
    // Back on the rule the trail leads to, however the author came, the trail has said its part.
    if (trailedFrom !== null && tab === 'rules') {
      if (selected === trailedFrom.rule) trailedFrom.entry.leave();
      trailedFrom = null;
    }
    map.check();
    marks.showTab(tabMarks());
    const current = script();
    tabs.update(tab, {
      rules: rules().length,
      places: current.places.length,
      groups: current.groups.length,
      signals: current.tributes.length + current.signals.length,
      addons: null,
    });
    setHidden(rulesPanel, tab !== 'rules');
    setHidden(addons.list, tab !== 'addons');
    setHidden(opened.element, tab !== 'rules');
    setHidden(addons.detail, tab !== 'addons');
    for (const [own, thingTab] of things.all) {
      setHidden(thingTab.list, tab !== own);
      setHidden(thingTab.detail, tab !== own);
      thingTab.show(tab === own);
    }
    keepFocus(() => tabs.element.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  }

  // ---------- the author's actions ----------
  /** A plain click opens a rule and ends the bulk selection; Ctrl adds or takes one rule, the open one
   *  joining with the first; Shift takes the range from the open rule. */
  function pickRow(rule: RuleId, pick: RowPick): void {
    switch (pick) {
      case 'select':
        selected = rule;
        picked.clear();
        break;
      case 'add':
        picked.add(rule);
        break;
      case 'toggle':
        if (picked.size === 0 && selected !== null && selected !== rule) picked.add(selected);
        if (!picked.delete(rule)) picked.add(rule);
        break;
      case 'range': {
        const order = items.flatMap((item) => (item.kind === 'rule' ? [item.rule] : []));
        const from = selected === null ? -1 : order.indexOf(selected);
        const to = order.indexOf(rule);
        if (from < 0) picked.add(rule);
        else for (const each of order.slice(Math.min(from, to), Math.max(from, to) + 1)) picked.add(each);
        break;
      }
    }
    render();
    // A row opened half under the folder's stuck heading comes wholly into view.
    if (pick === 'select') ruleList.reveal((item) => item.kind === 'rule' && item.rule === rule);
  }
  function toggleFolder(folder: FolderId, open?: boolean): void {
    if (filtering()) return;
    if (open ?? folded.has(folder)) folded.delete(folder);
    else folded.add(folder);
    render();
  }
  /** The search and every filter off. */
  function clearQuery(): void {
    search = '';
    tools.search.value = '';
    filters.clear();
    uses = null;
  }
  /** Rules `ids` moved to `place` as one undo step, their folder unfolded and rule `shown` in view. A
   *  move into another folder says the numbers it gave, as „Przenieś do folderu” does. */
  function moveTo(ids: readonly RuleId[], place: DropPlace, shown: RuleId | undefined): void {
    const edit = moveEdit(script(), ids, place);
    if (edit === null) return;
    const before = folders.numbers(ids);
    const target = script().folders.find((folder) => folder.id === place.folder);
    const crossed = ids.some((id) => target?.rules.some((rule) => rule.id === id) !== true);
    folded.delete(place.folder);
    if (ids.every((id) => picked.has(id))) commitBulk(edit);
    else commit(edit);
    if (crossed) folders.moved(ids, before);
    ruleList.reveal((item) => item.kind === 'rule' && item.rule === shown);
  }
  function pickedInRunOrder(): RuleId[] {
    return rules()
      .map((rule) => rule.id)
      .filter((each) => picked.has(each));
  }
  /** The folder a new rule goes into: the open rule's, else the last open folder, else the last. */
  function openFolder(): Folder | undefined {
    const { folders } = script();
    const open =
      selected === null
        ? undefined
        : folders.find((folder) => folder.rules.some((rule) => rule.id === selected));
    return open ?? folders.filter((each) => !folded.has(each.id)).at(-1) ?? folders.at(-1);
  }
  /** A new rule after the open one in its folder, else at the end of the last open folder. */
  function addNewRule(): void {
    const current = script();
    const folder = openFolder();
    if (folder === undefined) return;
    const after = folder.rules.findIndex((rule) => rule.id === selected);
    const at = after < 0 ? folder.rules.length : after + 1;
    const edit = addRule(current, { folder: folder.id, at });
    if (edit.rule === null) {
      deps.toast(words.shell.noFreeId);
      return;
    }
    // What a search or a filter would hide shows.
    clearQuery();
    folded.delete(folder.id);
    selected = edit.rule;
    picked.clear();
    commit(edit);
    ruleList.reveal((item) => item.kind === 'rule' && item.rule === edit.rule);
    opened.focusName();
  }
  /** Open rule `id` alone, shown in the list: a search or a filter that hides it lets go, and its folder
   *  unfolds. */
  function selectRule(id: RuleId): void {
    const current = query();
    if (isFiltering(current) && !shownRules(current).has(id)) clearQuery();
    const folder = script().folders.find((each) => each.rules.some((rule) => rule.id === id));
    if (folder !== undefined) folded.delete(folder.id);
    selected = id;
    picked.clear();
    render();
    ruleList.reveal((item) => item.kind === 'rule' && item.rule === id);
  }
  /** „Gotowe reguły” in the right column, recipe `recipe`'s form or the list, the keyboard on it: no rule
   *  stays open and the Reguły tab shows. */
  function showRecipes(recipe: RecipeId | null): void {
    selected = null;
    recipesClosed = false;
    picked.clear();
    tab = 'rules';
    render();
    recipes.open(recipe, true);
  }
  /** „Gotowe reguły” pressed while they show: the rule open before them opens again, or with none the
   *  right column says nothing is open. */
  function closeRecipes(): void {
    const back = lastOpened !== null && index.rule(lastOpened) !== undefined ? lastOpened : null;
    if (back !== null) {
      selectRule(back);
      return;
    }
    recipesClosed = true;
    render();
  }
  /** Copies of rules `ids` below them, one undo step: one rule's copy opens with its name ready to type
   *  over, a selection's copies become the selection. A toast says what came, with „Cofnij”, and warns
   *  of a copy off at the start that nothing switches on, though its rule is switched on. */
  function duplicate(ids: readonly RuleId[]): void {
    if (ids.length === 0) return;
    const edit = duplicateRules(script(), ids, copyName(words.rules.opened));
    const [first] = edit.copies;
    if (edit.refused !== null || first === undefined) {
      deps.toast(words.shell.noFreeId);
      return;
    }
    for (const folder of script().folders)
      if (folder.rules.some((rule) => ids.includes(rule.id))) folded.delete(folder.id);
    const one = edit.copies.length === 1;
    picked.clear();
    if (one) {
      copiedFrom.set(first.copy, first.source);
      selected = first.copy;
    } else {
      for (const { copy } of edit.copies) picked.add(copy);
      bulkSteps.made(edit, ids);
    }
    commit(edit);
    // A search or a filter that hides a copy lets go.
    const current = query();
    if (isFiltering(current)) {
      const shown = shownRules(current);
      if (edit.copies.some(({ copy }) => !shown.has(copy))) {
        clearQuery();
        render();
      }
    }
    ruleList.reveal((item) => item.kind === 'rule' && item.rule === first.copy);
    if (one) opened.focusName();
    const said = one
      ? formatMessage(list.duplicated, { copy: runNumber(first.copy), source: runNumber(first.source) })
      : fieldCount(list.duplicatedMany, edit.copies.length);
    const off = edit.copies.filter(({ source, copy }) => {
      const made = index.rule(copy)?.rule;
      const from = index.rule(source)?.rule;
      return made !== undefined && from !== undefined && outOfPlay(made) && !outOfPlay(from);
    }).length;
    deps.toast(off === 0 ? said : `${said} ${fieldCount(list.copiesOff, off)}`, {
      label: words.shell.undo,
      run: deps.undo,
    });
  }
  /** „#12 Fala”: rule `id`'s number in run order and its name. */
  function ruleTitle(id: RuleId): string {
    const label = index.rule(id)?.rule.label;
    return label === undefined ? runNumber(id) : `${runNumber(id)} ${label}`;
  }
  /** Where line `line` lands on rule `id`, or why it does not. */
  function lineDropOf(line: CarriedLine, id: RuleId): LineDropView {
    const refused = lineTransferRefused(script(), line.rule, line.list, line.index, id);
    const rule = ruleTitle(id);
    const drops = list.lineDrop;
    if (refused !== null) return { takes: false, text: formatMessage(drops[refused], { rule }) };
    const target = index.rule(id)?.rule;
    const beforePause = line.list === 'conditions' && target !== undefined && pausedLast(target);
    return {
      takes: true,
      text: formatMessage(beforePause ? drops.conditionsBeforePause : drops[line.list], { rule }),
    };
  }
  /** „#12”: rule `id`'s number in run order. */
  function runNumber(id: RuleId): string {
    return formatMessage(list.number, { number: (index.rule(id)?.run ?? 0) + 1 });
  }
  /** A new folder at the end, named „Folder n” after the count of folders it makes, its name in a field. */
  function addNewFolder(): void {
    const current = script();
    const added = addFolder(current, current.folders.length);
    if (added.folder === null) {
      deps.toast(words.shell.noFreeId);
      return;
    }
    const label = formatMessage(list.folderName, { number: current.folders.length + 1 });
    const named = setFolderLabel(added.script, added.folder, label);
    clearQuery();
    commit({ ...named, base: added.base, step: added.step });
    // The new folder's name takes the keyboard, typed over.
    ruleList.rename(added.folder);
  }
  function askToDelete(ids: readonly RuleId[]): void {
    if (ids.length === 0) return;
    dialog = openDeleteDialog({
      words: list.delete,
      closeLabel: messages().hud.shell.close,
      scale: deps.scale(),
      deletion: deletionOf(script(), index, ids),
      title: reading.title,
      line: reading.namingLine,
      confirm: (lines: DeletedLines) => {
        for (const each of ids) picked.delete(each);
        commit(deleteRules(script(), ids, lines));
        ruleList.focus();
      },
      closed: () => {
        dialog = null;
      },
    });
  }

  const fieldCount = (forms: PluralForms, count: number): string =>
    formatMessage(pluralForm(count, forms, bcp47Tag()), { count });
  /** Swap what the selected rules name of `kind` for another, or say they name nothing of it. */
  function askToReplace(kind: ReplaceKind): void {
    const ids = pickedInRunOrder();
    dialog = openReplaceDialog({
      words: words.rules,
      kind,
      script: script(),
      named: [...new Set(ids.flatMap((id) => index.namedBy(id)))],
      names: reading.names,
      context: reading.context,
      scale: deps.scale(),
      closeLabel: messages().hud.shell.close,
      count: (from, to) =>
        fieldCount(list.bulk.willReplace, replaceInRules(script(), ids, from, to).replaced),
      replace(from, to) {
        const edit = replaceInRules(script(), ids, from, to);
        commitBulk(edit);
        deps.toast(fieldCount(list.bulk.replaced, edit.replaced));
      },
      closed: () => {
        dialog = null;
      },
    });
    if (dialog === null) deps.toast(kind === 'seat' ? list.bulk.noSeats : list.bulk.noPlaces);
  }

  /** Shift the times the selected rules wait for; „Więcej” offers it only while they wait for one. */
  function askToShift(): void {
    const ids = pickedInRunOrder();
    const plan = shiftPlan(script(), ids);
    const { reach } = plan;
    if (reach === null) return;
    dialog = openShiftDialog({
      words: words.rules,
      shell: words.shell,
      script: script(),
      ids,
      plan: { ...plan, reach },
      title: reading.title,
      scale: deps.scale(),
      closeLabel: messages().hud.shell.close,
      shift(edit, applied) {
        commitBulk(edit);
        deps.toast(
          formatMessage(pluralForm(applied.moved, list.bulk.shifted, bcp47Tag()), {
            count: applied.moved,
            amount: applied.amount,
            way: applied.way,
          }),
        );
      },
      closed: () => {
        dialog = null;
      },
    });
  }

  /** The bulk selection `ids` back, the first of them in view and the keyboard in the list. */
  function selectAgain(ids: readonly RuleId[]): void {
    picked.clear();
    for (const id of ids) if (index.rule(id) !== undefined) picked.add(id);
    render();
    const [first] = ids;
    if (first !== undefined) ruleList.reveal((item) => item.kind === 'rule' && item.rule === first);
    ruleList.focus();
  }

  /** The open rule back in view, as a cleared search or filter leaves the list. */
  const revealSelected = (): void => {
    const open = selected;
    if (open !== null) ruleList.reveal((item) => item.kind === 'rule' && item.rule === open);
  };
  const { search: input } = tools;
  const onSearch = (): void => {
    const cleared = search.trim() !== '' && input.value.trim() === '';
    search = input.value;
    render();
    if (cleared) revealSelected();
    const parsed = parseSearch(search);
    if (!parsed.only || parsed.number === null) return;
    const found = rules()[parsed.number - 1];
    if (found === undefined) return;
    selected = found.id;
    render();
    ruleList.reveal((item) => item.kind === 'rule' && item.rule === found.id);
  };
  tools.filters.addEventListener('click', () => filterPopover.toggle());
  tools.add.addEventListener('click', addNewRule);
  setTip(tools.recipes, list.recipesTip);
  tools.recipes.addEventListener('click', () => {
    if (selected === null && !recipesClosed) closeRecipes();
    else showRecipes(null);
  });
  tools.newFolder.addEventListener('click', addNewFolder);
  countLine.clearFilters.addEventListener('click', () => {
    clearQuery();
    render();
    revealSelected();
  });
  // Ctrl + D on the Reguły tab, outside the list and a field: the selection, else the open rule.
  root.addEventListener('keydown', (event) => {
    const ctrl = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
    if (!ctrl || letterOf(event) !== DUPLICATE_LETTER || event.defaultPrevented || tab !== 'rules') return;
    if (isFieldKey(event)) return;
    // The browser's own Ctrl + D would bookmark the page.
    event.preventDefault();
    if (event.repeat) return;
    duplicate(picked.size > 0 ? pickedInRunOrder() : selected === null ? [] : [selected]);
  });
  // Esc on the Reguły tab ends the bulk selection once no popover of the stage takes it.
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || tab !== 'rules' || event.target === input || picked.size === 0) return;
    if (filterPopover.open || bulk.openPopover() !== undefined) return;
    // The selection was the innermost thing: the shell's Esc waits for the next press.
    event.preventDefault();
    picked.clear();
    render();
    // A tool of the selection the keyboard stood on went with it.
    const from = event.target;
    if (!(from instanceof Element) || !from.isConnected || from.closest('[hidden]') !== null)
      ruleList.focus();
  });

  // The list follows the main map's documents in place, an undo or redo of another stage's step
  // included: the script, and the texts, briefing and meta document its sentences read.
  const steps = createStepWatch(() => ({ script: scope.script, texts: scope.texts }), history);
  const unlisten = model.listen((change) => {
    if (!touchesScope(change, scope.subMap)) return;
    steps.heard();
    render();
  });
  render();

  return {
    element: root,
    head: opened.head,
    showProblems(rows) {
      warnings = ruleWarnings(rows, scope.subMap);
      opened.showProblems(rows);
      render();
    },
    select(id, line) {
      const rule = RuleId.safeParse(id);
      if (!rule.success || index.rule(rule.data) === undefined) return;
      // A link from another stage lands on the rule, whichever tab the stage was left on.
      tab = 'rules';
      selectRule(rule.data);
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
      ruleList.focus();
    },
    showUnfilled: () => showFiltered('unfilled'),
    openRecipe: (recipe) => showRecipes(recipe),
    travelled() {
      const before = steps.before();
      const picks = bulkSteps.picks(before.script, script());
      if (picks !== null && tab === 'rules') {
        selectAgain(picks);
        return;
      }
      const changed = changedByStep(before, scope, index, (text) => writtenFrom.get(text), selected);
      // The tab open answers first, so a step it changed lands where the author is.
      const order = [...things.all].sort(([a], [b]) => Number(b === tab) - Number(a === tab));
      for (const [own, thingTab] of order)
        if (thingTab.travelled(before.script, script(), tab === own, changed?.id ?? null)) return;
      if (tab !== 'rules') return;
      const folder = changed === null ? changedFolder(before.script, script()) : null;
      if (folder !== null) {
        ruleList.focusFolder(folder);
        return;
      }
      if (changed === null || index.rule(changed.id) === undefined) return;
      if (selected !== changed.id) selectRule(changed.id);
      const { focus } = changed;
      if (focus === null) opened.focusName();
      else if (typeof focus === 'string') opened.focusControl(focus);
      else opened.focusLine(focus.list, focus.at, focus.field);
    },
    openGroup: (id) => things.groups.open(id),
    openAddon(addon) {
      tab = 'addons';
      drawTabs();
      addons.open(addon);
    },
    openPopover() {
      if (dialog !== null) return dialog;
      for (const [, thingTab] of things.all) {
        const open = thingTab.dialog();
        if (open !== null) return open;
      }
      const picker = opened.picker();
      if (picker !== null) return picker;
      if (filterPopover.open) return filterPopover;
      return bulk.openPopover();
    },
    opened: () => ending?.opened(),
    left: () => deps.sounds.stop(),
    dispose() {
      opened.dispose();
      unlisten();
      addons.dispose();
      for (const [, thingTab] of things.all) thingTab.dispose();
      dialog?.close();
      filterPopover.dispose();
      bulk.dispose();
      ruleList.dispose();
    },
  };
}

/** The warnings of each rule of the main map or sub-map `subMap`: the findings of warning rows about it. */
function ruleWarnings(rows: readonly ProblemRow[], subMap: SubMapId | null): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.section !== 'warning') continue;
    for (const { subject } of row.findings) {
      if (subject.subMap !== subMap || subject.thing.kind !== 'id') continue;
      counts.set(subject.thing.id, (counts.get(subject.thing.id) ?? 0) + 1);
    }
  }
  return counts;
}
