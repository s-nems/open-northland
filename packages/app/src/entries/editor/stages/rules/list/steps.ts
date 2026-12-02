import type { Folder, FolderId, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import {
  addFolder,
  addRule,
  duplicateRules,
  lineTransferRefused,
  moveLineToRule,
  moveRules,
  outOfPlay,
  pausedLast,
  type ScriptEdit,
  type ScriptIndex,
  setFolderLabel,
} from '@open-northland/editor/rules';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, type PluralForms, pluralForm } from '../../../../../i18n/index.js';
import type { ToastActions } from '../../../shell/toast.js';
import { copyName } from '../copy-name.js';
import type { FolderActions } from '../folders.js';
import type { LineDropView } from '../moving/line-drops.js';
import { type DropPlace, moveEdit } from '../moving/place.js';
import type { CarriedLine } from '../opened/editor.js';
import type { RuleList } from './list.js';
import type { RuleSelection } from './selection.js';

export interface RuleStepsDeps {
  readonly words: EditorMessages;
  readonly script: () => ScriptDocument;
  readonly index: ScriptIndex;
  readonly selection: RuleSelection;
  /** The folders the author folded; a step unfolds the folder of a rule it shows. */
  readonly folded: Set<FolderId>;
  readonly folders: FolderActions;
  readonly commit: (edit: ScriptEdit) => void;
  /** Commit an edit of the bulk selection, which an undo or redo of it selects again. */
  readonly commitBulk: (edit: ScriptEdit) => void;
  /** Keep that `edit` was made over the bulk selection `picks`, which an undo or redo of it selects
   *  again. */
  readonly madeOver: (edit: ScriptEdit, picks: readonly RuleId[]) => void;
  readonly toast: (text: string, actions?: ToastActions) => void;
  /** Undo the last step, as a toast's „Cofnij” does. */
  readonly undo: () => void;
  /** The search and every filter off. */
  readonly clearQuery: () => void;
  /** Whether the search or a filter hides one of rules `ids`. */
  readonly hides: (ids: readonly RuleId[]) => boolean;
  /** Draw the stage again. */
  readonly changed: () => void;
  readonly list: Pick<RuleList, 'reveal' | 'rename'>;
  /** Put the keyboard on the open rule's name. */
  readonly focusName: () => void;
}

/** The steps the author takes on the rule list's rules and folders, each one undo step. */
export interface RuleSteps {
  /** The folder a new rule goes into: the open rule's, else the last open folder, else the last. */
  openFolder(): Folder | undefined;
  /** A new rule after the open one in its folder, else at the end of the last open folder. */
  addRule(): void;
  /** A new folder at the end, named „Folder n” after the count of folders it makes, its name in a field. */
  addFolder(): void;
  /** Copies of rules `ids` below them: one rule's copy opens with its name ready to type over, a
   *  selection's copies become the selection. A toast says what came, with „Cofnij”, and warns of a copy
   *  off at the start that nothing switches on, though its rule is switched on. */
  duplicate(ids: readonly RuleId[]): void;
  /** Rules `ids` moved to `place`, their folder unfolded and rule `shown` in view. A move into another
   *  folder says the numbers it gave, as „Przenieś do folderu” does. */
  move(ids: readonly RuleId[], place: DropPlace, shown: RuleId | undefined): void;
  /** „Przenieś do folderu”: the bulk selection moved to folder `folder`, the first of it in view. */
  moveToFolder(folder: FolderId): void;
  /** Where line `line` lands on rule `id`, or why it does not. */
  lineDrop(line: CarriedLine, id: RuleId): LineDropView;
  /** Line `line` of the opened rule moved to rule `id`, which takes it. */
  takeLine(line: CarriedLine, id: RuleId): void;
}

