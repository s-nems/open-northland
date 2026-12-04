import type { ConditionLine, Rule } from '@open-northland/map-format';
import { separatorTitle } from '@open-northland/map-import';
import type { RuleSituation, ScriptIndex } from './used-by.js';

/** The condition a rule that can never fire holds; a divider's author wrote none. */
const NEVER = 'never';

/**
 * The title of `rule` where it is a divider between rules, as a converted original map opens each of
 * its folders with: off, unlisted, without objective, action or condition but `never`, named by no
 * line, and labelled by a run of hyphens, perhaps on both sides of a title. Empty for a divider without
 * a title; undefined for any other rule. The importer starts a folder at the same rules.
 */
export function dividerTitle(rule: Rule, { named }: Pick<RuleSituation, 'named'>): string | undefined {
  return named ? undefined : separatorTitle(rule, (line: ConditionLine) => line.kind !== NEVER);
}

/** Whether `rule`, of the script `index` indexes, is a divider between rules (`dividerTitle`). */
export function isDivider(index: ScriptIndex, rule: Rule): boolean {
  if (dividerTitle(rule, { named: false }) === undefined) return false;
  return !index.usesOf(rule.id).some((use) => use.where === 'line');
}
