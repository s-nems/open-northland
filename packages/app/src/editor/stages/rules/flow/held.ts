import type { Seat } from '@open-northland/data';
import type { RuleId } from '@open-northland/map-format';
import { planTargetAt } from './lighting.js';

/** The kinds of line of a plan card that take the keyboard. */
const PLAN_LINES = [
  'editor-flow__plan-head',
  'editor-flow__plan-row',
  'editor-flow__plan-task',
  'editor-flow__plan-more',
  'editor-flow__plan-fold',
] as const;

export interface HeldCards {
  readonly canvas: HTMLElement;
  /** The rule whose card holds `node`. */
  ruleAt(node: Element): RuleId | undefined;
  card(id: RuleId): HTMLElement | undefined;
  plan(seat: Seat): HTMLElement | undefined;
}

/** The way to find the card or plan line holding the keyboard again once the board is built anew; null
 *  while the keyboard is elsewhere. */
export function heldFinder(cards: HeldCards): (() => HTMLElement | undefined) | null {
  const held = document.activeElement;
  if (!(held instanceof Element) || !cards.canvas.contains(held)) return null;
  const rule = cards.ruleAt(held);
  if (rule !== undefined) return () => cards.card(rule);
  const plan = planTargetAt(held);
  if (plan === null) return null;
  const line = PLAN_LINES.find((each) => held.classList.contains(each));
  return () => {
    const card = cards.plan(plan.seat);
    if (card === undefined) return undefined;
    return [card, ...card.querySelectorAll<HTMLElement>('button')].find((each) => {
      const at = planTargetAt(each);
      return (
        at?.ref === plan.ref &&
        at.task === plan.task &&
        (line === undefined ? each === card : each.classList.contains(line))
      );
    });
  };
}