export function createRuleSteps(deps: RuleStepsDeps): RuleSteps {
  const { words, script, index, selection, folded, folders, commit } = deps;
  const list = words.rules.list;
  const { picked } = selection;
  const fieldCount = (forms: PluralForms, count: number): string =>
    formatMessage(pluralForm(count, forms, bcp47Tag()), { count });
  const runOrder = (): RuleId[] => script().folders.flatMap((folder) => folder.rules.map((rule) => rule.id));
  const reveal = (id: RuleId | undefined): void =>
    deps.list.reveal((item) => item.kind === 'rule' && item.rule === id);

  function openFolder(): Folder | undefined {
    const { folders: all } = script();
    const selected = selection.open();
    const open =
      selected === null ? undefined : all.find((folder) => folder.rules.some((rule) => rule.id === selected));
    return open ?? all.filter((each) => !folded.has(each.id)).at(-1) ?? all.at(-1);
  }
  /** „#12”: rule `id`'s number in run order. */
  function runNumber(id: RuleId): string {
    return formatMessage(list.number, { number: (index.rule(id)?.run ?? 0) + 1 });
  }
  /** „#12 Fala”: rule `id`'s number in run order and its name. */
  function ruleTitle(id: RuleId): string {
    const label = index.rule(id)?.rule.label;
    return label === undefined ? runNumber(id) : `${runNumber(id)} ${label}`;
  }
  function move(ids: readonly RuleId[], place: DropPlace, shown: RuleId | undefined): void {
    const edit = moveEdit(script(), ids, place);
    if (edit === null) return;
    const before = folders.numbers(ids);
    const target = script().folders.find((folder) => folder.id === place.folder);
    const crossed = ids.some((id) => target?.rules.some((rule) => rule.id === id) !== true);
    folded.delete(place.folder);
    if (ids.every((id) => picked.has(id))) deps.commitBulk(edit);
    else commit(edit);
    if (crossed) folders.moved(ids, before);
    reveal(shown);
  }

  return {
    openFolder,
    addRule() {
      const current = script();
      const folder = openFolder();
      if (folder === undefined) return;
      const after = folder.rules.findIndex((rule) => rule.id === selection.open());
      const at = after < 0 ? folder.rules.length : after + 1;
      const edit = addRule(current, { folder: folder.id, at });
      if (edit.rule === null) {
        deps.toast(words.shell.noFreeId);
        return;
      }
      // What a search or a filter would hide shows.
      deps.clearQuery();
      folded.delete(folder.id);
      selection.only(edit.rule);
      commit(edit);
      reveal(edit.rule);
      deps.focusName();
    },
    addFolder() {
      const current = script();
      const added = addFolder(current, current.folders.length);
      if (added.folder === null) {
        deps.toast(words.shell.noFreeId);
        return;
      }
      const label = formatMessage(list.folderName, { number: current.folders.length + 1 });
      const named = setFolderLabel(added.script, added.folder, label);
      deps.clearQuery();
      commit({ ...named, base: added.base, step: added.step });
      // The new folder's name takes the keyboard, typed over.
      deps.list.rename(added.folder);
    },
    duplicate(ids) {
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
      if (one) selection.copied(first.copy, first.source);
      else {
        for (const { copy } of edit.copies) picked.add(copy);
        deps.madeOver(edit, ids);
      }
      commit(edit);
      // A search or a filter that hides a copy lets go.
      if (deps.hides(edit.copies.map(({ copy }) => copy))) {
        deps.clearQuery();
        deps.changed();
      }
      reveal(first.copy);
      if (one) deps.focusName();
      const said = one
        ? formatMessage(list.duplicated, { copy: runNumber(first.copy), source: runNumber(first.source) })
        : fieldCount(list.duplicatedMany, edit.copies.length);
      const off = edit.copies.filter(({ source, copy }) => {
        const made = index.rule(copy)?.rule;
        const from = index.rule(source)?.rule;
        return made !== undefined && from !== undefined && outOfPlay(index, made) && !outOfPlay(index, from);
      }).length;
      deps.toast(off === 0 ? said : `${said} ${fieldCount(list.copiesOff, off)}`, {
        label: words.shell.undo,
        run: deps.undo,
      });
    },
    move,
    moveToFolder(folder) {
      folded.delete(folder);
      const moved = selection.inOrder(runOrder());
      const before = folders.numbers(moved);
      deps.commitBulk(moveRules(script(), moved, folder));
      folders.moved(moved, before);
      const [first] = moved;
      reveal(first);
    },
    lineDrop(line, id) {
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
    },
    takeLine(line, id) {
      const edit = moveLineToRule(script(), line.rule, line.list, line.index, id);
      if (edit.refused !== null) return;
      // The opened rule stays open: the author is sorting its lines out.
      commit(edit);
      deps.toast(formatMessage(list.lineMoved[line.list], { rule: ruleTitle(id) }), {
        label: words.shell.undo,
        run: deps.undo,
      });
    },
  };
}
