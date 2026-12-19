export const PERCENT = 100;

/** A share 0..1 as whole percent. */
export function percentOf(share: number): number {
  return Math.round(share * PERCENT);
}
