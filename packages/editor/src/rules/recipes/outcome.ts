import type { Seat } from '@open-northland/data';
import type { ActionLine, ConditionLine, Rule, RuleId } from '@open-northland/data/map-format';
import { type RevealedArea, revealedArea } from './rewards.js';
import type { PageChoice, RecipeRule, RecipeWriter } from './writer.js';

/** What follows a recipe's rule beside its own actions, each part optional: an area or the whole map
 *  revealed to a seat, the next objective switched on and shown, and a page. */
export interface Outcome {
  readonly reveal: { readonly player: Seat; readonly area: RevealedArea } | null;
  /** A rule of the map off at the start with a text in the mission objectives; null for none. */
  readonly next: RuleId | null;
  readonly page: PageChoice | null;
}

/** An outcome that does nothing more. */
export const NO_OUTCOME: Outcome = { reveal: null, next: null, page: null };

/** Whether `rule` can be the next objective: off at the start, so switching it on starts it, and with a
 *  text the mission objectives show once it is shown there. */
export const nextObjective = (rule: Rule): boolean => !rule.active && rule.objective !== undefined;

/**
 * The actions of `outcome`, what they name made or checked through `writer`, a new page under
 * `pageLabel`: the reveal, the next objective switched on and shown, then the page, the corpus's order
 * after reaching a place. Null once the map ran out of room or lost what they name.
 */
export function outcomeLines(
  writer: RecipeWriter,
  outcome: Outcome,
  pageLabel: string,
): readonly ActionLine[] | null {
  const { reveal } = outcome;
  const area = reveal === null ? undefined : revealedArea(writer, reveal.area);
  const next = outcome.next === null ? undefined : writer.rule(outcome.next, nextObjective);
  const page = pageLines(writer, outcome.page, pageLabel);
  if (area === null || next === null || page === null) return null;
  return [
    ...(reveal === null || area === undefined
      ? []
      : [{ kind: 'revealArea', seat: reveal.player, area } as const]),
    ...(next === undefined
      ? []
      : [
          { kind: 'switchOnRule', rule: next } as const,
          { kind: 'setRuleVisible', rule: next, visible: true } as const,
        ]),
    ...page,
  ];
}

/** The line that shows `page`, a new one under `label`, without opening the mission book on it; none
 *  for no page, null once the map ran out of room or lost it. */
export function pageLines(
  writer: RecipeWriter,
  page: PageChoice | null,
  label: string,
): readonly ActionLine[] | null {
  if (page === null) return [];
  const id = writer.page(page, label);
  return id === null ? null : [{ kind: 'showPage', page: id, current: false }];
}

/** The one rule of a recipe, on at the start: once `conditions` hold it runs `actions`, then
 *  `outcome`. Empty, so the recipe writes nothing, where a part is null: the map ran out of room for
 *  what it makes or lost what it names. */
export function oneRule(
  writer: RecipeWriter,
  names: { readonly rule: string; readonly page: string },
  conditions: readonly ConditionLine[] | null,
  actions: readonly ActionLine[] | null,
  outcome: Outcome,
): RecipeRule[] {
  const after = outcomeLines(writer, outcome, names.page);
  const [id] = writer.ruleIds(1) ?? [];
  if (conditions === null || actions === null || after === null || id === undefined) return [];
  return [{ id, label: names.rule, active: true, conditions, actions: [...actions, ...after] }];
}
