import {
  type Folder,
  type FolderId,
  type PageId,
  type Place,
  type Rule,
  RuleId,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import type { ProblemRow } from '@open-northland/editor/check';
import type { History } from '@open-northland/editor/history';
import type { MapModel, StageId } from '@open-northland/editor/model';
import {
  addFolder,
  addRule,
  commitScriptAndPageEdit,
  commitScriptAndTextsEdit,
  commitScriptEdit,
  type DeletedLines,
  deleteRules,
  moveRules,
  type ResultOp,
  replaceInRules,
  type ScriptEdit,
  scriptIndex,
  setFolderLabel,
  setRules,
  type TextScriptEdit,
} from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, type PluralForms, pluralForm } from '../../../../i18n/index.js';
import { nodeBounds } from '../../../../view/picking.js';
import type { Problems } from '../../shell/marks.js';
import { notBuiltCard } from '../../shell/panels.js';
import { createTabRow } from '../../shell/tab-row.js';
import type { ContentChoices, MapChoice } from './addons/choices.js';
import type { FormPoint } from './addons/form.js';
import { type Addon, createAddonsTab } from './addons/tab.js';
import { createBulkBar } from './bulk.js';
import type { ContentNames } from './content-names.js';
import { openDeleteDialog } from './delete-dialog.js';
import { deletionOf } from './deletion.js';
import { createFilterPopover } from './filters.js';
import { createGroupsTab } from './groups/tab.js';
import { type ListItem, listItems } from './layout.js';
import { createRuleList, type RowPick } from './list.js';
import { createRuleMarks, guardPicks, type RulesMap, type TabMarks } from './map-marks.js';
import { createRuleColumn } from './opened/column.js';
import type { LineList } from './opened/lines.js';
import { createPlacesTab } from './places/tab.js';
import {
  isFiltering,
  type ListQuery,
  matchesQuery,
  parseSearch,
  type RuleFacts,
  type RuleFilter,
} from './query.js';
import { ruleReading } from './reading.js';
import { openReplaceDialog, type ReplaceKind } from './replace-dialog.js';
import { createSignalsTab } from './signals/tab.js';
import { placeWhere } from './slots/entries.js';
import { pickFormPoint } from './slots/map-picks.js';
import { RULES_TABS, type RulesTab } from './tabs.js';
import type { ThingLine } from './things/lines.js';
import { createCountLine, createRuleToolbar } from './toolbar.js';
import { type UseCandidate, useCandidates } from './uses.js';
import './rules.css';

/** The action that switches a rule on. */
const SWITCH_ON: ResultOp = 'ActivateMission';
/** The filters that exclude each other: a rule is on or off at the start. */
const EXCLUSIVE: Readonly<Partial<Record<RuleFilter, RuleFilter>>> = { on: 'off', off: 'on' };

export interface RulesStageDeps {
  readonly words: EditorMessages;
  /** The open map; null while the editor reads no documents of a map it opens. */
  readonly model: MapModel | null;
  readonly history: History;
  readonly content: ContentNames;
  /** What the add-on forms offer from the content. */
  readonly choices: ContentChoices;
  /** The maps the game lists, which the mode form offers. */
  readonly maps: readonly MapChoice[];
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** A passing note at the bottom of the window. */
  readonly toast: (text: string) => void;
  /** Open another stage of the editor. */
  readonly openStage: (stage: StageId) => void;
  /** Open briefing page `page` in Teksty i pliki, leaving the trail back here, where `back` gives the
   *  keyboard back. */
  readonly openPage: (page: PageId, back: () => void) => void;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
  /** The map the stage draws its marks on and picks places from. */
  readonly map: RulesMap;
}

/** The Reguły stage. */
export interface RulesStage {
  /** The stage's panel content. */
  readonly element: HTMLElement;
  /** The stage's controls in its header: „Oryginalne nazwy”; null while it reads no rules. */
  readonly head: HTMLElement | null;
  /** Read the map's problems: a rule's warnings. */
  showProblems(rows: Problems): void;
  /** Open rule `id` of the main map, shown in the list, the keyboard on `line` of it when given; any
   *  other id is left alone. */
  select(id: string, line?: { readonly list: LineList; readonly index: number }): void;
  /** After an undo or redo of a Reguły step: open the rule it changed and put the keyboard on the
   *  first line that changed, or on the rule's name. */
  travelled(): void;
  /** Open group `id` of the main map in „Grupy”, the keyboard in its form; any other id is left alone. */
  openGroup(id: string): void;
  /** Open add-on `addon` in „Dodatki”, the keyboard in its form. */
  openAddon(addon: Addon): void;
  /** The stage's popover or dialog that is open, which takes the keys. */
  openPopover(): { close(): void } | undefined;
  dispose(): void;
}

