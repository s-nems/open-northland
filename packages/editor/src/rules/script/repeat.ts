import {
  type ConditionLine,
  holdsPress,
  holdsTime,
  MAX_RULE_LINES,
  type Rule,
  type RuleId,
  type ScriptDocument,
} from '@open-northland/map-format';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { inserted, removedAt, ruleEdit, ruleOf, withRule } from './rules.js';

/** The conditions that pace a repeating rule, by index; a rule that does not repeat has neither. */
interface RepeatTimes {
  readonly pause: number | undefined;
  readonly interval: number | undefined;
}

/**
 * MAP-FORMAT.md "Interval and pause": in a repeating rule a time condition that is the last condition
 * and not the only one is the pause; otherwise the rule's first time condition, if any, is its interval.
 */
export function repeatTimes({ repeat, conditions }: Rule): RepeatTimes {
  if (repeat !== true) return { pause: undefined, interval: undefined };
  const last = conditions.length - 1;
  if (last > 0 && pacing(conditions[last])) return { pause: last, interval: undefined };
  const first = conditions.findIndex(pacing);
  return { pause: undefined, interval: first < 0 ? undefined : first };
}

/** Whether `line` is a `timePassed` that paces a repeating rule: one not turned round by `not`. */
const pacing = (line: ConditionLine | undefined): boolean => line?.kind === 'timePassed' && line.not !== true;

/** Whether `conditions` pace a repeating rule where every one must hold: a time, or a press of a button,
 *  which holds in the judging of that press alone (MAP-FORMAT.md "Rule semantics" 38), so such a rule
 *  repeats once per press and takes no pause. */
export const pacesRepeats = (conditions: readonly ConditionLine[]): boolean =>
  holdsTime(conditions) || holdsPress(conditions);

/** Whether `rule` takes no second time condition: it repeats on its interval where every condition
 *  must hold, so a second `timePassed` would turn the interval into a plain condition (one interval per
 * repeating rule). */
export const takesNoSecondTime = (rule: Rule): boolean =>
  pausable(rule) && repeatTimes(rule).interval !== undefined;

/**
 * How an edit changed the pace of a repeating rule, for the note that tells the author. `added`: the
 * editor wrote the default pause as the last condition. `removed`: the editor took its pause out, as a
 * new time paces the rule, the rule no longer repeats, or not every condition must hold. `unpaced`:
 * the rule now repeats with no time condition, so it fires at every check while its conditions hold;
 * the editor writes no pause where not every condition must hold, since there a pause alone would fire
 * the rule.
 */
type PauseChange = 'added' | 'removed' | 'unpaced' | null;

/** A rule as an edit leaves it, and how the edit changed its pace. */
export interface Paced {
  readonly rule: Rule;
  readonly pause: PauseChange;
}

/** An edit of one rule, and how it changed the rule's pace. */
export type PacedEdit = ScriptEdit & { readonly pause: PauseChange };

/** The edit that puts `paced.rule` in place of rule `id`. */
export function pacedEdit(script: ScriptDocument, id: RuleId, step: RuleStep, paced: Paced): PacedEdit {
  const next = withRule(script, id, () => paced.rule);
  return { ...ruleEdit(script, next, ruleStep(step)), pause: paced.pause };
}

/** Editor design value: the pause a repeating rule without a time gets. */
const DEFAULT_PAUSE_SECONDS = 60;

/** `rule` with the pause the editor writes as its last condition: „nie częściej niż co 1 min”. */
export function withPause(rule: Rule): Rule {
  const pause: ConditionLine = { kind: 'timePassed', seconds: DEFAULT_PAUSE_SECONDS };
  return { ...rule, conditions: inserted(rule.conditions, rule.conditions.length, pause, MAX_RULE_LINES) };
}

/** Whether `line` paces a repeating rule. */
export const isTime = (line: ConditionLine): boolean => holdsTime([line]);

/** Whether the editor manages the pause of `rule`: a pause paces only where every condition must
 *  hold. */
export const pausable = (rule: Rule): boolean => rule.repeat === true && rule.require === 'all';

