import {
  type CounterRef,
  type Folder,
  type FolderId,
  Label,
  MAX_LIST_ENTRIES,
  MAX_SCRIPT_RULES,
  type Rule,
  type RuleId,
  type ScriptDocument,
  scriptRuleCount,
  type TextId,
} from '@open-northland/map-format';
import { type CatalogueText, type EditorDocument, freeId, type IdRefusal } from '../../model/index.js';
import { type EditorScriptEdit, type RuleStep, ruleStep, type ScriptEdit } from './edit.js';

/** A place among the rules: a folder and the position in it. */
export interface RulePlace {
  readonly folder: FolderId;
  readonly at: number;
}

/** A setting of a rule's header or state row and its new value; `undefined` leaves it out. How many
 *  conditions must hold changes through `setRequire`, which minds the pause. */
export type RuleSetting =
  | { readonly setting: 'label'; readonly value: string | undefined }
  | { readonly setting: 'active' | 'visible' | 'skip'; readonly value: boolean }
  | { readonly setting: 'objective'; readonly value: TextId | undefined }
  /** The counter the goal text's first `%d` prints. */
  | { readonly setting: 'objectiveCounter'; readonly value: CounterRef | undefined }
  /** The seconds from the rule's switch on whose time left the goal text's first `%t` prints. */
  | { readonly setting: 'objectiveCountdown'; readonly value: number | undefined }
  /** The one seat whose mission objectives list the rule, a rule's own seat in a rule for each seat;
   *  `undefined` for every seat. */
  | { readonly setting: 'objectiveSeat'; readonly value: Rule['objectiveSeat'] };

/** A rule with nothing in it yet. Editor design values: it is on at start and
 *  fires once, when all of its conditions hold. */
function newRule(id: RuleId): Rule {
  return { id, active: true, require: 'all', conditions: [], actions: [] };
}

/** The rules' edits all touch the rules part of the model. */
const RULES_PART = ['rules'] as const;

/** An edit of the rules alone, from `base` to `script`. */
export function ruleEdit(base: ScriptDocument, script: ScriptDocument, step: CatalogueText): ScriptEdit {
  return { base, script, step, parts: RULES_PART };
}

/** Rule `id`, its folder and where in it the rule stands. */
function locate(script: ScriptDocument, id: RuleId) {
  for (const [folderAt, folder] of script.folders.entries()) {
    const at = folder.rules.findIndex((rule) => rule.id === id);
    const rule = folder.rules[at];
    if (rule !== undefined) return { folderAt, at, rule };
  }
  throw new Error(`rules: the script has no rule ${id}`);
}

export function folderAt(script: ScriptDocument, id: FolderId): number {
  const at = script.folders.findIndex((folder) => folder.id === id);
  if (at < 0) throw new Error(`rules: the script has no folder ${id}`);
  return at;
}

/** `list` with `item` in place of the entry at `at`. */
export function replaced<Item>(list: readonly Item[], at: number, item: Item): Item[] {
  return list.map((entry, index) => (index === at ? item : entry));
}

