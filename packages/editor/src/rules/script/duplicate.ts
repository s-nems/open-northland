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
import { freeId, type IdRefusal } from '../../model/index.js';
import { ruleStep, type ScriptEdit } from './edit.js';
import { type Referent, replaceReferents } from './references.js';
import { folderAt, inserted, locate, ruleEdit, ruleIds, withFolder } from './rules.js';

/**
 * Copies of `rules` under the next free rule ids after `taken`, in order; null once the rule ids run out
 * before the last copy. A line of a copy that names one of `rules` names that rule's copy, so the copied
 * set runs among itself as the originals do; every other line, the goal text and the settings stay as
 * they are.
 */
function copiesOf(rules: readonly Rule[], taken: readonly RuleId[]): Rule[] | null {
  let last: RuleId | null = null;
  const copies: { readonly rule: Rule; readonly id: RuleId }[] = [];
  for (const rule of rules) {
    last = freeId('r', last === null ? taken : [last]);
    if (last === null) return null;
    copies.push({ rule, id: last });
  }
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

/** A copy of rule `id` right after it, in its folder; refused, the script as it was, once the rule ids
 *  ran out. */
export function duplicateRule(
  script: ScriptDocument,
  id: RuleId,
): ScriptEdit & { readonly rule: RuleId | null; readonly refused: IdRefusal | null } {
  const { folderAt: folder, at, rule } = locate(script, id);
  const step = ruleStep('duplicateRule');
  const copy = copiesOf([rule], ruleIds(script))?.[0];
  if (copy === undefined) return { ...ruleEdit(script, script, step), rule: null, refused: 'noFreeId' };
  const next = withFolder(script, folder, (holder) => ({
    ...holder,
    rules: inserted(holder.rules, at + 1, copy, MAX_LONG_LIST_ENTRIES),
  }));
  return { ...ruleEdit(script, next, step), rule: copy.id, refused: null };
}

/** A copy of folder `id` with its name and a copy of each of its rules, right after it; refused, the
 *  script as it was, once the folder or rule ids ran out. */
export function duplicateFolder(
  script: ScriptDocument,
  id: FolderId,
): ScriptEdit & { readonly folder: FolderId | null; readonly refused: IdRefusal | null } {
  const at = folderAt(script, id);
  const original = script.folders[at];
  if (original === undefined) throw new Error(`rules: the script has no folder ${id}`);
  const step = ruleStep('duplicateFolder');
  const folder = freeId(
    'f',
    script.folders.map((one) => one.id),
  );
  const rules = copiesOf(original.rules, ruleIds(script));
  if (folder === null || rules === null)
    return { ...ruleEdit(script, script, step), folder: null, refused: 'noFreeId' };
  const folders = inserted(script.folders, at + 1, { ...original, id: folder, rules }, MAX_LIST_ENTRIES);
  return { ...ruleEdit(script, { ...script, folders }, step), folder, refused: null };
}
