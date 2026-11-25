import {
  GOAL_FIELDS,
  GoalLine,
  holdsTime,
  type LineField,
  MAX_LIST_ENTRIES,
  RESULT_FIELDS,
  ResultLine,
  type Rule,
  type RuleId,
  type ScriptDocument,
  type TypedGoal,
  type TypedResult,
} from '@open-northland/data/map-format';
import {
  GOAL_ROWS,
  type GoalOp,
  type Neutral,
  RESULT_ROWS,
  type ResultOp,
  type RuleCategory,
  SEAT_TRIBE,
} from '../catalogue.js';
import { ruleStep, type ScriptEdit } from './edit.js';
import { isTime, type Paced, type PacedEdit, pacedEdit, pausable, repeatTimes, withPause } from './repeat.js';
import { inserted, removedAt, ruleEdit, ruleOf, withRule } from './rules.js';

/** A catalogue row of any opcode, as far as its neutral values go. */
interface Neutrals {
  readonly category: RuleCategory;
  readonly optional?: Readonly<Record<string, Neutral>>;
}
const goalRows: Readonly<Record<GoalOp, Neutrals>> = GOAL_ROWS;
const resultRows: Readonly<Record<ResultOp, Neutrals>> = RESULT_ROWS;

/** A new line of `op`: required fields unfilled, optional ones at rest (a seat's tribe waits for the
 *  seat). */
function blankFields(op: string, fields: readonly LineField[], { optional }: Neutrals) {
  const values = fields.map(({ name }) => {
    const neutral = optional?.[name];
    return [name, neutral === undefined || neutral === SEAT_TRIBE ? null : neutral] as const;
  });
  return { op, ...Object.fromEntries(values) };
}

// Every field of the opcode is present, so the record is that opcode's line.
export const blankGoal = (op: GoalOp): TypedGoal =>
  blankFields(op, GOAL_FIELDS[op], goalRows[op]) as unknown as TypedGoal;
export const blankResult = (op: ResultOp): TypedResult =>
  blankFields(op, RESULT_FIELDS[op], resultRows[op]) as unknown as TypedResult;

/** A condition or an action, with the list it goes into. */
export type ListedLine =
  | { readonly list: 'conditions'; readonly line: GoalLine }
  | { readonly list: 'actions'; readonly line: ResultLine };

const ADDED = { conditions: 'newCondition', actions: 'newAction' } as const;
const CHANGED = { conditions: 'changeCondition', actions: 'changeAction' } as const;
const DELETED = { conditions: 'deleteCondition', actions: 'deleteAction' } as const;

/** Refuses a line the format refuses, such as a value outside its field's range. */
function checked({ list, line }: ListedLine): void {
  const valid = (list === 'conditions' ? GoalLine : ResultLine).safeParse(line).success;
  if (!valid) throw new RangeError(`rules: the format refuses the line ${JSON.stringify(line)}`);
}

function lineAt<Line>(lines: readonly Line[], index: number): Line {
  const line = lines[index];
  if (line === undefined) throw new RangeError(`rules: no line ${index} in a list of ${lines.length}`);
  return line;
}

/**
 * Why an edit left the script as it was, for the note that tells the author. `oneInterval`: a repeating
 * rule paces on one interval (UI.md "Opened rule") and this one has it, so a second `TimeGone` would
 * turn it into a plain condition; the author changes the interval instead.
 */
export type LineRefusal = 'oneInterval';

/** An added line, how it changed the rule's pace, or why the edit left the script as it was. */
export type AddedLine = PacedEdit & { readonly refused: LineRefusal | null };

/**
 * `added` as the last condition or action of rule `id`. Where the editor minds the pause, in a
 * repeating rule whose every condition must hold, the pause stays last: a new `TimeGone` takes the
 * front as the interval and removes the pause, a rule with an interval refuses it, and a new
 * `RandomTimeGone` removes the pause too.
 */
