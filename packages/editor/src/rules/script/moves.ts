import {
  MAX_LIST_ENTRIES,
  type Rule,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import { ruleStep, type ScriptEdit } from './edit.js';
import { type ListedLine, moveAction, withAdded, withoutLine } from './lines.js';
import { ownGroups } from './people.js';
import { pausable, repeatTimes, takesNoSecondTime } from './repeat.js';
import { removedAt, ruleEdit, ruleOf, withRule } from './rules.js';
import { actionRowAt, actionRows } from './shortcuts.js';

/**
 * The conditions of `rule` with line `from` moved to place `to`, counted without it; null where that
 * changes nothing or would change which time paces a repeating rule: its pause stays the last
 * condition and its interval never becomes one. The sim checks the conditions in order, and one that
 * counts people, vehicles or houses gives them its group number, so the order reaches the game where a
 * later condition reads that group.
 */
export function movedConditions(rule: Rule, from: number, to: number): Rule['conditions'] | null {
  const moved = rule.conditions[from];
  if (moved === undefined || from === to || !Number.isInteger(to) || to < 0 || to >= rule.conditions.length)
    return null;
  const rest = removedAt(rule.conditions, from);
  const conditions = [...rest.slice(0, to), moved, ...rest.slice(to)];
  if (
    pausable(rule) &&
    (repeatTimes(rule).pause === undefined) !== (repeatTimes({ ...rule, conditions }).pause === undefined)
  )
    return null;
  return conditions;
}

/** A line moved within its rule, and the line it starts at then. */
export type MovedLine = ScriptEdit & { readonly at: number };

/** Rule `id` with condition `from` moved to place `to`, counted without it, as one step; null where
 *  {@link movedConditions} refuses the place. */
export function moveCondition(
  script: ScriptDocument,
  id: RuleId,
  from: number,
  to: number,
): MovedLine | null {
  const conditions = movedConditions(ruleOf(script, id), from, to);
  if (conditions === null) return null;
  const next = withRule(script, id, (rule) => ({ ...rule, conditions }));
  return { ...ruleEdit(script, next, ruleStep('moveCondition')), at: to };
}

/**
 * Rule `id` with the action row starting at line `from` moved to row `place` of the other rows, as
 * one step, with the line it starts at then: a shortcut's two lines or a line that gives people with
 * its equipment move whole and land only between rows. Null where it stays where it is.
 */
export function moveActionRow(
  script: ScriptDocument,
  id: RuleId,
  from: number,
  place: number,
): MovedLine | null {
  const own = ownGroups(script);
  const { actions } = ruleOf(script, id);
  const { count } = actionRowAt(actions, from, own);
  const rest = [...actions.slice(0, from), ...actions.slice(from + count)];
  const to = actionRows(rest, own)[place]?.index ?? rest.length;
  return to === from ? null : { ...moveAction(script, id, from, to), at: to };
}

/**
 * Why a line does not move to another rule. `sameRule`: it is already there. `listFull`: the other
 * rule's list holds as many lines as a list can. `pace`: the move would change how a repeating rule
 * is paced: the line is the time that paces the rule it leaves, or in the rule it joins a time would
 * take the place of the pause the editor wrote, or a `timePassed` would be a second interval. A time
 * joining a repeating rule that nothing paces becomes its interval, as adding it there does.
 */
export type LineTransferRefusal = 'sameRule' | 'listFull' | 'pace';

/** A line moved to another rule, or why the script stayed as it was. */
export type LineTransfer = ScriptEdit & { readonly refused: LineTransferRefusal | null };

type LineList = ListedLine['list'];

const TRANSFERRED = { conditions: 'conditionToRule', actions: 'actionToRule' } as const;

/** Rules `from` and `to` as the move of line `index` of `list` leaves them. */
function transferred(
  script: ScriptDocument,
  from: RuleId,
  list: LineList,
  index: number,
  to: RuleId,
): { readonly source: Rule; readonly target: Rule } | LineTransferRefusal {
  if (from === to) return 'sameRule';
  const source = ruleOf(script, from);
  const target = ruleOf(script, to);
  if (list === 'actions') {
    const { count } = actionRowAt(source.actions, index, ownGroups(script));
    if (target.actions.length + count > MAX_LIST_ENTRIES) return 'listFull';
    const moved = source.actions.slice(index, index + count);
    const left = withoutLine(script, source, list, index).rule;
    return {
      source: left,
      target: { ...target, actions: [...target.actions, ...moved] },
    };
  }
  const line = source.conditions[index];
  if (line === undefined) throw new RangeError(`rules: no condition ${index} in ${from}`);
  if (target.conditions.length >= MAX_LIST_ENTRIES) return 'listFull';
  if (line.kind === 'timePassed' && takesNoSecondTime(target)) return 'pace';
  const left = withoutLine(script, source, list, index);
  const added = withAdded(target, { list, line });
  if (left.pause !== null || added.pause !== null) return 'pace';
  return { source: left.rule, target: added.rule };
}

/** Why line `index` of `list` in rule `from` does not move to rule `to`; null where it does. */
export function lineTransferRefused(
  script: ScriptDocument,
  from: RuleId,
  list: LineList,
  index: number,
  to: RuleId,
): LineTransferRefusal | null {
  const outcome = transferred(script, from, list, index, to);
  return typeof outcome === 'string' ? outcome : null;
}

/**
 * Line `index` of `list` in rule `from` moved to rule `to` as one step: a condition joins the end of
 * its conditions, before the pause the editor keeps last, and an action row, whole, the end of its
 * actions.
 */
export function moveLineToRule(
  script: ScriptDocument,
  from: RuleId,
  list: LineList,
  index: number,
  to: RuleId,
): LineTransfer {
  const step = ruleStep(TRANSFERRED[list]);
  const outcome = transferred(script, from, list, index, to);
  if (typeof outcome === 'string') return { ...ruleEdit(script, script, step), refused: outcome };
  const next = withRule(
    withRule(script, from, () => outcome.source),
    to,
    () => outcome.target,
  );
  return { ...ruleEdit(script, next, step), refused: null };
}
