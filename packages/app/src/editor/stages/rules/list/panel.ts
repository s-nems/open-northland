import type { SubMapId } from '@open-northland/data';
import type { ProblemRow } from '@open-northland/editor/check';
import {
  addFolder,
  addRule,
  type DropPlace,
  duplicateRules,
  lineTransferRefused,
  moveEdit,
  moveLineToRule,
  moveRules,
  outOfPlay,
  pausedLast,
  type ScriptEdit,
  type ScriptIndex,
  setFolderLabel,
  setRules,
  shiftPlan,
  stepPlace,
} from '@open-northland/editor/rules';
import type { Folder, FolderId, Rule, RuleId, ScriptDocument } from '@open-northland/map-format';
import { element, setAttribute, setHidden, setTip } from '../../../../hud/dom/parts/dom.js';
import { isFieldKey } from '../../../../hud/hotkeys.js';
import { countText, formatMessage } from '../../../../i18n/index.js';
import { noteLine } from '../../../controls/note.js';
import { folderName } from '../../../reading/names.js';
import type { RuleReading, RuleRowView } from '../../../reading/reading.js';
import { noteCard } from '../../../shell/frame/panels.js';
import { letterOf } from '../../../shell/keys.js';
import { shownMapText } from '../../../shell/map-text.js';
import type { CarriedLine } from '../opened/editor.js';
import { createBulkSteps } from '../opened/travel.js';
import { ruleRefusalText } from '../refusal.js';
import type { RulesStageDeps } from '../stage.js';
import { createBulkBar } from './bulk.js';
import { copyName } from './copy-name.js';
import { createRuleDialogs } from './dialogs.js';
import { createFilterPopover } from './filters.js';
import { createFolderActions, type FolderActionsDeps } from './folders.js';
import { DUPLICATE_LETTER } from './keys.js';
import { type ListItem, listItems } from './layout.js';
import { createRuleList, type RowPick } from './list.js';
import { createRuleMatching } from './matching.js';
import type { LineDropView } from './moving/line-drops.js';
import { isFiltering, type ListQuery, parseSearch, type RuleFilter } from './query.js';
import type { RuleSelection } from './selection.js';
import { createCountLine, createRuleToolbar } from './toolbar.js';
import { type UseCandidate, useCandidates } from './use-candidates.js';

/** The filters that exclude each other: a rule is on or off at the start. */
const EXCLUSIVE: Readonly<Partial<Record<RuleFilter, RuleFilter>>> = { on: 'off', off: 'on' };

export interface ListPanelDeps
  extends Pick<RulesStageDeps, 'words' | 'model' | 'scope' | 'frame' | 'toast' | 'undo' | 'scale'>,
    Pick<FolderActionsDeps, 'commit' | 'commitEditor' | 'dialog'> {
  readonly index: ScriptIndex;
  readonly reading: RuleReading;
  readonly selection: RuleSelection;
  readonly focusName: () => void;
  /** „Gotowe reguły” pressed. */
  readonly recipes: () => void;
  /** Draw the stage again, the list among it. */
  readonly changed: () => void;
}