export function addLine(script: ScriptDocument, id: RuleId, added: ListedLine): AddedLine {
  checked(added);
  const rule = ruleOf(script, id);
  const step = ADDED[added.list];
  const second =
    added.list === 'conditions' &&
    added.line.op === 'TimeGone' &&
    pausable(rule) &&
    repeatTimes(rule).interval !== undefined;
  if (second) return { ...ruleEdit(script, script, ruleStep(step)), pause: null, refused: 'oneInterval' };
  return { ...pacedEdit(script, id, step, withAdded(rule, added)), refused: null };
}

function withAdded(rule: Rule, added: ListedLine): Paced {
  if (added.list === 'actions') {
    const actions = inserted(rule.actions, rule.actions.length, added.line, MAX_LIST_ENTRIES);
    return { rule: { ...rule, actions }, pause: null };
  }
  const { line } = added;
  const { conditions } = rule;
  const pause = pausable(rule) ? repeatTimes(rule).pause : undefined;
  if (!pausable(rule) || !isTime(line)) {
    const at = pause ?? conditions.length;
    return { rule: { ...rule, conditions: inserted(conditions, at, line, MAX_LIST_ENTRIES) }, pause: null };
  }
  const kept = pause === undefined ? conditions : removedAt(conditions, pause);
  const at = line.op === 'TimeGone' ? 0 : kept.length;
  const timed = { ...rule, conditions: inserted(kept, at, line, MAX_LIST_ENTRIES) };
  return { rule: timed, pause: pause === undefined ? null : 'removed' };
}

/** The line `index` of rule `id` replaced by `replaced`, a line of the same opcode with other values. */
export function setLine(script: ScriptDocument, id: RuleId, index: number, replaced: ListedLine): ScriptEdit {
  checked(replaced);
  const next = withRule(script, id, (rule) => {
    const lines: readonly (GoalLine | ResultLine)[] = rule[replaced.list];
    const current = lineAt(lines, index);
    if (current.op !== replaced.line.op) {
      throw new Error(`rules: a ${current.op} line cannot become a ${replaced.line.op} line`);
    }
    return replaced.list === 'conditions'
      ? { ...rule, conditions: rule.conditions.map((line, at) => (at === index ? replaced.line : line)) }
      : { ...rule, actions: rule.actions.map((line, at) => (at === index ? replaced.line : line)) };
  });
  return ruleEdit(script, next, ruleStep(CHANGED[replaced.list]));
}

/**
 * Rule `id` without line `index` of `list`. A repeating rule that loses its last time condition gets
 * the default pause back where every condition must hold; it is unpaced where not, or where the
 * author removed the pause itself.
 */
export function deleteLine(
  script: ScriptDocument,
  id: RuleId,
  list: ListedLine['list'],
  index: number,
): PacedEdit {
  return pacedEdit(script, id, DELETED[list], withoutLine(ruleOf(script, id), list, index));
}

function withoutLine(rule: Rule, list: ListedLine['list'], index: number): Paced {
  if (list === 'actions') {
    lineAt(rule.actions, index);
    return { rule: { ...rule, actions: removedAt(rule.actions, index) }, pause: null };
  }
  const removed = lineAt(rule.conditions, index);
  const next = { ...rule, conditions: removedAt(rule.conditions, index) };
  if (rule.repeat !== true || !isTime(removed) || holdsTime(next.conditions))
    return { rule: next, pause: null };
  if (!pausable(rule) || index === repeatTimes(rule).pause) return { rule: next, pause: 'unpaced' };
  return { rule: withPause(next), pause: 'added' };
}

/** The action `from` of rule `id` moved to `to`, the position counted without it. */
export function moveAction(script: ScriptDocument, id: RuleId, from: number, to: number): ScriptEdit {
  const next = withRule(script, id, (rule) => {
    const moved = lineAt(rule.actions, from);
    if (from === to) return rule;
    return { ...rule, actions: inserted(removedAt(rule.actions, from), to, moved, MAX_LIST_ENTRIES) };
  });
  return ruleEdit(script, next, ruleStep('moveAction'));
}