/**
 * The Reguły stage (UI.md "Reguły"): on the left the tabs and the rule list of the main map's script,
 * with search, filters, folders and a bulk selection; on the right what is opened. Every edit is one
 * undo step through `commitScriptEdit`, and the list follows the script the model holds, undo
 * included. A map the editor reads no script of yet says so.
 */
export function createRulesStage(deps: RulesStageDeps): RulesStage {
  const { words, model } = deps;
  if (model === null) {
    const body = element('div', 'editor-stage__body');
    body.append(notBuiltCard(words.shell.notBuiltTitle, words.rules.list.unavailable).card);
    return {
      element: body,
      head: null,
      showProblems: () => {},
      select: () => {},
      travelled: () => {},
      openGroup: () => {},
      openAddon: () => {},
      openPopover: () => undefined,
      dispose: () => {},
    };
  }
  return createRuleWorkspace(deps, model);
}

function createRuleWorkspace(deps: RulesStageDeps, model: MapModel): RulesStage {
  const { words, history } = deps;
  const list = words.rules.list;
  const tag = bcp47Tag();
  const counted = (forms: typeof list.rules, count: number): string =>
    formatMessage(pluralForm(count, forms, tag), { count });
  const scope = model.main;
  const index = scriptIndex(scope);
  const reading = ruleReading(model, index, deps.content, words);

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
  const picked = new Set<RuleId>();
  let warnings: ReadonlyMap<string, number> | null = null;
  let dialog: { close(): void } | null = null;

  const script = (): ScriptDocument => scope.script;
  const rules = (): Rule[] => script().folders.flatMap((folder) => folder.rules);
  const query = (): ListQuery => ({ search: parseSearch(search), filters, uses: uses?.referent ?? null });
  const commit = (edit: ScriptEdit): void => commitScriptEdit(model, history, null, edit);
  const commitText = (edit: TextScriptEdit): void => commitScriptAndTextsEdit(model, history, null, edit);

  // ---------- the left column: tabs, tools, count line, list ----------
  const root = element('div', 'editor-rules');
  const left = element('div', 'editor-rules__left');
  /** The points of the add-on form that shows, which the map draws while the Dodatki tab is open. */
  let addonPoints: readonly FormPoint[] = [];
  // A pick ends as soon as the open rule, the tab, the place or group chosen or the script it was armed
  // for changes.
  const map = guardPicks(deps.map, () => [selected, tab, script(), placesTab.chosen(), groupsTab.chosen()]);
  const marks = createRuleMarks({
    map,
    index,
    names: reading.names,
    script,
    words: words.rules,
    where: (place) => placeWhere(place, { reading, words: words.rules }),
  });
  const opened = createRuleColumn({
    words,
    model,
    reading,
    index,
    map,
    marks,
    area: () => right,
    commit,
    commitText,
    commitPage: (edit, made) => commitScriptAndPageEdit(model, history, edit, made),
    choices: deps.choices,
    frame: deps.frame,
    toast: deps.toast,
    scale: deps.scale,
    select: (id) => selectRule(id),
    duplicated(copy, source) {
      copiedFrom.set(copy, source);
      selected = copy;
      picked.clear();
      render();
      ruleList.reveal((item) => item.kind === 'rule' && item.rule === copy);
      opened.focusName();
    },
    delete: (id) => askToDelete([id]),
    switchedOnByOthers,
    openStage: deps.openStage,
    openPage: deps.openPage,
    openTribute: (id) => signalsTab.open(id),
    openThing: (id) => placesTab.open(id) || groupsTab.open(id),
  });
  // The right column shows the opened rule, or what the Dodatki or Trybuty i sygnały tab has chosen.
  const right = element('div', 'editor-rules__right');
  right.append(opened.element);
  root.append(left, right);

  const tabs = createTabRow(RULES_TABS, list.tabs, list.tabsLabel, (next) => {
    tab = next;
    drawTabs();
  });
  const rulesPanel = element('div', 'editor-rules__panel');
  const addons = createAddonsTab({
    words: words.rules.addons,
    model,
    history,
    choices: deps.choices,
    maps: deps.maps,
    names: reading.names,
    toast: deps.toast,
    openPlayers: () => deps.openStage('players'),
    map: {
      pick: (label, write, back) => pickFormPoint(map, words.rules.slots, label, write, back),
      show(points) {
        addonPoints = points;
        if (tab === 'addons') marks.showTab({ kind: 'points', points: addonPoints });
      },
    },
  });
  const nodes = nodeBounds(scope.terrain);
  const signalsTab = createSignalsTab({
    words,
    model,
    reading,
    index,
    goods: deps.choices.tributeGoods,
    commit,
    commitText,
    toast: deps.toast,
    scale: deps.scale,
    reveal() {
      tab = 'signals';
      drawTabs();
    },
    openLine,
    showUsers,
    folder: () => openFolder()?.id,
    folderName: (folder, at) => folderName(folder.label, at),
  });
  const placesTab = createPlacesTab({
    words,
    model,
    reading,
    index,
    commit,
    toast: deps.toast,
    scale: deps.scale,
    reveal() {
      tab = 'places';
      drawTabs();
    },
    openLine,
    showUsers,
    map,
    marks,
    shown(place, anew) {
      if (tab !== 'places') return;
      map.check();
      marks.showTab(tabMarks());
      if (anew && place !== null) revealNode(place.hx, place.hy);
    },
  });
  const groupsTab = createGroupsTab({
    words,
    model,
    reading,
    index,
    commit,
    toast: deps.toast,
    scale: deps.scale,
    reveal() {
      tab = 'groups';
      drawTabs();
    },
    openLine,
    showUsers,
    map,
    marks,
    shown(_group, members, anew) {
      if (tab !== 'groups') return;
      map.check();
      marks.showTab(tabMarks());
      const first = members[0];
      if (anew && first !== undefined) revealNode(first.hx, first.hy);
    },
  });
  left.append(tabs.element, rulesPanel, addons.list, signalsTab.list, placesTab.list, groupsTab.list);
  right.append(addons.detail, signalsTab.detail, placesTab.detail, groupsTab.detail);
  /** The rule of `line` open on the Reguły tab, the keyboard on that line. */
  function openLine(line: ThingLine): void {
    tab = 'rules';
    selectRule(line.rule);
    opened.focusLine(line.list, line.index);
  }
  /** The Reguły tab showing only the rules that name `candidate`. */
  function showUsers(candidate: UseCandidate): void {
    clearQuery();
    uses = candidate;
    tab = 'rules';
    render();
    ruleList.focus();
  }
  /** Node `(hx, hy)`, or the nearest node of the map for one off it, brought into view. */
  function revealNode(hx: number, hy: number): void {
    const { width, height } = nodes;
    map.reveal(Math.min(width - 1, Math.max(0, hx)), Math.min(height - 1, Math.max(0, hy)));
  }
  /** What the map shows while the tab open is not Reguły. */
  function tabMarks(): TabMarks | null {
    switch (tab) {
      case 'rules':
        return null;
      case 'addons':
        return { kind: 'points', points: addonPoints };
      case 'places': {
        const place: Place | null = placesTab.chosen();
        return place === null ? { kind: 'none' } : { kind: 'place', place };
      }
      case 'groups': {
        const group = groupsTab.chosen();
        return group === null ? { kind: 'none' } : { kind: 'group', group };
      }
      case 'signals':
        return { kind: 'none' };
    }
  }

  /** The tabs of things, each by its tab. */
  const thingTabs = [
    ['signals', signalsTab],
    ['places', placesTab],
    ['groups', groupsTab],
  ] as const;

  const tools = createRuleToolbar(list, () => onSearch());
  const bulk = createBulkBar({
    words: list.bulk,
    frame: deps.frame,
    folders: () =>
      script().folders.map((folder, at) => ({ id: folder.id, name: folderName(folder.label, at) })),
    allSkipped: () => [...picked].every((id) => index.rule(id)?.rule.skip === true),
    skip: (skip) => commit(setRules(script(), [...picked], { setting: 'skip', value: skip })),
    move: (folder) => {
      folded.delete(folder);
      commit(moveRules(script(), [...picked], folder));
    },
    switchAtStart: (active) => commit(setRules(script(), [...picked], { setting: 'active', value: active })),
    replace: (kind) => askToReplace(kind),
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
        reading.row(id, { selected: id === selected, picked: picked.has(id), warnings: warningsOf(id) }),
      folder: (item) => {
        const folder = script().folders[item.at];
        const warned = folder?.rules.filter((rule) => warningsOf(rule.id) > 0).length ?? 0;
        const count = filtering()
          ? formatMessage(list.folderShown, { shown: item.shown, count: item.total })
          : String(item.total);
        return { name: folderName(folder?.label, item.at), count, warned };
      },
      seatChip: (seat) => reading.names.seatChip(seat),
    },
    {
      rule: pickRow,
      folder: toggleFolder,
      pickAll() {
        for (const item of items) if (item.kind === 'rule') picked.add(item.rule);
        render();
      },
      delete: (rule) => askToDelete(picked.size > 0 ? pickedInRunOrder() : rule === null ? [] : [rule]),
    },
  );
  // On a map without rules the card stands under the folders.
  rulesPanel.append(tools.element, countLine.element, ruleList.element, emptyNote);

  const filterPopover = createFilterPopover({
    words: list,
    frame: deps.frame,
    anchor: tools.filters,
    state: () => ({ filters, uses, warningsKnown: warnings !== null }),
    candidates: () => useCandidates(script(), reading.names, words.rules.vocabulary.values),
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
    return warnings?.get(id) ?? 0;
  }
  function filtering(): boolean {
    return isFiltering(query());
  }
  // ---------- drawing ----------
  /** Whether a line of another rule the game plays switches rule `id` on. */
  function switchedOnByOthers(id: RuleId): boolean {
    return index
      .usesOf(id)
      .some((use) => use.where === 'line' && use.op === SWITCH_ON && use.rule !== id && !use.skipped);
  }
  function factsOf(rule: Rule, run: number, users: ReadonlySet<RuleId> | null): RuleFacts {
    return {
      rule,
      number: run + 1,
      warnings: warningsOf(rule.id),
      unused: () => !rule.active && !switchedOnByOthers(rule.id),
      uses: users?.has(rule.id) === true,
      text: () => reading.search(rule),
    };
  }
  function shownRules(current: ListQuery): ReadonlySet<RuleId> {
    const users =
      current.uses === null
        ? null
        : new Set(index.usesOf(current.uses).flatMap((use) => (use.where === 'line' ? [use.rule] : [])));
    return new Set(
      rules()
        .filter((rule, run) => matchesQuery(current, factsOf(rule, run, users)))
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
    setHidden(countLine.element, none);
    bulk.show(picked.size);
    countLine.show(
      narrowed
        ? formatMessage(list.matching, { shown: shown?.size ?? 0, count: all.length })
        : formatMessage(list.summary, {
            rules: counted(list.rules, all.length),
            folders: counted(list.folders, script().folders.length),
          }),
      narrowed ? (filters.size === 0 && uses === null ? 'search' : 'filters') : null,
      picked.size > 0,
    );
    tools.showFilters(filters.size + (uses === null ? 0 : 1));
    filterPopover.redraw();
    drawTabs();
    opened.show(selected);
    const order = rules().map((rule) => rule.id);
    const at = selected === null ? -1 : order.indexOf(selected);
    beside = { before: order[at - 1], after: at < 0 ? undefined : order[at + 1] };
    // A rule opened anew opens at its top.
    if (selected !== scrolledFor) right.scrollTop = 0;
    scrolledFor = selected;
    if (lost) ruleList.focus();
  }
  function paragraph(text: string): HTMLElement {
    const node = element('p', 'editor-note');
    write(node, text);
    return node;
  }
  function showEmpty(): void {
    const kind = model.meta.kind;
    emptyNote.replaceChildren(
      notBuiltCard(list.empty.title, kind === 'skirmish' ? list.empty.skirmish : list.empty.scenario).card,
      paragraph(list.empty.later),
    );
  }
  function drawTabs(): void {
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
    for (const [own, thingTab] of thingTabs) {
      setHidden(thingTab.list, tab !== own);
      setHidden(thingTab.detail, tab !== own);
      thingTab.show(tab === own);
    }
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
  /** A new folder at the end, named „Folder n” after the count of folders it makes. */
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
    ruleList.reveal((item) => item.kind === 'folder' && item.folder === added.folder);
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
        commit(edit);
        deps.toast(fieldCount(list.bulk.replaced, edit.replaced));
      },
      closed: () => {
        dialog = null;
      },
    });
    if (dialog === null) deps.toast(kind === 'seat' ? list.bulk.noSeats : list.bulk.noPlaces);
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
  tools.newFolder.addEventListener('click', addNewFolder);
  countLine.foldAll.addEventListener('click', () => {
    for (const folder of script().folders) folded.add(folder.id);
    render();
  });
  countLine.unfoldAll.addEventListener('click', () => {
    folded.clear();
    render();
  });
  countLine.clearFilters.addEventListener('click', () => {
    clearQuery();
    render();
    revealSelected();
  });
  // Esc on the Reguły tab ends the bulk selection once no popover of the stage takes it; the shell keeps
  // the editor.
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || tab !== 'rules' || event.target === input || picked.size === 0) return;
    if (filterPopover.open || bulk.openPopover() !== undefined) return;
    picked.clear();
    render();
  });

  // The list follows the main map's documents in place, an undo or redo of another stage's step
  // included: the script, and the texts, briefing and meta document its sentences read.
  // The script before the last change and now, which tell what an undo or redo changed.
  let prior = script();
  let latest = prior;
  const unlisten = model.listen((change) => {
    if (change.kind !== 'document' || change.subMap !== null) return;
    if (script() !== latest) {
      prior = latest;
      latest = script();
    }
    render();
  });
  render();

  return {
    element: root,
    head: opened.head,
    showProblems(rows) {
      warnings = rows === null ? null : ruleWarnings(rows);
      opened.showProblems(rows);
      render();
    },
    select(id, line) {
      const rule = RuleId.safeParse(id);
      if (!rule.success || index.rule(rule.data) === undefined) return;
      selectRule(rule.data);
      if (line !== undefined) opened.focusLine(line.list, line.index);
    },
    travelled() {
      const changed = changedRule(prior, latest);
      // The tab open answers first, so a step it changed lands where the author is.
      const order = [...thingTabs].sort(([a], [b]) => Number(b === tab) - Number(a === tab));
      for (const [own, thingTab] of order)
        if (thingTab.travelled(prior, latest, tab === own, changed?.id ?? null)) return;
      if (tab !== 'rules' || changed === null || index.rule(changed.id) === undefined) return;
      if (selected !== changed.id) selectRule(changed.id);
      if (changed.line === null) opened.focusName();
      else opened.focusLine(changed.line.list, changed.line.at);
    },
    openGroup: (id) => groupsTab.open(id),
    openAddon(addon) {
      tab = 'addons';
      drawTabs();
      addons.open(addon);
    },
    openPopover() {
      if (dialog !== null) return dialog;
      for (const [, thingTab] of thingTabs) {
        const open = thingTab.dialog();
        if (open !== null) return open;
      }
      const picker = opened.picker();
      if (picker !== null) return picker;
      if (filterPopover.open) return filterPopover;
      return bulk.openPopover();
    },
    dispose() {
      opened.dispose();
      unlisten();
      addons.dispose();
      for (const [, thingTab] of thingTabs) thingTab.dispose();
      dialog?.close();
      filterPopover.dispose();
      bulk.dispose();
      ruleList.dispose();
    },
  };
}

