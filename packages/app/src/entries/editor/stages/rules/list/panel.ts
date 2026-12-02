import type {
  Folder,
  FolderId,
  Rule,
  RuleId,
  ScriptDocument,
  SubMapId,
} from '@open-northland/data/map-format';
import type { ProblemRow } from '@open-northland/editor/check';
import type { MapModel, MapScopeModel } from '@open-northland/editor/model';
import {
  type EditorScriptEdit,
  type ScriptEdit,
  type ScriptIndex,
  setRules,
  shiftPlan,
} from '@open-northland/editor/rules';
import { element, setAttribute, setHidden, setTip } from '../../../../../hud/dom/parts/dom.js';
import { isFieldKey } from '../../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { letterOf } from '../../../shell/keys.js';
import { noteCard } from '../../../shell/panels.js';
import type { ToastActions } from '../../../shell/toast.js';
import { createBulkBar } from '../bulk.js';
import { createFilterPopover } from '../filters.js';
import { createFolderActions } from '../folders.js';
import { type ListItem, listItems } from '../layout.js';
import { noteLine } from '../listing.js';
import { moveEdit, stepPlace } from '../moving/place.js';
import type { CarriedLine } from '../opened/editor.js';
import { isFiltering, type ListQuery, parseSearch, type RuleFilter } from '../query.js';
import type { RuleReading } from '../reading.js';
import { createCountLine, createRuleToolbar } from '../toolbar.js';
import { createBulkSteps } from '../travel.js';
import { type UseCandidate, useCandidates } from '../uses.js';
import { createRuleDialogs } from './dialogs.js';
import { DUPLICATE_LETTER } from './keys.js';
import { createRuleList, type RowPick } from './list.js';
import { createRuleMatching } from './matching.js';
import type { RuleSelection } from './selection.js';
import { createRuleSteps } from './steps.js';

/** The filters that exclude each other: a rule is on or off at the start. */
const EXCLUSIVE: Readonly<Partial<Record<RuleFilter, RuleFilter>>> = { on: 'off', off: 'on' };

export interface ListPanelDeps {
  readonly words: EditorMessages;
  readonly model: MapModel;
  /** The main map or the sub-map the view shows, which the stage edits. */
  readonly scope: MapScopeModel;
  readonly index: ScriptIndex;
  readonly reading: RuleReading;
  readonly selection: RuleSelection;
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit an edit of the script that changes the editor's document too, as one undo step. */
  readonly commitEditor: (edit: EditorScriptEdit) => void;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  readonly toast: (text: string, actions?: ToastActions) => void;
  /** Undo the last step, as a toast's „Cofnij” does. */
  readonly undo: () => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The dialog the list opened, while it is open; null once it closed. */
  readonly dialog: (open: { close(): void } | null) => void;
  /** Put the keyboard on the open rule's name. */
  readonly focusName: () => void;
  /** „Gotowe reguły” pressed. */
  readonly recipes: () => void;
  /** Draw the stage again, the list among it. */
  readonly changed: () => void;
}

/** The Reguły tab's part of the left column: the tools, the count line with the bulk bar, and the rule
 *  list of the script with its folders, or the note of a list that shows nothing. */
