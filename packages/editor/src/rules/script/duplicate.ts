import {
  type FolderId,
  GOAL_FIELDS,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  RESULT_FIELDS,
  type Rule,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import { nextId } from '../../model/index.js';
import { ruleStep, type ScriptEdit } from './edit.js';
import { type Referent, replaceReferents } from './references.js';
import { folderAt, inserted, locate, ruleEdit, ruleIds, withFolder } from './rules.js';

/**
 * Copies of `rules` under the next free rule ids after `taken`, in order. A line of a copy that names
 * one of `rules` names that rule's copy, so the copied set runs among itself as the originals do; every
 * other line, the goal text and the settings stay as they are.
 */
function copiesOf(rules: readonly Rule[], taken: readonly RuleId[]): Rule[] {
  let last: RuleId | undefined;
  const copies = rules.map((rule) => {
    last = last === undefined ? nextId('r', taken) : nextId('r', [last]);
    return { rule, id: last };
  });
  const copyOf = new Map<Referent, RuleId>(copies.map(({ rule, id }) => [rule.id, id]));
  const rewire = (referent: Referent) => copyOf.get(referent);
  return copies.map(({ rule, id }) => ({
    ...rule,
    id,
    conditions: rule.conditions.map((line) =>
      line.op === 'raw' ? line : replaceReferents(line, GOAL_FIELDS[line.op], rewire),
    ),
    actions: rule.actions.map((line) =>
      line.op === 'raw' ? line : replaceReferents(line, RESULT_FIELDS[line.op], rewire),
    ),
  }));
}

/** A copy of rule `id` right after it, in its folder. */
export function duplicateRule(script: ScriptDocument, id: RuleId): ScriptEdit & { readonly rule: RuleId } {
  const { folderAt: folder, at, rule } = locate(script, id);
  const [copy] = copiesOf([rule], ruleIds(script));
  if (copy === undefined) throw new Error(`rules: no copy of ${id}`);
  const next = withFolder(script, folder, (holder) => ({
    ...holder,
    rules: inserted(holder.rules, at + 1, copy, MAX_LONG_LIST_ENTRIES),
  }));
  return { ...ruleEdit(script, next, ruleStep('duplicateRule')), rule: copy.id };
}

/** A copy of folder `id` with its name and a copy of each of its rules, right after it. */
export function duplicateFolder(
  script: ScriptDocument,
  id: FolderId,
): ScriptEdit & { readonly folder: FolderId } {
  const at = folderAt(script, id);
  const original = script.folders[at];
  if (original === undefined) throw new Error(`rules: the script has no folder ${id}`);
  const folder = nextId(
    'f',
    script.folders.map((one) => one.id),
  );
  const copy = { ...original, id: folder, rules: copiesOf(original.rules, ruleIds(script)) };
  const folders = inserted(script.folders, at + 1, copy, MAX_LIST_ENTRIES);
  return { ...ruleEdit(script, { ...script, folders }, ruleStep('duplicateFolder')), folder };
}
