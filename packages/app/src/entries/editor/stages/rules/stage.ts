import type { FolderId, Rule, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import type { ProblemRow } from '@open-northland/editor/check';
import type { History } from '@open-northland/editor/history';
import type { MapModel } from '@open-northland/editor/model';
import {
  addFolder,
  addRule,
  commitScriptEdit,
  type DeletedLines,
  deleteRules,
  type ScriptEdit,
  scriptIndex,
} from '@open-northland/editor/rules';
import { element, setHidden, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, messages, pluralForm } from '../../../../i18n/index.js';
import type { Problems } from '../../shell/marks.js';
import { notBuiltCard } from '../../shell/panels.js';
import { createBulkBar } from './bulk.js';
import { moveRulesToFolder, skipRules, switchRulesAtStart } from './bulk-edits.js';
import type { ContentNames } from './content-names.js';
import { type DeleteDialog, openDeleteDialog } from './delete-dialog.js';
import { deletionOf } from './deletion.js';
import { createFilterPopover } from './filters.js';
import { type ListItem, listItems } from './layout.js';
import { createRuleList, type RowPick } from './list.js';
import {
  isFiltering,
  type ListQuery,
  matchesQuery,
  parseSearch,
  type RuleFacts,
  type RuleFilter,
} from './query.js';
import { ruleReading } from './reading.js';
import { createRulesTabs, type RulesTab } from './tabs.js';
import { createCountLine, createRuleToolbar } from './toolbar.js';
import { type UseCandidate, useCandidates } from './uses.js';
import './rules.css';

export interface RulesStageDeps {
  readonly words: EditorMessages;
  /** The open map; null while the editor reads no documents of a map it opens. */
  readonly model: MapModel | null;
  readonly history: History;
  readonly content: ContentNames;
  /** The editor's frame, which a popover keeps inside. */
  readonly frame: () => HTMLElement;
  /** The interface scale of the editor's plane, which a dialog's own plane takes. */
  readonly scale: () => number;
}

/** The Reguły stage. */
export interface RulesStage {
  /** The stage's panel content. */
  readonly element: HTMLElement;
  /** Read the map's problems: a rule's warnings. */
  showProblems(rows: Problems): void;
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
    return { element: body, showProblems: () => {}, openPopover: () => undefined, dispose: () => {} };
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
  const picked = new Set<RuleId>();
  let warnings: ReadonlyMap<string, number> | null = null;
  let dialog: DeleteDialog | null = null;

  const script = (): ScriptDocument => scope.script;
  const rules = (): Rule[] => script().folders.flatMap((folder) => folder.rules);
  const query = (): ListQuery => ({ search: parseSearch(search), filters, uses: uses?.referent ?? null });
  const commit = (edit: ScriptEdit): void => commitScriptEdit(model, history, null, edit);

  // ---------- the left column: tabs, tools, count line, list ----------
  const root = element('div', 'editor-rules');
  const left = element('div', 'editor-rules__left');
  const right = element('div', 'editor-rules__right');
  right.append(notBuiltCard(words.shell.notBuiltTitle, list.openedNotBuilt).card);
  root.append(left, right);

  const tabs = createRulesTabs(list, (next) => {
    tab = next;
    drawTabs();
  });
  const rulesPanel = element('div', 'editor-rules__panel');
  const otherPanel = element('div', 'editor-rules__panel editor-rules__other');
  otherPanel.append(notBuiltCard(words.shell.notBuiltTitle, list.tabNotBuilt).card);
  left.append(tabs.element, rulesPanel, otherPanel);

  const tools = createRuleToolbar(list);
  const bulk = createBulkBar({
    words: list.bulk,
    frame: deps.frame,
    folders: () =>
      script().folders.map((folder, at) => ({ id: folder.id, name: folderName(folder.label, at) })),
    allSkipped: () => [...picked].every((id) => index.rule(id)?.rule.skip === true),
    skip: (skip) => commit(skipRules(script(), pickedInRunOrder(), skip)),
    move: (folder) => {
      folded.delete(folder);
      commit(moveRulesToFolder(script(), pickedInRunOrder(), folder));
    },
    switchAtStart: (active) => commit(switchRulesAtStart(script(), pickedInRunOrder(), active)),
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
      seatColour: (seat) => reading.names.seatColour(seat),
    },
    { rule: pickRow, folder: toggleFolder },
  );
  rulesPanel.append(tools.element, countLine.element, emptyNote, ruleList.element);

  const filterPopover = createFilterPopover({
    words: list,
    frame: deps.frame,
    anchor: tools.filters,
    state: () => ({ filters, uses, warningsKnown: warnings !== null }),
    candidates: () => useCandidates(script(), reading.names, words.rules.vocabulary.values),
    toggle(filter) {
      if (!filters.delete(filter)) filters.add(filter);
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
  function factsOf(rule: Rule, run: number, users: ReadonlySet<RuleId> | null): RuleFacts {
    return {
      rule,
      number: run + 1,
      warnings: warningsOf(rule.id),
      unused: !rule.active && !index.situation(rule.id).switchedOnAgain,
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
    if (selected !== null && index.rule(selected) === undefined) selected = null;
    const current = query();
    const narrowed = isFiltering(current);
    const all = rules();
    const shown = narrowed ? shownRules(current) : null;
    items = listItems(
      script().folders,
      (rule) => shown?.has(rule) ?? true,
      (folder) => !folded.has(folder),
      narrowed,
    );
    ruleList.show(items);
    const none = all.length === 0;
    const missed = !none && narrowed && shown?.size === 0;
    setHidden(emptyNote, !none && !missed);
    setHidden(ruleList.element, none || missed === true);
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
      narrowed,
      picked.size > 0,
    );
    tools.showFilters(filters.size + (uses === null ? 0 : 1));
    filterPopover.redraw();
    drawTabs();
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
    const current = script();
    tabs.update(tab, {
      rules: rules().length,
      places: current.places.length,
      groups: current.groups.length,
      signals: current.tributes.length + current.signals.length,
      addons: null,
    });
    setHidden(rulesPanel, tab !== 'rules');
    setHidden(otherPanel, tab === 'rules');
  }

  // ---------- the author's actions ----------
  function pickRow(rule: RuleId, pick: RowPick): void {
    if (pick === 'select') {
      selected = rule;
      ruleList.redraw();
      return;
    }
    if (pick === 'range' && selected !== null) {
      const order = items.flatMap((item) => (item.kind === 'rule' ? [item.rule] : []));
      const [from, to] = [order.indexOf(selected), order.indexOf(rule)].sort((a, b) => a - b);
      if (from !== undefined && to !== undefined && from >= 0)
        for (const each of order.slice(from, to + 1)) picked.add(each);
      else picked.add(rule);
    } else if (!picked.delete(rule)) picked.add(rule);
    render();
  }
  function toggleFolder(folder: FolderId): void {
    if (filtering()) return;
    if (!folded.delete(folder)) folded.add(folder);
    render();
  }
  function pickedInRunOrder(): RuleId[] {
    return rules()
      .map((rule) => rule.id)
      .filter((each) => picked.has(each));
  }
  /** A new rule after the open one in its folder, else at the end of the last open folder. */
  function addNewRule(): void {
    const current = script();
    const open =
      selected === null
        ? undefined
        : current.folders.find((folder) => folder.rules.some((rule) => rule.id === selected));
    const unfolded = current.folders.filter((each) => !folded.has(each.id));
    const folder = open ?? unfolded.at(-1) ?? current.folders.at(-1);
    if (folder === undefined) return;
    const at =
      open === undefined ? folder.rules.length : folder.rules.findIndex((rule) => rule.id === selected) + 1;
    const edit = addRule(current, { folder: folder.id, at });
    folded.delete(folder.id);
    selected = edit.rule;
    commit(edit);
    ruleList.reveal((item) => item.kind === 'rule' && item.rule === edit.rule);
  }
  function addNewFolder(): void {
    const edit = addFolder(script(), script().folders.length);
    commit(edit);
    ruleList.reveal((item) => item.kind === 'folder' && item.folder === edit.folder);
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
      },
      closed: () => {
        dialog = null;
      },
    });
  }

  const { search: input } = tools;
  input.addEventListener('input', () => {
    search = input.value;
    render();
    const parsed = parseSearch(search);
    if (!parsed.only || parsed.number === null) return;
    const found = rules()[parsed.number - 1];
    if (found === undefined) return;
    selected = found.id;
    ruleList.redraw();
    ruleList.reveal((item) => item.kind === 'rule' && item.rule === found.id);
  });
  // Esc leaves the field (UI.md "Keyboard"); a popover open first takes it in the shell.
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !filterPopover.open) input.blur();
  });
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
    search = '';
    input.value = '';
    filters.clear();
    uses = null;
    render();
  });

  // The list follows the script in place, an undo or redo of another stage's step included.
  const unlisten = model.listen((change) => {
    if (change.kind === 'document' && change.subMap === null && change.document === 'script') render();
  });
  render();

  return {
    element: root,
    showProblems(rows) {
      warnings = rows === null ? null : ruleWarnings(rows);
      render();
    },
    openPopover() {
      if (dialog !== null) return dialog;
      if (filterPopover.open) return filterPopover;
      return bulk.openPopover();
    },
    dispose() {
      unlisten();
      dialog?.close();
      filterPopover.dispose();
      bulk.dispose();
      ruleList.dispose();
    },
  };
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