export interface ListPanel {
  readonly element: HTMLElement;
  /** Draw the list as the script, the search, the filters and the selection stand. */
  draw(): void;
  /** Show „Gotowe reguły” pressed while they show. */
  showRecipes(shown: boolean): void;
  /** Read the map's problems: a rule's warnings. */
  warn(rows: readonly ProblemRow[]): void;
  /** Open rule `id` alone, shown in the list: a search or a filter that hides it lets go, and its folder
   *  unfolds. */
  select(id: RuleId): void;
  /** The search and every filter off. */
  clear(): void;
  /** Only the rules `filter` keeps, the search and every other filter off. */
  only(filter: RuleFilter): void;
  /** Only the rules that name `candidate`, the search and every filter off. */
  usersOf(candidate: UseCandidate): void;
  unfold(id: FolderId): void;
  /** How the list names a folder of `label`, the `at`-th. */
  folderName(label: string | undefined, at: number): string;
  /** The folder a new rule goes into: the open rule's, else the last open folder, else the last. */
  openFolder(): Folder | undefined;
  duplicate(ids: readonly RuleId[]): void;
  delete(ids: readonly RuleId[]): void;
  /** The line of the opened rule a drag carries, which a rule of the list may take; null for none. */
  carry(line: CarriedLine | null): void;
  /** The bulk selection of the bulk edit the step from `before` to `now` undid or redid, or null. */
  picksOf(before: ScriptDocument, now: ScriptDocument): readonly RuleId[] | null;
  /** The bulk selection `ids` back, the first of them in view and the keyboard in the list. */
  pickAgain(ids: readonly RuleId[]): void;
  focus(): void;
  focusFolder(id: FolderId): void;
  /** A key pressed anywhere on the Reguły tab: Ctrl + D duplicates, Esc ends the bulk selection. */
  stageKey(event: KeyboardEvent): void;
  /** The list's popover that is open, which takes the keys. */
  popover(): { close(): void } | undefined;
  dispose(): void;
}