/** `list` with `item` inserted at `at`; refuses a position outside the list or a list at `max`. */
export function inserted<Item>(list: readonly Item[], at: number, item: Item, max: number): Item[] {
  if (!Number.isInteger(at) || at < 0 || at > list.length) {
    throw new RangeError(`rules: no position ${at} in a list of ${list.length}`);
  }
  if (list.length >= max) throw new RangeError(`rules: a list holds at most ${max} entries`);
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/** `list` without the entry at `at`. */
export const removedAt = <Item>(list: readonly Item[], at: number): Item[] =>
  list.filter((_, index) => index !== at);

/** `list` with each item changed by `change`, or left out where it answers null; the same list when
 *  no item changed. */
export function rewritten<Item>(list: Item[], change: (item: Item, at: number) => Item | null): Item[] {
  let changed = false;
  const next: Item[] = [];
  for (const [at, item] of list.entries()) {
    const after = change(item, at);
    if (after !== item) changed = true;
    if (after !== null) next.push(after);
  }
  return changed ? next : list;
}

/** `script` with folder `at` changed by `change`; the same script when it returns the same folder. */
function withFolder(script: ScriptDocument, at: number, change: (folder: Folder) => Folder): ScriptDocument {
  const folder = script.folders[at];
  if (folder === undefined) throw new Error(`rules: the script has no folder at ${at}`);
  const next = change(folder);
  return next === folder ? script : { ...script, folders: replaced(script.folders, at, next) };
}

/** `script` with rule `id` changed by `change`; the same script when it returns the same rule. */
export function withRule(script: ScriptDocument, id: RuleId, change: (rule: Rule) => Rule): ScriptDocument {
  const { folderAt: folder, at, rule } = locate(script, id);
  const next = change(rule);
  if (next === rule) return script;
  return withFolder(script, folder, (holder) => ({ ...holder, rules: replaced(holder.rules, at, next) }));
}

export const ruleOf = (script: ScriptDocument, id: RuleId): Rule => locate(script, id).rule;

/** Why „reguła … już zadziałała” holds for `rule` from the start, before it ever fires: the game reads
 *  that condition as the rule's verdict over its last check, and a rule never checked has every
 *  condition unmet, which a rule without conditions, a rule waiting for none of its conditions and a
 *  rule the game plays empty all pass. Null for a rule the condition waits for. */
export function doneAtStart(rule: Rule): 'skipped' | 'noConditions' | 'noneOf' | null {
  if (rule.skip === true) return 'skipped';
  if (rule.require === 'none') return 'noneOf';
  return rule.conditions.length === 0 && rule.require !== 'any' ? 'noConditions' : null;
}

/** The id of every rule of `script`, in run order. */
export const ruleIds = (script: ScriptDocument): RuleId[] =>
  script.folders.flatMap((folder) => folder.rules.map((rule) => rule.id));

/** `script` with each of rules `ids` changed by `change`, in one pass; the same script when every
 *  answer is the rule it was given. Throws when the script lacks one of them. */
export function withRules(
  script: ScriptDocument,
  ids: readonly RuleId[],
  change: (rule: Rule) => Rule,
): ScriptDocument {
  const chosen: ReadonlySet<RuleId> = new Set(ids);
  let found = 0;
  const folders = script.folders.map((folder) => {
    const rules = folder.rules.map((rule) => {
      if (!chosen.has(rule.id)) return rule;
      found += 1;
      return change(rule);
    });
    return rules.every((rule, at) => rule === folder.rules[at]) ? folder : { ...folder, rules };
  });
  if (found !== chosen.size) throw new Error(`rules: the script lacks a rule of ${ids.join(', ')}`);
  return folders.every((folder, at) => folder === script.folders[at]) ? script : { ...script, folders };
}

/** Why a new rule is not written: no rule id is left, or the script holds as many rules as the format
 *  takes, all its folders together. */
export type RuleRefusal = IdRefusal | 'listFull';

/** Whether `script` has room for `count` more rules, all its folders together. */
export function roomForRules(script: ScriptDocument, count: number): boolean {
  return scriptRuleCount(script) + count <= MAX_SCRIPT_RULES;
}

/** A new rule at `place`, with the next free rule id; refused, the script as it was, once the rule ids
 *  ran out. */
export function addRule(
  script: ScriptDocument,
  place: RulePlace,
): ScriptEdit & { readonly rule: RuleId | null; readonly refused: RuleRefusal | null } {
  if (!roomForRules(script, 1))
    return { ...ruleEdit(script, script, ruleStep('newRule')), rule: null, refused: 'listFull' };
  const rule = freeId('r', ruleIds(script));
  if (rule === null) return { ...ruleEdit(script, script, ruleStep('newRule')), rule, refused: 'noFreeId' };
  const next = withFolder(script, folderAt(script, place.folder), (folder) => ({
    ...folder,
    rules: inserted(folder.rules, place.at, newRule(rule), MAX_SCRIPT_RULES),
  }));
  return { ...ruleEdit(script, next, ruleStep('newRule')), rule, refused: null };
}

/** Rule `id` taken out of its folder and put at `to`, the position counted without it. */
export function moveRule(script: ScriptDocument, id: RuleId, to: RulePlace): ScriptEdit {
  const step = ruleStep('moveRule');
  const { folderAt: from, at, rule } = locate(script, id);
  const target = folderAt(script, to.folder);
  if (from === target && at === to.at) return ruleEdit(script, script, step);
  const taken = withFolder(script, from, (folder) => ({
    ...folder,
    rules: removedAt(folder.rules, at),
  }));
  const next = withFolder(taken, target, (folder) => ({
    ...folder,
    rules: inserted(folder.rules, to.at, rule, MAX_SCRIPT_RULES),
  }));
  return ruleEdit(script, next, step);
}

/** The undo step of each setting, by what it set: a switch names the way it went. */
function settingStep(change: RuleSetting): RuleStep {
  switch (change.setting) {
    case 'label':
    case 'objective':
    case 'objectiveCounter':
    case 'objectiveCountdown':
    case 'objectiveSeat':
      return change.setting;
    case 'active':
      return change.value ? 'switchOn' : 'switchOff';
    case 'visible':
      return change.value ? 'showGoal' : 'hideGoal';
    case 'skip':
      return change.value ? 'skip' : 'restore';
  }
}

/** Rule `id` with one setting changed. */
export function setRule(script: ScriptDocument, id: RuleId, change: RuleSetting): ScriptEdit {
  const next = withRule(script, id, (rule) => withSetting(rule, change));
  return ruleEdit(script, next, ruleStep(settingStep(change)));
}

/** `rule` with one setting changed. An empty name and a flag that is off leave their field out. */
export function withSetting(rule: Rule, change: RuleSetting): Rule {
  switch (change.setting) {
    case 'label':
      return withField(rule, 'label', storedLabel(change.value));
    case 'skip':
    case 'active':
    case 'visible':
      return withField(rule, change.setting, change.value ? true : undefined);
    case 'objective':
      return withField(rule, 'objective', change.value);
    case 'objectiveCounter':
      return withField(rule, 'objectiveCounter', change.value);
    case 'objectiveSeat':
      return withField(rule, 'objectiveSeat', change.value);
    case 'objectiveCountdown':
      if (rule.objectiveCountdown?.seconds === change.value) return rule;
      return withField(
        rule,
        'objectiveCountdown',
        change.value === undefined ? undefined : { seconds: change.value },
      );
  }
}

/** `rule` with `key` holding `value`, or without `key` for undefined; the same rule when it holds it. */
function withField<Key extends keyof Rule>(rule: Rule, key: Key, value: Rule[Key] | undefined): Rule {
  if (rule[key] === value) return rule;
  const { [key]: _, ...rest } = rule;
  // Only an optional field is ever left out, and `value` is of the field's own type.
  return (value === undefined ? rest : { ...rest, [key]: value }) as Rule;
}

/** A name as a rule or folder stores it: an empty one is no name, a longer one than a label holds is
 *  refused. */
export function storedLabel(label: string | undefined): string | undefined {
  if (label === undefined || label === '') return undefined;
  if (!Label.safeParse(label).success) throw new RangeError('rules: the name is longer than a name may be');
  return label;
}

/** A new empty folder at `at` among the folders, with the next free folder id; refused, the script as
 *  it was, once the folder ids ran out. */
export function addFolder(
  script: ScriptDocument,
  at: number,
): ScriptEdit & { readonly folder: FolderId | null; readonly refused: IdRefusal | null } {
  const folder = freeId(
    'f',
    script.folders.map((one) => one.id),
  );
  const step = ruleStep('newFolder');
  if (folder === null) return { ...ruleEdit(script, script, step), folder, refused: 'noFreeId' };
  const folders = inserted(script.folders, at, { id: folder, rules: [] }, MAX_LIST_ENTRIES);
  return { ...ruleEdit(script, { ...script, folders }, step), folder, refused: null };
}

/**
 * The script without folder `id`, its rules joined to the end of the folder before it, or to the start
 * of the folder after it for the first folder, so no rule moves in the run order and none changes its
 * number. The only folder of a script stays, since a script holds at least one. A folder the ending
 * was written into leaves the editor's ending without a folder, so no later folder of that id passes
 * for it: its rules stay as the author's own.
 */
export function removeFolder(editor: EditorDocument, script: ScriptDocument, id: FolderId): EditorScriptEdit {
  const at = folderAt(script, id);
  const removed = script.folders[at];
  const into = at > 0 ? at - 1 : at + 1;
  const neighbour = script.folders[into];
  if (removed === undefined || neighbour === undefined) {
    throw new RangeError(`rules: folder ${id} is the script's only folder`);
  }
  const rules = at > 0 ? [...neighbour.rules, ...removed.rules] : [...removed.rules, ...neighbour.rules];
  const folders = script.folders.flatMap((folder, index) =>
    index === at ? [] : index === into ? [{ ...folder, rules }] : [folder],
  );
  const { folder: written, ...ending } = editor.ending;
  // The ending names a folder of the main map's script; a sub-map's folder of the same id is another.
  const next = written === id && script.header.subMap === undefined ? { ...editor, ending } : editor;
  return {
    ...ruleEdit(script, { ...script, folders }, ruleStep('removeFolder')),
    baseEditor: editor,
    editor: next,
  };
}

/** Folder `id` named `label`; an empty or undefined label leaves it unnamed. */
export function setFolderLabel(script: ScriptDocument, id: FolderId, label: string | undefined): ScriptEdit {
  const stored = storedLabel(label);
  const next = withFolder(script, folderAt(script, id), (folder) => {
    if (folder.label === stored) return folder;
    const { label: _, ...rest } = folder;
    return stored === undefined ? rest : { ...rest, label: stored };
  });
  return ruleEdit(script, next, ruleStep('folderLabel'));
}
