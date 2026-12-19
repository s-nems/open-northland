/**
 * The data table's ordering and navigation, free of the DOM. A table sorts by one column; while the
 * window stays open its row order is frozen, so a figure changing under the player never moves the row
 * they look at. Only a press on a column head or a thaw (a tab shown, the window opened) sorts again.
 */

export interface GridSort {
  readonly column: string;
  readonly descending: boolean;
}

/** The sort a press on `column`'s head leaves: the same column reversed, or another column in the
 *  direction it opens with. */
export function nextSort(current: GridSort, column: string, opensDescending: boolean): GridSort {
  if (current.column === column) return { column, descending: !current.descending };
  return { column, descending: opensDescending };
}

/**
 * The rows' keys in sort order. `sinks` rows (an inactive good) go below the rest in either direction,
 * sorted among themselves the same way; ties keep the input order.
 */
export function sortedKeys<R, K>(
  rows: readonly R[],
  keyOf: (row: R) => K,
  compare: ((a: R, b: R) => number) | undefined,
  descending: boolean,
  sinks?: (row: R) => boolean,
): K[] {
  const order = rows.map((row, index) => ({ row, index, sunk: sinks?.(row) === true }));
  order.sort((a, b) => {
    if (a.sunk !== b.sunk) return a.sunk ? 1 : -1;
    const by = compare === undefined ? 0 : compare(a.row, b.row);
    if (by !== 0) return descending ? -by : by;
    return a.index - b.index;
  });
  return order.map(({ row }) => keyOf(row));
}

/**
 * The order to show: `previous` with the rows that went gone, and new rows placed as `sorted` places
 * them among each other, after the kept rows that do not sink and before those that do. Without a
 * previous order (a thaw), the sorted order itself.
 */
export function frozenOrder<K>(
  previous: readonly K[] | null,
  sorted: readonly K[],
  sunk: (key: K) => boolean = () => false,
): K[] {
  if (previous === null) return [...sorted];
  const present = new Set(sorted);
  const kept = previous.filter((key) => present.has(key));
  const known = new Set(kept);
  const fresh = sorted.filter((key) => !known.has(key));
  const firstSunk = kept.findIndex(sunk);
  const split = firstSunk < 0 ? kept.length : firstSunk;
  return [
    ...kept.slice(0, split),
    ...fresh.filter((key) => !sunk(key)),
    ...kept.slice(split),
    ...fresh.filter(sunk),
  ];
}

/** `order` with every row that stays under another moved right behind it, the rows under one row in
 *  the order they came; a row whose parent is not listed stays where it is among the top rows. */
export function nestedOrder<K>(order: readonly K[], parentOf: (key: K) => K | null): K[] {
  const present = new Set(order);
  const under = new Map<K, K[]>();
  const tops: K[] = [];
  for (const key of order) {
    const parent = parentOf(key);
    if (parent === null || !present.has(parent)) {
      tops.push(key);
      continue;
    }
    const siblings = under.get(parent);
    if (siblings === undefined) under.set(parent, [key]);
    else siblings.push(key);
  }
  return tops.flatMap((key) => [key, ...(under.get(key) ?? [])]);
}

/** The row an arrow press moves to: one step, clamped to the list; from no row, the first or last. */
export function stepRow(index: number, delta: number, count: number): number {
  if (count === 0) return -1;
  if (index < 0) return delta > 0 ? 0 : count - 1;
  return Math.min(count - 1, Math.max(0, index + delta));
}

/** The rows to attach for a scroll: the visible strip and `margin` rows each side, both ends
 *  inclusive. Before the view is measured, the first `fallback` rows. */
export function attachedRange(
  scrollTop: number,
  viewPx: number,
  rowPx: number,
  count: number,
  margin: number,
  fallback: number,
): { readonly first: number; readonly last: number } {
  if (viewPx <= 0) return { first: 0, last: Math.min(count, fallback) - 1 };
  const first = Math.max(0, Math.floor(scrollTop / rowPx) - margin);
  const last = Math.min(count - 1, Math.ceil((scrollTop + viewPx) / rowPx) + margin);
  return { first, last };
}

/** The scroll that brings row `index` into a view of `viewPx`, or `scrollTop` when it shows already;
 *  `headPx` is the sticky head over the first rows. */
export function scrollToRow(
  index: number,
  scrollTop: number,
  viewPx: number,
  rowPx: number,
  headPx: number,
): number {
  const top = index * rowPx;
  const bottom = top + rowPx;
  if (top < scrollTop) return top;
  if (bottom > scrollTop + viewPx - headPx) return bottom - viewPx + headPx;
  return scrollTop;
}