/** Whether `rule` holds a pause the editor keeps last, before which a condition added or moved in
 *  goes. */
export const pausedLast = (rule: Rule): boolean => pausable(rule) && repeatTimes(rule).pause !== undefined;

/**
 * The index of the pause the editor writes, where it stands as the editor wrote it: the last condition,
 * a `timePassed` of the default time, read as the pause or alone (a rule with no other condition gets it
 * alone). Any other time condition is the author's.
 */
export function editorPause({ conditions }: Rule): number | undefined {
  const last = conditions.length - 1;
  const line = conditions[last];
  return line?.kind === 'timePassed' && pacing(line) && line.seconds === DEFAULT_PAUSE_SECONDS
    ? last
    : undefined;
}

/**
 * Rule `id` switched to „Powtarzaj” or „Raz”. A rule that starts to repeat keeps its time conditions
 * as its interval, its `timePassed` lines moved to the front so none reads as the pause; without a time
 * it gets the default pause where every condition must hold, and stays unpaced otherwise. A rule that
 * stops repeating loses the pause the editor wrote, so switching there and back leaves it as it was,
 * and keeps every other condition.
 */
export function setRepeat(script: ScriptDocument, id: RuleId, repeat: boolean): PacedEdit {
  return pacedEdit(script, id, repeat ? 'repeat' : 'once', repeating(ruleOf(script, id), repeat));
}

/**
 * Rule `id` with the default pause back as its last condition: a repeating rule whose every condition
 * must hold and that no time paces, such as one whose pause the author removed. Any other rule stays
 * as it is.
 */
export function addPause(script: ScriptDocument, id: RuleId): PacedEdit {
  const rule = ruleOf(script, id);
  if (!pausable(rule) || pacesRepeats(rule.conditions))
    return pacedEdit(script, id, 'pause', { rule, pause: null });
  return pacedEdit(script, id, 'pause', { rule: withPause(rule), pause: 'added' });
}

function repeating(rule: Rule, repeat: boolean): Paced {
  if ((rule.repeat === true) === repeat) return { rule, pause: null };
  const { repeat: _, ...once } = rule;
  if (!repeat) {
    const pause = pausable(rule) ? editorPause(rule) : undefined;
    if (pause === undefined) return { rule: once, pause: null };
    return { rule: { ...once, conditions: removedAt(rule.conditions, pause) }, pause: 'removed' };
  }
  const { conditions } = rule;
  const repeats = { ...rule, repeat: true } as const;
  if (!pacesRepeats(conditions)) {
    return pausable(repeats)
      ? { rule: withPause(repeats), pause: 'added' }
      : { rule: repeats, pause: 'unpaced' };
  }
  const ordered = [...conditions.filter(pacing), ...conditions.filter((line) => !pacing(line))];
  const moved = ordered.some((line, at) => line !== conditions[at]);
  return { rule: { ...repeats, conditions: moved ? ordered : conditions }, pause: null };
}

/**
 * Rule `id` with `require` saying how many of its conditions must hold. A repeating rule that comes
 * to need all of them and has no time gets the default pause; one that stops needing all of them
 * loses the pause the editor wrote, which would fire it alone there, and is then unpaced unless another
 * time stays. A time the author wrote stays: the check list warns of a pause that paces nothing.
 */
export function setRequire(script: ScriptDocument, id: RuleId, require: Rule['require']): PacedEdit {
  return pacedEdit(script, id, 'require', requiring(ruleOf(script, id), require));
}

function requiring(rule: Rule, require: Rule['require']): Paced {
  if (rule.require === require) return { rule, pause: null };
  const next = { ...rule, require };
  if (rule.repeat !== true || pausable(rule) === pausable(next)) return { rule: next, pause: null };
  if (pausable(next)) {
    return pacesRepeats(next.conditions)
      ? { rule: next, pause: null }
      : { rule: withPause(next), pause: 'added' };
  }
  const pause = editorPause(next);
  if (pause === undefined) return { rule: next, pause: null };
  const conditions = removedAt(next.conditions, pause);
  return { rule: { ...next, conditions }, pause: pacesRepeats(conditions) ? 'removed' : 'unpaced' };
}
