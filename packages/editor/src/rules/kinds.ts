import type { Rule } from '@open-northland/data/map-format';
import { GOAL_ROWS, RESULT_ROWS, type RuleCategory } from './catalogue.js';

/** The group of the conditions every rule may add beside what it is about: a time, another rule. */
const WAITING: RuleCategory = 'flow';

/** What kind of rule a rule is, in the picker's groups. */
export interface RuleKinds {
  /** What it waits for: the group of its first condition outside the waiting group, else that group,
   *  which a rule without a condition is of too. Null where the editor reads none of its conditions. */
  readonly trigger: RuleCategory | null;
  /** The groups of its actions, each once, in the order the actions first name them; the waiting
   *  group, which switching another rule is of, after the others. */
  readonly results: readonly RuleCategory[];
}

/** The kinds of `rule`; a line no table reads has no group and is left out. */
export function ruleKinds(rule: Rule): RuleKinds {
  const waited = rule.conditions.flatMap((line) => (line.op === 'raw' ? [] : [GOAL_ROWS[line.op].category]));
  const trigger =
    rule.conditions.length === 0 ? WAITING : (waited.find((group) => group !== WAITING) ?? waited[0] ?? null);
  const done = rule.actions.flatMap((line) => (line.op === 'raw' ? [] : [RESULT_ROWS[line.op].category]));
  const groups = [...new Set(done)];
  const results = [
    ...groups.filter((group) => group !== WAITING),
    ...groups.filter((group) => group === WAITING),
  ];
  return { trigger, results };
}
