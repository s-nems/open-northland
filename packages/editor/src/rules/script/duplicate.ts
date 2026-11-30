import {
  type FolderId,
  GOAL_FIELDS,
  type GroupId,
  Label,
  MAX_LIST_ENTRIES,
  MAX_LONG_LIST_ENTRIES,
  RESULT_FIELDS,
  type Rule,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import { freeId, type IdRefusal } from '../../model/index.js';
import { ruleStep, type ScriptEdit } from './edit.js';
import { ownGroups, regroupedPeopleRow } from './people.js';
import { type Referent, replaceReferents } from './references.js';
import { folderAt, inserted, ruleEdit, ruleIds, ruleOf, withRule } from './rules.js';
import { actionRowAt } from './shortcuts.js';
import { addGroup, type ThingRefusal } from './things.js';

/** The name of the copy of a rule named `label`, given the rule names `taken`; undefined keeps `label`. */
export type CopyName = (label: string, taken: ReadonlySet<string>) => string | undefined;

/**
 * Copies of `rules` under the next free rule ids after `taken`, in order; null once the rule ids run out
 * before the last copy. A line of a copy that names one of `rules` names that rule's copy, so the copied
 * set runs among itself as the originals do; every other line, the goal text and the settings stay as
 * they are. A named rule's copy takes the name `name` gives it beside the names in `labels` and the
 * copies before it, or keeps the rule's name where `name` gives none a rule can carry.
 */
function copiesOf(
  rules: readonly Rule[],
  taken: readonly RuleId[],
  name?: { readonly of: CopyName; readonly labels: ReadonlySet<string> },
): Rule[] | null {
  let last: RuleId | null = null;
  const copies: { readonly rule: Rule; readonly id: RuleId }[] = [];
  for (const rule of rules) {
    last = freeId('r', last === null ? taken : [last]);
    if (last === null) return null;
    copies.push({ rule, id: last });
  }
  const copyOf = new Map<Referent, RuleId>(copies.map(({ rule, id }) => [rule.id, id]));
  const rewire = (referent: Referent) => copyOf.get(referent);
  const labels = new Set(name?.labels);
  const labelOf = (label: string | undefined): string | undefined => {
    if (label === undefined || name === undefined) return label;
    const named = name.of(label, labels);
    if (named === undefined || !Label.safeParse(named).success) return label;
    labels.add(named);
    return named;
  };
  return copies.map(({ rule, id }) => ({
    ...rule,
    id,
    ...(rule.label === undefined ? {} : { label: labelOf(rule.label) }),
    conditions: rule.conditions.map((line) =>
      line.op === 'raw' ? line : replaceReferents(line, GOAL_FIELDS[line.op], rewire),
    ),
    actions: rule.actions.map((line) =>
      line.op === 'raw' ? line : replaceReferents(line, RESULT_FIELDS[line.op], rewire),
    ),
  }));
}

/** A rule copied, and its copy. */
export interface RuleCopy {
  readonly source: RuleId;
  readonly copy: RuleId;
}

/**
 * Copies of rules `ids`, each folder's right after the last of them in that folder, in run order, named
 * by `name`; refused, the script as it was, once the rule ids ran out. One undo step.
 */
export function duplicateRules(
  script: ScriptDocument,
  ids: readonly RuleId[],
  name?: CopyName,
): ScriptEdit & { readonly copies: readonly RuleCopy[]; readonly refused: IdRefusal | null } {
  const wanted = new Set(ids);
  const sources = script.folders.flatMap((folder) => folder.rules.filter((rule) => wanted.has(rule.id)));
  if (sources.length !== wanted.size) throw new Error('rules: the script lacks a rule to copy');
  const step =
    sources.length === 1 ? ruleStep('duplicateRule') : ruleStep('duplicateRules', { count: sources.length });
  const labels = new Set(
    script.folders.flatMap((folder) => folder.rules.flatMap((rule) => rule.label ?? [])),
  );
  const copies = copiesOf(sources, ruleIds(script), name === undefined ? undefined : { of: name, labels });
  if (copies === null) return { ...ruleEdit(script, script, step), copies: [], refused: 'noFreeId' };
  const pairs = sources.flatMap((rule, at) => {
    const copy = copies[at];
    return copy === undefined ? [] : [{ source: rule.id, copy }];
  });
  const copyOf = new Map(pairs.map(({ source, copy }) => [source, copy]));
  const folders = script.folders.map((folder) => {
    const made = folder.rules.flatMap((rule) => copyOf.get(rule.id) ?? []);
    if (made.length === 0) return folder;
    if (folder.rules.length + made.length > MAX_LONG_LIST_ENTRIES)
      throw new RangeError(`rules: a folder holds at most ${MAX_LONG_LIST_ENTRIES} rules`);
    const after = folder.rules.reduce((found, rule, at) => (wanted.has(rule.id) ? at + 1 : found), 0);
    return { ...folder, rules: [...folder.rules.slice(0, after), ...made, ...folder.rules.slice(after)] };
  });
  return {
    ...ruleEdit(script, { ...script, folders }, step),
    copies: pairs.map(({ source, copy }) => ({ source, copy: copy.id })),
    refused: null,
  };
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

/** Why a line has no copy: in a repeating rule a `TimeGone` paces it as its interval or its pause, and
 *  a second one would change which of them paces it; the author changes the time instead. */
export type LineCopyRefusal = 'oneInterval';

type LineList = 'conditions' | 'actions';
const COPIED = { conditions: 'duplicateCondition', actions: 'duplicateAction' } as const;

/** Why line `index` of `list` in `rule` has no copy, or null where it may have one. */
export function lineCopyRefused(rule: Rule, list: LineList, index: number): LineCopyRefusal | null {
  if (list === 'actions') return null;
  return rule.repeat === true && rule.conditions[index]?.op === 'TimeGone' ? 'oneInterval' : null;
}

/** A copied line, where its copy starts, the group a copy of people joined, or why the script stayed
 *  as it was. */
export type LineCopy = ScriptEdit & {
  readonly at: number;
  readonly group: GroupId | null;
  readonly refused: LineCopyRefusal | ThingRefusal | null;
};

/**
 * A copy of line `index` of `list` in rule `id` right below it, with the same values, as one step. An
 * action copies its whole row: a shortcut's two lines, or a line that gives people with its equipment,
 * whose copy joins a new group named `label`, so its goods reach the copy's people alone and stay its
 * equipment.
 */
export function duplicateLine(
  script: ScriptDocument,
  id: RuleId,
  list: LineList,
  index: number,
  label: string,
): LineCopy {
  const rule = ruleOf(script, id);
  const step = ruleStep(COPIED[list]);
  const refuse = (refused: LineCopyRefusal | ThingRefusal): LineCopy => ({
    ...ruleEdit(script, script, step),
    at: index,
    group: null,
    refused,
  });
  if (list === 'conditions') {
    const line = rule.conditions[index];
    if (line === undefined) throw new RangeError(`rules: no condition ${index} in ${id}`);
    const refused = lineCopyRefused(rule, list, index);
    if (refused !== null) return refuse(refused);
    if (rule.conditions.length >= MAX_LIST_ENTRIES) return refuse('listFull');
    const conditions = inserted(rule.conditions, index + 1, line, MAX_LIST_ENTRIES);
    const next = withRule(script, id, () => ({ ...rule, conditions }));
    return { ...ruleEdit(script, next, step), at: index + 1, group: null, refused: null };
  }
  const own = ownGroups(script);
  const { count, equips } = actionRowAt(rule.actions, index, own);
  const regrouped = equips > 0 ? addGroup(script, 'people', label) : null;
  if (regrouped !== null && regrouped.id === null) return refuse(regrouped.refused ?? 'noFreeId');
  const group = regrouped?.id ?? null;
  const copied =
    group === null ? rule.actions.slice(index, index + count) : regroupedPeopleRow(rule, index, own, group);
  if (rule.actions.length + copied.length > MAX_LIST_ENTRIES) return refuse('listFull');
  const at = index + count;
  const actions = [...rule.actions.slice(0, at), ...copied, ...rule.actions.slice(at)];
  const next = withRule(regrouped?.script ?? script, id, () => ({ ...rule, actions }));
  return { ...ruleEdit(script, next, step), at, group, refused: null };
}
