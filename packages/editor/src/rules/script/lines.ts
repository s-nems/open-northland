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
import { defaultPause, isTime, type Paced, type PacedEdit, pacedEdit, repeatTimes } from './repeat.js';
import { inserted, ruleEdit, ruleOf, withRule } from './rules.js';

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

const without = <Line>(lines: readonly Line[], index: number): Line[] =>
  lines.filter((_, at) => at !== index);

/**
 * `added` as the last condition or action of rule `id`. In a repeating rule the pause stays last
 * (FORMAT.md "Interval and pause"): a new `TimeGone` takes the front as the interval, and any new time
 * removes the pause, which only a rule without a time has.
 */
export function addLine(script: ScriptDocument, id: RuleId, added: ListedLine): PacedEdit {
  checked(added);
  return pacedEdit(script, id, ADDED[added.list], withAdded(ruleOf(script, id), added));
}

function withAdded(rule: Rule, added: ListedLine): Paced {
  if (added.list === 'actions') {
    const actions = inserted(rule.actions, rule.actions.length, added.line, MAX_LIST_ENTRIES);
    return { rule: { ...rule, actions }, pause: null };
  }
  const { line } = added;
  const { conditions } = rule;
  const { pause } = repeatTimes(rule);
  if (rule.repeat !== true || !isTime(line)) {
    const at = pause ?? conditions.length;
    return { rule: { ...rule, conditions: inserted(conditions, at, line, MAX_LIST_ENTRIES) }, pause: null };
  }
  const kept = pause === undefined ? conditions : without(conditions, pause);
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
  return ruleEdit(next, ruleStep(CHANGED[replaced.list]));
}

/**
 * Rule `id` without line `index` of `list`. A repeating rule that loses its last time condition, other
 * than its pause, gets the default pause back.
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
    return { rule: { ...rule, actions: without(rule.actions, index) }, pause: null };
  }
  const removed = lineAt(rule.conditions, index);
  const kept = without(rule.conditions, index);
  const lostTime = rule.repeat === true && index !== repeatTimes(rule).pause && isTime(removed);
  if (!lostTime || holdsTime(kept)) return { rule: { ...rule, conditions: kept }, pause: null };
  return { rule: { ...rule, conditions: [...kept, defaultPause()] }, pause: 'added' };
}

/** The action `from` of rule `id` moved to `to`, the position counted without it. */
export function moveAction(script: ScriptDocument, id: RuleId, from: number, to: number): ScriptEdit {
  const next = withRule(script, id, (rule) => {
    const moved = lineAt(rule.actions, from);
    if (from === to) return rule;
    return { ...rule, actions: inserted(without(rule.actions, from), to, moved, MAX_LIST_ENTRIES) };
  });
  return ruleEdit(next, ruleStep('moveAction'));
}
