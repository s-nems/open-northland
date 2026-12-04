import { firesAtStart, type RuleSituation } from '@open-northland/editor/rules';
import type { ConditionLine, Rule } from '@open-northland/map-format';
import { foldedRepeat } from './agent-rule.js';

/**
 * When a rule fires, as the editor's sentence reads its conditions: never; at once, at the start or as
 * soon as something switches it on; or when the conditions listed hold as `require` asks, the pacing
 * folded into repeat. A never-firing rule keeps the conditions it still judges.
 */
export type RuleTrigger =
  | { readonly kind: 'never'; readonly judged: readonly ConditionLine[] }
  | { readonly kind: 'atOnce'; readonly atStart: boolean }
  | {
      readonly kind: 'when';
      readonly require: Rule['require'];
      readonly conditions: readonly ConditionLine[];
    };

const ALWAYS = 'always';
const NEVER = 'never';

/** Conditions read as one list that must all hold: `all`, or a single condition under `any` or `half`. */
const allMustHold = (rule: Rule): boolean =>
  rule.require === 'all' || (rule.conditions.length === 1 && rule.require !== 'none');

const without =
  (...kinds: readonly string[]) =>
  (lines: readonly ConditionLine[]): readonly ConditionLine[] =>
    lines.filter((line) => !kinds.includes(line.kind));

/**
 * The trigger of `rule`: `any` of no conditions, `none` beside a condition that always holds, and every
 * condition beside one that never holds can never be met; `any` beside one that always holds is met at
 * once. A condition that always holds counts for nothing where every condition must hold, one that
 * never holds for nothing under `none`.
 */
export function ruleTrigger(rule: Rule, situation: RuleSituation): RuleTrigger {
  const { conditions } = rule;
  const listed = foldedRepeat(rule).conditions;
  const holds = conditions.some((line) => line.kind === ALWAYS);
  const fails = conditions.some((line) => line.kind === NEVER);
  const plain = allMustHold(rule);
  const atOnce: RuleTrigger = { kind: 'atOnce', atStart: firesAtStart(rule, situation) };
  if (rule.require === 'any' && conditions.length === 0) return { kind: 'never', judged: [] };
  if ((rule.require === 'none' && holds) || (plain && fails))
    return { kind: 'never', judged: without(ALWAYS, NEVER)(listed) };
  if (rule.require === 'any' && holds) return atOnce;
  const left = rule.require === 'none' ? without(NEVER)(listed) : plain ? without(ALWAYS)(listed) : listed;
  if (left.length === 0) return atOnce;
  return { kind: 'when', require: plain ? 'all' : rule.require, conditions: left };
}

/** How each `require` leads the conditions a rule waits for. */
const REQUIRE_WORDS: { readonly [R in Rule['require']]: string } = {
  all: 'when ',
  any: 'when any of ',
  half: 'when half of ',
  none: 'when none of ',
};
const NEVER_FIRES = 'never fires';

/** The words a rule firing at once opens with: at the start, or as soon as it is switched on. */
export interface Openings {
  readonly atStart: string;
  readonly onSwitch: string;
}

/** `when any of timePassed, seatDefeated`, `never fires, though judging seatDefeated` or an opening:
 *  `trigger` in words, its conditions as `kinds` names them. */
export function triggerText(
  trigger: RuleTrigger,
  openings: Openings,
  kinds: (lines: readonly ConditionLine[]) => string,
): string {
  switch (trigger.kind) {
    case 'never':
      return trigger.judged.length === 0
        ? NEVER_FIRES
        : `${NEVER_FIRES}, though judging ${kinds(trigger.judged)}`;
    case 'atOnce':
      return trigger.atStart ? openings.atStart : openings.onSwitch;
    case 'when':
      return `${REQUIRE_WORDS[trigger.require]}${kinds(trigger.conditions)}`;
  }
}
