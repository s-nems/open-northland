import type { Rule, RuleId, ScriptDocument } from '@open-northland/data/map-format';
import { ruleStep, type ScriptEdit } from './edit.js';
import { moveAction } from './lines.js';
import { ownGroups } from './people.js';
import { pausable, repeatTimes } from './repeat.js';
import { removedAt, ruleEdit, ruleOf, withRule } from './rules.js';
import { actionRowAt, actionRows } from './shortcuts.js';

/**
 * The conditions of `rule` with line `from` moved to place `to`, counted without it; null where that
 * changes nothing or would change which time paces a repeating rule: its pause stays the last
 * condition and its interval never becomes one. The game checks every condition in order, so the
 * order reaches the game where a condition marks what a later one reads.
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