/** The Reguły tab's part of the left column: its tools, the count line and the rule list. */
export interface ListPanel {
  readonly element: HTMLElement;
  /** „Przebieg”, which the stage wires to the flow's window. */
  readonly flowButton: HTMLButtonElement;
  draw(): void;
  /** What rule `id`'s row shows, without the search's marks. */
  facts(id: RuleId): RuleRowView;
  /** The rules the list's search would find for `search`, without its filters. */
  matches(search: string): ReadonlySet<RuleId>;
  /** The rules whose name holds `search`, or whose number it is. */
  named(search: string): ReadonlySet<RuleId>;
  /** The rules the list shows while its search or a filter narrows it, else null. */
  listShown(): ReadonlySet<RuleId> | null;
  showRecipes(shown: boolean): void;
  /** Read the rules' warnings from `rows`; whether a rule's count changed. */
  warn(rows: readonly ProblemRow[]): boolean;
  /** Open rule `id` alone, shown in the list: a search or a filter that hides it lets go, and its folder
   *  unfolds. */
  select(id: RuleId): void;
  /** The search and every filter off. */
  clear(): void;
  only(filter: RuleFilter): void;
  usersOf(candidate: UseCandidate): void;
  unfold(id: FolderId): void;
  folderName(label: string | undefined, at: number): string;
  /** The folder a new rule goes into: the open rule's, else the last open folder, else the last. */
  openFolder(): Folder | undefined;
  duplicate(ids: readonly RuleId[]): void;
  delete(ids: readonly RuleId[]): void;
  carry(line: CarriedLine | null): void;
  readonly picksOf: ReturnType<typeof createBulkSteps>['picks'];
  /** The bulk selection `ids` back, the first of them in view and the keyboard in the list. */
  pickAgain(ids: readonly RuleId[]): void;
  focus(): void;
  focusFolder(id: FolderId): void;
  stageKey(event: KeyboardEvent): void;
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
  const reveal = (id: RuleId | undefined): void =>
    ruleList.reveal((item) => item.kind === 'rule' && item.rule === id);

  const root = element('div', 'editor-rules__panel');
  const tools = createRuleToolbar(
    list,
    words.rules.flow,
    () => onSearch(),
    () => ruleList.focus(),
  );
  const bulk = createBulkBar({
    words: list.bulk,
    frame: deps.frame,
    folders: () =>
      script().folders.map((folder, at) => ({ id: folder.id, name: shownFolderName(folder.label, at) })),
    allSkipped: () => [...picked].every((id) => index.rule(id)?.rule.skip === true),
    skip: (skip) => commitBulk(setRules(script(), [...picked], { setting: 'skip', value: skip })),
    move: (folder) => {
      folded.delete(folder);
      movePicked(script(), folder);
    },
    newFolder: {
      label: list.newFolder,
      move: () => {
        const current = script();
        const added = namedFolderAtEnd(current);
        if (added === null) return;
        movePicked(added.script, added.folder, current);
        ruleList.rename(added.folder);
      },
    },
    duplicate: () => duplicate(pickedInRunOrder()),
    switchAtStart: (active) =>
      commitBulk(setRules(script(), [...picked], { setting: 'active', value: active })),
    replace: (kind) => dialogs.replace(kind, pickedInRunOrder()),
    shiftTimes: () => dialogs.shift(pickedInRunOrder()),
    shiftRefusal: () => (shiftPlan(script(), [...picked]).reach === null ? list.bulk.noTimes : null),
    delete: () => dialogs.delete(pickedInRunOrder()),
    clear: () => {
      selection.clear();
      deps.changed();
    },
  });
  const countLine = createCountLine(list, bulk.element);

