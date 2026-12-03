import type { ConditionLine, Rule } from '@open-northland/map-format';
import { separatorTitle } from '@open-northland/map-import';

/** The condition a rule that can never fire holds; a divider's author wrote none. */
const NEVER = 'never';

/**
 * The title of `rule` where it is a divider between rules, as a converted original map opens each of
 * its folders with: off, unlisted, without objective, action or condition but `never`, and labelled by
 * a run of hyphens, perhaps on both sides of a title. Empty for a divider without a title; undefined
 * for any other rule.
 */
export function dividerTitle(rule: Rule): string | undefined {
  return separatorTitle(rule, (line: ConditionLine) => line.kind !== NEVER);
}
