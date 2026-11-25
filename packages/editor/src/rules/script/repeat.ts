import {
  type GoalLine,
  holdsTime,
  MAX_LIST_ENTRIES,
  type Rule,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/data/map-format';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { inserted, ruleEdit, ruleOf, withRule } from './rules.js';

/** The conditions that pace a repeating rule, by index; a rule that does not repeat has neither. */
export interface RepeatTimes {
  readonly pause: number | undefined;
  readonly interval: number | undefined;
}

/**
 * FORMAT.md "Interval and pause": in a repeating rule a `TimeGone` that is the last condition and not
 * the only one is the pause; otherwise the rule's first `TimeGone`, if any, is its interval.
 */
export function repeatTimes({ repeat, conditions }: Rule): RepeatTimes {
  if (repeat !== true) return { pause: undefined, interval: undefined };
  const last = conditions.length - 1;
  if (last > 0 && conditions[last]?.op === 'TimeGone') return { pause: last, interval: undefined };
  const first = conditions.findIndex((line) => line.op === 'TimeGone');
  return { pause: undefined, interval: first < 0 ? undefined : first };
}

/** How an edit changed a repeating rule's pause, for the note that tells the author. */
export type PauseChange = 'added' | 'removed' | null;

/** A rule as an edit leaves it, and how the edit changed its pause. */
export interface Paced {
  readonly rule: Rule;
  readonly pause: PauseChange;
}

/** An edit of one rule, and how it changed the rule's pause. */
export type PacedEdit = ScriptEdit & { readonly pause: PauseChange };

/** The edit that puts `paced.rule` in place of rule `id`. */
export function pacedEdit(script: ScriptDocument, id: RuleId, step: RuleStep, paced: Paced): PacedEdit {
  return {
    ...ruleEdit(
      withRule(script, id, () => paced.rule),
      ruleStep(step),
    ),
    pause: paced.pause,
  };
}

/** Editor design value (UI.md "Opened rule"): the pause a repeating rule without a time gets. */
const DEFAULT_PAUSE_SECONDS = 60;

/** The pause the editor writes: „nie częściej niż co 1 min”. */
export const defaultPause = (): GoalLine => ({ op: 'TimeGone', seconds: DEFAULT_PAUSE_SECONDS });

/** Whether `line` paces a repeating rule. */
export const isTime = (line: GoalLine): boolean => holdsTime([line]);

/**
 * Rule `id` switched to „Powtarzaj” or „Raz”. A rule that starts to repeat keeps its time conditions
 * as its interval, moved to the front so none reads as the pause, or gets the default pause as its last
 * condition when it has none. A rule that stops repeating keeps its conditions.
 */
export function setRepeat(script: ScriptDocument, id: RuleId, repeat: boolean): PacedEdit {
  return pacedEdit(script, id, 'repeat', repeating(ruleOf(script, id), repeat));
}

function repeating(rule: Rule, repeat: boolean): Paced {
  if ((rule.repeat === true) === repeat) return { rule, pause: null };
  const { repeat: _, ...once } = rule;
  if (!repeat) return { rule: once, pause: null };
  const { conditions } = rule;
  if (!holdsTime(conditions)) {
    const paused = inserted(conditions, conditions.length, defaultPause(), MAX_LIST_ENTRIES);
    return { rule: { ...rule, repeat: true, conditions: paused }, pause: 'added' };
  }
  const timeGone = (line: GoalLine) => line.op === 'TimeGone';
  const ordered = [...conditions.filter(timeGone), ...conditions.filter((line) => !timeGone(line))];
  const moved = ordered.some((line, at) => line !== conditions[at]);
  return { rule: { ...rule, repeat: true, conditions: moved ? ordered : conditions }, pause: null };
}
