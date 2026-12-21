/** What an unbounded amount, a store's capacity without a limit, reads as. */
const UNBOUNDED_TEXT = '∞';

/** Whole units as integers, a banked fraction with one decimal, an unbounded one as ∞. */
export function amountText(amount: number): string {
  if (amount === Number.POSITIVE_INFINITY) return UNBOUNDED_TEXT;
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(1);
}

/** A stored amount with the row's limit appended when it has one: a store's capacity, or a construction
 *  line's need. */
export function stockAmount(amount: number, capacity?: number): string {
  return capacity === undefined ? amountText(amount) : `${amountText(amount)} / ${amountText(capacity)}`;
}
