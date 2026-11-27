/** The value a column of the comparison marks: the lowest of `values` where at least two of them
 *  differ, null where none stands out. A null value takes no part. */
export function lowestOf(values: readonly (number | null)[]): number | null {
  const held = values.filter((value): value is number => value !== null);
  const lowest = Math.min(...held);
  return held.some((value) => value !== lowest) ? lowest : null;
}
