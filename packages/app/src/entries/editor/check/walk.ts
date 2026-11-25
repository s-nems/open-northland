import { type ProblemRow, problemRowKey } from '@open-northland/editor/check';

/** The row the author stands on: its key, and its place in the list when it was marked. */
export interface ListMark {
  readonly key: string;
  readonly index: number;
}

export function markRow(rows: readonly ProblemRow[], index: number): ListMark | null {
  const row = rows[index];
  return row === undefined ? null : { key: problemRowKey(row), index };
}

/** The marked row's place in `rows`, or null when it left the list. */
export function markedIndex(rows: readonly ProblemRow[], mark: ListMark | null): number | null {
  if (mark === null) return null;
  const index = rows.findIndex((row) => problemRowKey(row) === mark.key);
  return index < 0 ? null : index;
}

/**
 * The row one step in `direction` lands on, in `rows` as read now; it wraps at both ends. From a row
 * that left the list, a step forward lands on the row that took its place. Null for an empty list.
 */
export function stepFrom(
  rows: readonly ProblemRow[],
  mark: ListMark | null,
  direction: 1 | -1,
): number | null {
  const count = rows.length;
  if (count === 0) return null;
  if (mark === null) return direction === 1 ? 0 : count - 1;
  const from = markedIndex(rows, mark) ?? (direction === 1 ? mark.index - 1 : mark.index);
  return (((from + direction) % count) + count) % count;
}