export function createListPanel(deps: ListPanelDeps): ListPanel {
  const { words, model, scope, index, reading, selection, commit } = deps;
  const list = words.rules.list;
  const { picked } = selection;

  let search = '';
  const filters = new Set<RuleFilter>();
  let uses: UseCandidate | null = null;
  /** Folders the author folded; kept for the session. */
  const folded = new Set<FolderId>();
  let warnings: ReadonlyMap<string, number> = new Map();

  const script = (): ScriptDocument => scope.script;
  const rules = (): Rule[] => script().folders.flatMap((folder) => folder.rules);
  const warningsOf = (id: RuleId): number => warnings.get(id) ?? 0;
  const matching = createRuleMatching({ words: list, scope, index, reading, warnings: warningsOf });
  const query = (): ListQuery => matching.query(search, filters, uses);
  const filtering = (): boolean => isFiltering(query());
  /** The line of the opened rule a drag carries, which a rule of the list may take. */
  let carried: CarriedLine | null = null;
  const bulkSteps = createBulkSteps();
  /** Commit an edit of the bulk selection, which an undo or redo of it selects again. */
  const commitBulk = (edit: ScriptEdit): void => {
    bulkSteps.made(edit, [...picked]);
    commit(edit);
  };
  const pickedInRunOrder = (): RuleId[] => selection.inOrder(rules().map((rule) => rule.id));
  const reveal = (id: RuleId): void => ruleList.reveal((item) => item.kind === 'rule' && item.rule === id);

  const root = element('div', 'editor-rules__panel');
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
    move: (folder) => steps.moveToFolder(folder),
    duplicate: () => steps.duplicate(pickedInRunOrder()),
    switchAtStart: (active) =>
      commitBulk(setRules(script(), [...picked], { setting: 'active', value: active })),
    replace: (kind) => dialogs.replace(kind, pickedInRunOrder()),
    shiftTimes: () => dialogs.shift(pickedInRunOrder()),
    shiftRefusal: () => (shiftPlan(script(), [...picked]).reach === null ? list.bulk.noTimes : null),
    delete: () => dialogs.delete(pickedInRunOrder()),
    clear: () => {
      picked.clear();
      deps.changed();
    },
  });
  const countLine = createCountLine(list, bulk.element);

  const emptyNote = element('div', 'editor-rules__empty');
  let items: readonly ListItem[] = [];
  const ruleList = createRuleList(
    list,
    {
      rule: (id) =>
        reading.row(id, {
          selected: id === selection.open(),
          picked: picked.has(id),
          warnings: warningsOf(id),
          phrase: matching.marked(query().search),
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
        deps.changed();
      },
      duplicate: (id) => steps.duplicate(picked.has(id) ? pickedInRunOrder() : [id]),
      // A folder's heading is about its folder alone, whatever rules are selected.
      delete(line) {
        if ('folder' in line) folders.remove(line.folder);
        else dialogs.delete(picked.size > 0 ? pickedInRunOrder() : [line.rule]);
      },
      renameFolder: (id, typed) => folders.rename(id, typed),
      removeFolder: (id) => folders.remove(id),
      moving: (id) => (picked.has(id) ? pickedInRunOrder() : [id]),
      moves: (ids, place) => moveEdit(script(), ids, place) !== null,
      move: (ids, place) => steps.move(ids, place, ids[0]),
      // As Delete does, the keys move the selection while there is one.
      step(id, by) {
        if (filtering()) return;
        const ids = picked.size > 0 ? pickedInRunOrder() : [id];
        const place = stepPlace(script(), ids, by);
        if (place !== null) steps.move(ids, place, id);
      },
      dropsBetween: () => !filtering(),
      lineDrop: (id) => (carried === null ? null : steps.lineDrop(carried, id)),
      takeLine(id) {
        const held = carried;
        if (held !== null) steps.takeLine(held, id);
      },
    },
  );
  const folders = createFolderActions({
    words,
    script,
    editor: () => model.editor,
    commit,
    commitEditor: deps.commitEditor,
    toast: deps.toast,
    scale: deps.scale,
    folderName,
    dialog: deps.dialog,
    focusList: () => ruleList.focus(),
  });
  // On a map without rules the card stands under the folders.
  root.append(tools.element, countLine.element, ruleList.element, emptyNote);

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
      deps.changed();
    },
    use(candidate) {
      uses = candidate;
      deps.changed();
    },
  });
  const dialogs = createRuleDialogs({
    words,
    script,
    index,
    reading,
    scale: deps.scale,
    toast: deps.toast,
    commit,
    commitBulk,
    picked,
    dialog: deps.dialog,
    focusList: () => ruleList.focus(),
  });
  const steps = createRuleSteps({
    words,
    script,
    index,
    selection,
    folded,
    folders,
    commit,
    commitBulk,
    madeOver: (edit, ids) => bulkSteps.made(edit, ids),
    toast: deps.toast,
    undo: deps.undo,
    clearQuery,
    hides,
    changed: deps.changed,
    list: ruleList,
    focusName: deps.focusName,
  });

  function folderName(label: string | undefined, at: number): string {
    return label ?? formatMessage(list.folderName, { number: at + 1 });
  }
  /** Whether the search or a filter hides one of rules `ids`. */
  function hides(ids: readonly RuleId[]): boolean {
    const current = query();
    if (!isFiltering(current)) return false;
    const shown = matching.shown(current);
    return ids.some((id) => !shown.has(id));
  }

  function draw(): void {
    const current = query();
    const narrowed = isFiltering(current);
    const all = rules();
    const shown = narrowed ? matching.shown(current) : null;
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
    else if (missed) emptyNote.replaceChildren(noteLine(list.noMatch));
    bulk.show(picked.size);
    countLine.show(
      formatMessage(list.matching, { shown: shown?.size ?? 0, count: all.length }),
      none || !narrowed ? null : filters.size === 0 && uses === null ? 'search' : 'filters',
      picked.size > 0,
    );
    tools.showFilters(filters.size + (uses === null ? 0 : 1));
    filterPopover.redraw();
  }
  function showEmpty(): void {
    // A sub-map plays in single-player only, whatever the kind of its map.
    const note =
      scope.subMap !== null
        ? words.subMaps.emptyRules
        : model.editor.kind === 'skirmish'
          ? list.empty.skirmish
          : list.empty.scenario;
    emptyNote.replaceChildren(noteCard(list.empty.title, note), noteLine(list.empty.later));
  }

  // ---------- the author's actions ----------
  function pickRow(rule: RuleId, pick: RowPick): void {
    selection.pick(rule, pick, () => items.flatMap((item) => (item.kind === 'rule' ? [item.rule] : [])));
    deps.changed();
    // A row opened half under the folder's stuck heading comes wholly into view.
    if (pick === 'select') reveal(rule);
  }
  function toggleFolder(folder: FolderId, open?: boolean): void {
    if (filtering()) return;
    if (open ?? folded.has(folder)) folded.delete(folder);
    else folded.add(folder);
    deps.changed();
  }
  function clearQuery(): void {
    search = '';
    tools.search.value = '';
    filters.clear();
    uses = null;
  }
  function selectRule(id: RuleId): void {
    if (hides([id])) clearQuery();
    const folder = script().folders.find((each) => each.rules.some((rule) => rule.id === id));
    if (folder !== undefined) folded.delete(folder.id);
    selection.only(id);
    deps.changed();
    reveal(id);
  }

  /** The open rule back in view, as a cleared search or filter leaves the list. */
  const revealSelected = (): void => {
    const open = selection.open();
    if (open !== null) reveal(open);
  };
  const { search: input } = tools;
  const onSearch = (): void => {
    const cleared = search.trim() !== '' && input.value.trim() === '';
    search = input.value;
    deps.changed();
    if (cleared) revealSelected();
    const parsed = parseSearch(search);
    if (!parsed.only || parsed.number === null) return;
    const found = rules()[parsed.number - 1];
    if (found === undefined) return;
    selection.openRule(found.id);
    deps.changed();
    reveal(found.id);
  };
  tools.filters.addEventListener('click', () => filterPopover.toggle());
  tools.add.addEventListener('click', () => steps.addRule());
  setTip(tools.recipes, list.recipesTip);
  tools.recipes.addEventListener('click', () => deps.recipes());
  tools.newFolder.addEventListener('click', () => steps.addFolder());
  countLine.clearFilters.addEventListener('click', () => {
    clearQuery();
    deps.changed();
    revealSelected();
  });

  /** Ctrl + D outside the list and a field: the selection, else the open rule. */
  function duplicateKey(event: KeyboardEvent): void {
    const ctrl = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey;
    if (!ctrl || letterOf(event) !== DUPLICATE_LETTER || event.defaultPrevented) return;
    if (isFieldKey(event)) return;
    // The browser's own Ctrl + D would bookmark the page.
    event.preventDefault();
    if (event.repeat) return;
    const open = selection.open();
    steps.duplicate(picked.size > 0 ? pickedInRunOrder() : open === null ? [] : [open]);
  }
  /** Esc ends the bulk selection once no popover of the stage takes it. */
  function escapeKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.target === input || picked.size === 0) return;
    if (filterPopover.open || bulk.openPopover() !== undefined) return;
    // The selection was the innermost thing: the shell's Esc waits for the next press.
    event.preventDefault();
    picked.clear();
    deps.changed();
    // A tool of the selection the keyboard stood on went with it.
    const from = event.target;
    if (!(from instanceof Element) || !from.isConnected || from.closest('[hidden]') !== null)
      ruleList.focus();
  }

  return {
    element: root,
    draw,
    showRecipes: (shown) => setAttribute(tools.recipes, 'aria-pressed', String(shown)),
    warn(rows) {
      warnings = ruleWarnings(rows, scope.subMap);
    },
    select: selectRule,
    clear: clearQuery,
    only(filter) {
      clearQuery();
      filters.add(filter);
    },
    usersOf(candidate) {
      clearQuery();
      uses = candidate;
    },
    unfold(id) {
      folded.delete(id);
    },
    folderName,
    openFolder: () => steps.openFolder(),
    duplicate: (ids) => steps.duplicate(ids),
    delete: (ids) => dialogs.delete(ids),
    carry(line) {
      carried = line;
    },
    picksOf: (before, now) => bulkSteps.picks(before, now),
    pickAgain(ids) {
      selection.again(ids);
      deps.changed();
      const [first] = ids;
      if (first !== undefined) reveal(first);
      ruleList.focus();
    },
    focus: () => ruleList.focus(),
    focusFolder: (id) => ruleList.focusFolder(id),
    stageKey(event) {
      duplicateKey(event);
      escapeKey(event);
    },
    popover: () => (filterPopover.open ? filterPopover : bulk.openPopover()),
    dispose() {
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
