import type { Seat } from '@open-northland/data';
import { HUB_LINKS, type PlanCard } from '@open-northland/editor/rules';
import type { ConditionRef, RuleId } from '@open-northland/map-format';

/** A rule that sets a signal a plan row's condition reads, read rule to row. */
export interface PlanLink {
  readonly from: RuleId;
  readonly seat: Seat;
  readonly ref: ConditionRef;
  /** The game leaves the rule out. */
  readonly skipped: boolean;
  /** One of more than `HUB_LINKS` rules that reach its row: counted on the row, never a line. */
  readonly bundled: boolean;
}

/** A plan row as the lit, dimmed and found rows are keyed by. */
export const rowKey = (seat: Seat, ref: ConditionRef): string => `${seat} ${ref}`;

export interface PlanLinks {
  /** Every row's links, row by row in seat and card order. */
  readonly all: readonly PlanLink[];
  /** The links leaving `rule`. */
  ofRule(rule: RuleId): readonly PlanLink[];
  /** The links reaching row `ref` of `seat`'s plan, or every row of it for null. */
  ofRow(seat: Seat, ref: ConditionRef | null): readonly PlanLink[];
  /** Whether `seat` has a plan card. */
  has(seat: Seat): boolean;
}

const read = new WeakMap<readonly PlanCard[], PlanLinks>();

/** The links of `cards` into their rows, read once per array of cards. */
export function planLinks(cards: readonly PlanCard[]): PlanLinks {
  const known = read.get(cards);
  if (known !== undefined) return known;
  const byRule = new Map<RuleId, PlanLink[]>();
  const byRow = new Map<string, readonly PlanLink[]>();
  const bySeat = new Map<Seat, PlanLink[]>();
  for (const { seat, rows } of cards) {
    const ofSeat: PlanLink[] = [];
    for (const { ref, raisedBy } of rows) {
      const bundled = raisedBy.length > HUB_LINKS;
      const links = raisedBy.map(
        ({ rule, skipped }): PlanLink => ({ from: rule, seat, ref, skipped, bundled }),
      );
      for (const link of links) {
        const listed = byRule.get(link.from);
        if (listed === undefined) byRule.set(link.from, [link]);
        else listed.push(link);
      }
      byRow.set(rowKey(seat, ref), links);
      ofSeat.push(...links);
    }
    bySeat.set(seat, ofSeat);
  }
  const made: PlanLinks = {
    all: [...bySeat.values()].flat(),
    ofRule: (rule) => byRule.get(rule) ?? [],
    ofRow: (seat, ref) => (ref === null ? bySeat.get(seat) : byRow.get(rowKey(seat, ref))) ?? [],
    has: (seat) => bySeat.has(seat),
  };
  read.set(cards, made);
  return made;
}