/** The first rule of `now` that is not the object it was in `before`, and its first line that is not;
 *  a line that went names the line before it. The documents share what an edit left unchanged. */
function changedRule(
  before: ScriptDocument,
  now: ScriptDocument,
): { readonly id: RuleId; readonly line: { readonly list: LineList; readonly at: number } | null } | null {
  const was = new Map(before.folders.flatMap((folder) => folder.rules.map((rule) => [rule.id, rule])));
  for (const rule of now.folders.flatMap((folder) => folder.rules)) {
    const held = was.get(rule.id);
    if (held === rule) continue;
    for (const list of ['conditions', 'actions'] as const) {
      const lines: readonly unknown[] = rule[list];
      const earlier: readonly unknown[] = held?.[list] ?? [];
      const at = lines.findIndex((line, n) => line !== earlier[n]);
      const changed = at >= 0 ? at : lines.length < earlier.length ? lines.length - 1 : -1;
      if (changed >= 0) return { id: rule.id, line: { list, at: changed } };
    }
    return { id: rule.id, line: null };
  }
  return null;
}

/** The warnings of each rule of the main map: the findings of warning rows about it. */
function ruleWarnings(rows: readonly ProblemRow[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.section !== 'warning') continue;
    for (const { subject } of row.findings) {
      if (subject.subMap !== null || subject.thing.kind !== 'id') continue;
      counts.set(subject.thing.id, (counts.get(subject.thing.id) ?? 0) + 1);
    }
  }
  return counts;
}
