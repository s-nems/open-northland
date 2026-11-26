import {
  GOAL_FIELDS,
  type GoalLine,
  type LineField,
  RESULT_FIELDS,
  type ResultLine,
  type RuleId,
  type ScriptDocument,
  type StringsDocument,
  storedIn,
} from '@open-northland/data/map-format';
import type { ScopeDocuments } from '@open-northland/editor/model';
import type { ScriptEdit, ScriptIndex } from '@open-northland/editor/rules';
import { GOAL_KEY, VISIBLE_KEY } from './opened/about.js';
import { STATE_KEYS, type StateKey } from './opened/head.js';
import type { LineList } from './opened/lines.js';

/** The main map's documents a rule reads, as they stood at one moment. */
export type RuleDocuments = Pick<ScopeDocuments, 'script' | 'strings'>;

/** Where the keyboard goes in a rule an undo or redo changed, the control that changed: a line of it,
 *  on the field of it that changed where one did, a control of the state row or of „Cele misji” by its
 *  focus key, or, with null, its name. */
export type RuleFocus =
  | { readonly list: LineList; readonly at: number; readonly field: string | null }
  | typeof GOAL_KEY
  | typeof VISIBLE_KEY
  | StateKey;

/** The rule an undo or redo changed and where in it. */
export interface RuleChange {
  readonly id: RuleId;
  readonly focus: RuleFocus | null;
}

/** The bulk selections edits of the rule list were made with, which an undo or redo of such an edit
 *  brings back in place of opening a rule. */
export function createBulkSteps() {
  const made = new WeakMap<
    ScriptDocument,
    { readonly base: ScriptDocument; readonly picks: readonly RuleId[] }
  >();
  return {
    /** Edit `edit` was made over the bulk selection `picks`. */
    made(edit: ScriptEdit, picks: readonly RuleId[]): void {
      made.set(edit.script, { base: edit.base, picks });
    },
    /** The selection of the bulk edit the step from `before` to `now` undid or redid, or null. */
    picks(before: ScriptDocument, now: ScriptDocument): readonly RuleId[] | null {
      const undone = made.get(before);
      if (undone?.base === now) return undone.picks;
      const redone = made.get(now);
      return redone?.base === before ? redone.picks : null;
    },
  };
}

/** What a step changed between `before` and the documents in place: the first rule whose object
 *  changed, else the first rule that names a text whose record changed. */
export function changedByStep(
  before: RuleDocuments,
  scope: RuleDocuments,
  index: ScriptIndex,
  writtenFrom: (text: string) => RuleId | undefined,
): RuleChange | null {
  return (
    changedRule(before.script, scope.script) ?? changedText(before.strings, scope.strings, index, writtenFrom)
  );
}

/** The first rule of `now` that is not the object it was in `before`, and where: its first line that
 *  is not, a line that went naming the line before it, else the objective's text or switch, else none.
 *  The documents share what an edit left unchanged. */
function changedRule(before: ScriptDocument, now: ScriptDocument): RuleChange | null {
  const was = new Map(before.folders.flatMap((folder) => folder.rules.map((rule) => [rule.id, rule])));
  for (const rule of now.folders.flatMap((folder) => folder.rules)) {
    const held = was.get(rule.id);
    if (held === rule) continue;
    for (const list of ['conditions', 'actions'] as const) {
      const lines: readonly (GoalLine | ResultLine)[] = rule[list];
      const earlier: readonly (GoalLine | ResultLine)[] = held?.[list] ?? [];
      const at = lines.findIndex((line, n) => line !== earlier[n]);
      const changed = at >= 0 ? at : lines.length < earlier.length ? lines.length - 1 : -1;
      if (changed >= 0) {
        const field = at >= 0 ? changedField(earlier[at], lines[at], list) : null;
        return { id: rule.id, focus: { list, at: changed, field } };
      }
    }
    if (held === undefined) return { id: rule.id, focus: null };
    if (held.goalText !== rule.goalText) return { id: rule.id, focus: GOAL_KEY };
    if (held.visible !== rule.visible) return { id: rule.id, focus: VISIBLE_KEY };
    if (held.active !== rule.active) return { id: rule.id, focus: STATE_KEYS.active };
    if (held.skip !== rule.skip) return { id: rule.id, focus: STATE_KEYS.skip };
    if (held.repeat !== rule.repeat)
      return { id: rule.id, focus: rule.repeat === true ? STATE_KEYS.repeat : STATE_KEYS.once };
    if (held.require !== rule.require) return { id: rule.id, focus: STATE_KEYS.require };
    return { id: rule.id, focus: null };
  }
  return null;
}

/** The first field line `now` holds otherwise than `was` did, two lines of one opcode in `list`; null
 *  for a line it made or for lines of two opcodes. */
function changedField(
  was: GoalLine | ResultLine | undefined,
  now: GoalLine | ResultLine | undefined,
  list: LineList,
): string | null {
  if (was === undefined || now === undefined || was.op !== now.op || now.op === 'raw') return null;
  const fields: readonly LineField[] =
    list === 'conditions'
      ? (GOAL_FIELDS[now.op as keyof typeof GOAL_FIELDS] ?? [])
      : (RESULT_FIELDS[now.op as keyof typeof RESULT_FIELDS] ?? []);
  const field = fields.find(
    ({ name }) => JSON.stringify(storedIn(was, name)) !== JSON.stringify(storedIn(now, name)),
  );
  return field?.name ?? null;
}

/** The first rule that names a text whose record is not the object it was, or went, at the line or
 *  the objective that names it: the rule the text was last written from while that rule still names it,
 *  else the first in run order. */
function changedText(
  before: StringsDocument,
  now: StringsDocument,
  index: ScriptIndex,
  writtenFrom: (text: string) => RuleId | undefined,
): RuleChange | null {
  const was = new Map<string, unknown>(Object.entries(before.texts));
  const is = new Map<string, unknown>(Object.entries(now.texts));
  for (const id of new Set([...was.keys(), ...is.keys()])) {
    if (was.get(id) === is.get(id)) continue;
    const from = writtenFrom(id);
    const uses = index.usesOf(id);
    for (const use of [...uses.filter((each) => 'rule' in each && each.rule === from), ...uses]) {
      if (use.where === 'line')
        return { id: use.rule, focus: { list: use.list, at: use.index, field: null } };
      if (use.where === 'goalText') return { id: use.rule, focus: GOAL_KEY };
    }
  }
  return null;
}
