import {
  addRuleWith,
  type LinedRuleStep,
  type ListedLine,
  type ScriptEdit,
  type ThingLine,
} from '@open-northland/editor/rules';
import { type FolderId, Label, type ScriptDocument } from '@open-northland/map-format';
import type { EditorMessages } from '../../../i18n/index.js';
import { ruleRefusalText } from '../refusal.js';

export interface LinedRuleDeps {
  readonly words: EditorMessages;
  readonly script: () => ScriptDocument;
  /** The folder a new rule goes into unless the author picks another. */
  readonly folder: () => FolderId | undefined;
  readonly commit: (edit: ScriptEdit) => void;
  readonly toast: (text: string) => void;
  /** Open the rule of `line` on the Reguły tab, the keyboard on that line. */
  readonly openLine: (line: ThingLine) => void;
}

/** A new rule at the end of the folder a new rule goes into, named `label` where a rule can carry it,
 *  holding `line` alone; opened on the Reguły tab with the keyboard on that line. */
export function addLinedRule(
  deps: LinedRuleDeps,
  label: string,
  line: ListedLine,
  step: LinedRuleStep,
): void {
  const current = deps.script();
  const folder = current.folders.find((each) => each.id === deps.folder()) ?? current.folders.at(-1);
  if (folder === undefined) return;
  const named = Label.safeParse(label).success ? label : undefined;
  const edit = addRuleWith(current, { folder: folder.id, at: folder.rules.length }, named, line, step);
  if (edit.rule === null) {
    deps.toast(ruleRefusalText(deps.words, edit.refused ?? 'noFreeId'));
    return;
  }
  deps.commit(edit);
  deps.openLine({ rule: edit.rule, list: line.list, index: 0, skipped: false });
}
