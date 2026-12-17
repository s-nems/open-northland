import type { Seat } from '@open-northland/data';
import { actionRows, type RuleSituation, timeReadings } from '@open-northland/editor/rules';
import type {
  ActionLine,
  ConditionLine,
  CounterRef,
  FolderId,
  GroupId,
  ObjectiveCountdown,
  Rule,
  RuleId,
  TextId,
} from '@open-northland/map-format';

/** How a rule repeats: not, unpaced or paced by its own conditions, every so many seconds, or at most
 *  that often after its conditions hold. */
export type AgentRepeat = boolean | { readonly every: number } | { readonly pause: number };

/** A rule as the agent reads and writes it: the stored rule with its flags explicit and the time
 *  condition that paces it folded into `repeat`. */
export interface AgentRule {
  readonly id: RuleId;
  readonly label?: string;
  readonly folder: FolderId;
  /** The seats the rule runs for, ascending, each run a rule of its own; absent, it runs once. */
  readonly seats?: readonly Seat[];
  readonly active: boolean;
  readonly visible: boolean;
  readonly objective?: TextId;
  /** The counter whose value the objective's first `%d` prints. */
  readonly objectiveCounter?: CounterRef;
  /** The time from the rule's switch-on whose time left the objective's first `%t` prints. */
  readonly objectiveCountdown?: ObjectiveCountdown;
  /** The one seat whose mission objectives list the rule; absent, every seat's do. */
  readonly objectiveSeat?: Rule['objectiveSeat'];
  readonly skip: boolean;
  readonly require: Rule['require'];
  readonly repeat: AgentRepeat;
  readonly conditions: readonly ConditionLine[];
  readonly actions: readonly ActionLine[];
}

/** An action row of more than one raw line: the lines after `index` continue it, and the editor edits
 *  the row as one action. */
export interface ActionRowSpan {
  readonly index: number;
  readonly count: number;
}

export interface RuleView {
  readonly rule: AgentRule;
  readonly rows: readonly ActionRowSpan[];
}

/** A repeating rule's time readings do not depend on what else switches it on. */
const REPEATING: RuleSituation = { switchedOnAgain: false, named: false };

/**
 * `rule`'s repeat and the conditions left beside it: the interval folds into `every` only as the first
 * condition, the pause into `pause` only as the last, each as the editor reads it; any other time
 * condition stays a condition.
 */
export function foldedRepeat(rule: Rule): Pick<AgentRule, 'repeat' | 'conditions'> {
  const { conditions } = rule;
  if (rule.repeat !== true) return { repeat: false, conditions };
  const readings = timeReadings(rule, REPEATING);
  const first = conditions[0];
  if (readings[0] === 'every' && first?.kind === 'timePassed' && first.seconds !== null)
    return { repeat: { every: first.seconds }, conditions: conditions.slice(1) };
  const last = conditions.length - 1;
  const end = conditions[last];
  if (readings[last] === 'pause' && end?.kind === 'timePassed' && end.seconds !== null)
    return { repeat: { pause: end.seconds }, conditions: conditions.slice(0, last) };
  return { repeat: true, conditions };
}

/** The lines of `rule` as the agent reads them, conditions first, the pacing condition folded into
 *  `repeat`: what a filter by kind or field matches. */
export const agentLines = (rule: Rule): readonly (ConditionLine | ActionLine)[] => [
  ...foldedRepeat(rule).conditions,
  ...rule.actions,
];

/** How many stored conditions come before the agent's first: the interval `repeat` folds, or none. */
export const foldedFirst = (rule: Pick<AgentRule, 'repeat'>): number =>
  typeof rule.repeat === 'object' && 'every' in rule.repeat ? 1 : 0;

/** The index stored line `index` of `rule`'s `list` has in the JSON the agent reads; null for the time
 *  condition folded into `repeat`. */
export function agentLineIndex(rule: Rule, list: 'conditions' | 'actions', index: number): number | null {
  if (list === 'actions') return index;
  const folded = foldedRepeat(rule);
  const at = index - foldedFirst(folded);
  return at >= 0 && at < folded.conditions.length ? at : null;
}

/** `rule` of folder `folder` as the agent reads it; `own` is the script's `ownGroups`, which tells
 *  the equipment lines that continue a row. */
export function foldRule(rule: Rule, folder: FolderId, own: ReadonlySet<GroupId>): RuleView {
  const { repeat, conditions } = foldedRepeat(rule);
  const agent: AgentRule = {
    id: rule.id,
    ...(rule.label === undefined ? {} : { label: rule.label }),
    folder,
    ...(rule.seats === undefined ? {} : { seats: rule.seats }),
    active: rule.active === true,
    visible: rule.visible === true,
    ...(rule.objective === undefined ? {} : { objective: rule.objective }),
    ...(rule.objectiveCounter === undefined ? {} : { objectiveCounter: rule.objectiveCounter }),
    ...(rule.objectiveCountdown === undefined ? {} : { objectiveCountdown: rule.objectiveCountdown }),
    ...(rule.objectiveSeat === undefined ? {} : { objectiveSeat: rule.objectiveSeat }),
    skip: rule.skip === true,
    require: rule.require,
    repeat,
    conditions,
    actions: rule.actions,
  };
  const rows = actionRows(rule.actions, own)
    .filter(({ count }) => count > 1)
    .map(({ index, count }) => ({ index, count }));
  return { rule: agent, rows };
}