  const emptyNote = element('div', 'editor-rules__empty');
  let items: readonly ListItem[] = [];
  const rowOf = (id: RuleId, phrase: string): RuleRowView =>
    reading.row(id, {
      selected: id === selection.open(),
      picked: picked.has(id),
      warnings: warningsOf(id),
      phrase,
    });
  const ruleList = createRuleList(
    list,
    {
      rule: (id) => rowOf(id, matching.marked(query().search)),
      folder: (item) => {
        const folder = script().folders[item.at];
        const warned = folder?.rules.filter((rule) => warningsOf(rule.id) > 0).length ?? 0;
        const count = filtering()
          ? formatMessage(list.folderShown, { shown: item.shown, count: item.total })
          : String(item.total);
        const only = script().folders.length === 1;
        return {
          name: shownFolderName(folder?.label, item.at),
          typed: typedFolderName(folder?.label, item.at),
          count,
          warned,
          only,
        };
      },
      seatChip: (seat) => reading.names.seatChip(seat),
      kindName: (kind) => words.rules.vocabulary.categories[kind],
    },
    {
      rule: pickRow,
      folder: toggleFolder,
      pickAll() {
        selection.add(items.flatMap((item) => (item.kind === 'rule' ? [item.rule] : [])));
        deps.changed();
      },
      duplicate: (id) => duplicate(picked.has(id) ? pickedInRunOrder() : [id]),
      // A folder's heading is about its folder alone, whatever rules are selected.
      delete(line) {
        if ('folder' in line) folders.remove(line.folder);
        else dialogs.delete(picked.size > 0 ? pickedInRunOrder() : [line.rule]);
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
    commitEditor: deps.commitEditor,
    toast: deps.toast,
    scale: deps.scale,
    folderName: shownFolderName,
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
    selection,
    dialog: deps.dialog,
    focusList: () => ruleList.focus(),
  });

  function typedFolderName(label: string | undefined, at: number): string {
    return label ?? formatMessage(list.folderName, { number: at + 1 });
  }
  function shownFolderName(label: string | undefined, at: number): string {
    return folderName(list, label, at);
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
    if (shown !== null) selection.drop([...picked].filter((id) => !shown.has(id)));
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
    reveal(shown);
  }
  function openFolder(): Folder | undefined {
    const { folders } = script();
    const open = selection.open();
    const holding =
      open === null ? undefined : folders.find((folder) => folder.rules.some((rule) => rule.id === open));
    return holding ?? folders.filter((each) => !folded.has(each.id)).at(-1) ?? folders.at(-1);
  }
  /** A new rule after the open one in its folder, else at the end of the last open folder. */
  function addNewRule(): void {
    const current = script();
    const folder = openFolder();
    if (folder === undefined) return;
    const after = folder.rules.findIndex((rule) => rule.id === selection.open());
    const at = after < 0 ? folder.rules.length : after + 1;
    const edit = addRule(current, { folder: folder.id, at });
    if (edit.rule === null) {
      deps.toast(ruleRefusalText(words, edit.refused ?? 'noFreeId'));
      return;
    }
    // What a search or a filter would hide shows.
    clearQuery();
    folded.delete(folder.id);
    selection.only(edit.rule);
    commit(edit);
    reveal(edit.rule);
    deps.focusName();
  }
  function selectRule(id: RuleId): void {
    if (hides([id])) clearQuery();
    const folder = script().folders.find((each) => each.rules.some((rule) => rule.id === id));
    if (folder !== undefined) folded.delete(folder.id);
    selection.only(id);
    deps.changed();
    reveal(id);
  }
  /** Copies of rules `ids` below them, one undo step: one rule's copy opens with its name ready to type
   *  over, a selection's copies become the selection. A toast says what came, with „Cofnij”, and warns
   *  of a copy off at the start that nothing switches on, though its rule is switched on. */
  function duplicate(ids: readonly RuleId[]): void {
    if (ids.length === 0) return;
    const edit = duplicateRules(script(), ids, copyName(words.rules.opened));
    const [first] = edit.copies;
    if (edit.refused !== null || first === undefined) {
      deps.toast(ruleRefusalText(words, edit.refused ?? 'noFreeId'));
      return;
    }
    for (const folder of script().folders)
      if (folder.rules.some((rule) => ids.includes(rule.id))) folded.delete(folder.id);
    const one = edit.copies.length === 1;
    if (one) selection.copied(first.copy, first.source);
    else {
      selection.replace(edit.copies.map(({ copy }) => copy));
      bulkSteps.made(edit, ids);
    }
    commit(edit);
    // A search or a filter that hides a copy lets go.
    if (hides(edit.copies.map(({ copy }) => copy))) {
      clearQuery();
      deps.changed();
    }
    reveal(first.copy);
    if (one) deps.focusName();
    const said = one
      ? formatMessage(list.duplicated, { copy: runNumber(first.copy), source: runNumber(first.source) })
      : countText(list.duplicatedMany, edit.copies.length);
    const off = edit.copies.filter(({ source, copy }) => {
      const made = index.rule(copy)?.rule;
      const from = index.rule(source)?.rule;
      return made !== undefined && from !== undefined && outOfPlay(index, made) && !outOfPlay(index, from);
    }).length;
    deps.toast(off === 0 ? said : `${said} ${countText(list.copiesOff, off)}`, {
      label: words.shell.undo,
      run: deps.undo,
    });
  }
  /** „#12 Fala”: rule `id`'s number in run order and its name. */
  function ruleTitle(id: RuleId): string {
    const label = index.rule(id)?.rule.label;
    return label === undefined ? runNumber(id) : `${runNumber(id)} ${shownMapText(label)}`;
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
  /** `current` with a new folder at the end, named „Folder n” after the count of folders it makes;
   *  null, with a toast, once the folder ids ran out. */
  function namedFolderAtEnd(current: ScriptDocument): (ScriptEdit & { readonly folder: FolderId }) | null {
    const added = addFolder(current, current.folders.length);
    if (added.folder === null) {
      deps.toast(words.shell.noFreeId);
      return null;
    }
    const label = formatMessage(list.folderName, { number: current.folders.length + 1 });
    const named = setFolderLabel(added.script, added.folder, label);
    return { ...named, base: added.base, step: added.step, folder: added.folder };
  }
  /** The selection moved, in run order, to the end of `folder` of `into`, one step from `base`. */
  function movePicked(into: ScriptDocument, folder: FolderId, base: ScriptDocument = into): void {
    const moved = pickedInRunOrder();
    const before = folders.numbers(moved);
    commitBulk({ ...moveRules(into, moved, folder), base });
    folders.moved(moved, before);
    const [first] = moved;
    reveal(first);
  }
  /** A new folder at the end, its name in a field. */
  function addNewFolder(): void {
    const added = namedFolderAtEnd(script());
    if (added === null) return;
    clearQuery();
    commit(added);
    // The new folder's name takes the keyboard, typed over.
    ruleList.rename(added.folder);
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
  tools.add.addEventListener('click', addNewRule);
  setTip(tools.recipes, list.recipesTip);
  tools.recipes.addEventListener('click', () => deps.recipes());
  tools.newFolder.addEventListener('click', addNewFolder);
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
    duplicate(picked.size > 0 ? pickedInRunOrder() : open === null ? [] : [open]);
  }
  /** Esc ends the bulk selection once no popover of the stage takes it. */
  function escapeKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || event.target === input || picked.size === 0) return;
    if (filterPopover.open || bulk.openPopover() !== undefined) return;
    // The selection was the innermost thing: the shell's Esc waits for the next press.
    event.preventDefault();
    selection.clear();
    deps.changed();
    // A tool of the selection the keyboard stood on went with it.
    const from = event.target;
    if (!(from instanceof Element) || !from.isConnected || from.closest('[hidden]') !== null)
      ruleList.focus();
  }

  return {
    element: root,
    flowButton: tools.flow,
    draw,
    facts: (id) => rowOf(id, ''),
    matches: (typed) => matching.shown(matching.query(typed, new Set(), null)),
    named: (typed) => matching.named(matching.query(typed, new Set(), null).search),
    listShown() {
      const current = query();
      return isFiltering(current) ? matching.shown(current) : null;
    },
    showRecipes: (shown) => setAttribute(tools.recipes, 'aria-pressed', String(shown)),
    warn(rows) {
      const next = ruleWarnings(rows, scope.subMap);
      const same =
        next.size === warnings.size && [...next].every(([id, count]) => warnings.get(id) === count);
      warnings = next;
      return !same;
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
    folderName: shownFolderName,
    openFolder,
    duplicate,
    delete: (ids) => dialogs.delete(ids),
    carry(line) {
      carried = line;
    },
    picksOf: (before, now) => bulkSteps.picks(before, now),
    pickAgain(ids) {
      selection.replace(ids.filter((id) => index.rule(id) !== undefined));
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
