/** A column marks its lowest value only below this share of the column's middle value (its median), so
 *  a difference of a few units marks nothing. An editor design value. */
export const MARKED_SHARE_OF_MEDIAN = 0.85;

/** The middle value of `values`, the mean of the two middle ones for an even count. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[half - 1] ?? 0) + upper) / 2;
}

/** The value a column of the comparison marks: the lowest of `values` where it lies under
 *  {@link MARKED_SHARE_OF_MEDIAN} of their median, null where none stands out. A null value takes no part. */
export function lowestOf(values: readonly (number | null)[]): number | null {
  const held = values.filter((value): value is number => value !== null);
  if (held.length === 0) return null;
  const lowest = Math.min(...held);
  return lowest < MARKED_SHARE_OF_MEDIAN * median(held) ? lowest : null;
}

/** The units of each deposit's good the comparison marks, by good, of the goods any of `goods` holds:
 *  each good compared apart as a column is, a seat without it counting none. */
export function lowestGoods(goods: readonly ReadonlyMap<string, number>[]): ReadonlyMap<string, number> {
  const marked = new Map<string, number>();
  for (const good of new Set(goods.flatMap((held) => [...held.keys()]))) {
    const lowest = lowestOf(goods.map((held) => held.get(good) ?? 0));
    if (lowest !== null) marked.set(good, lowest);
  }
  return marked;
}
