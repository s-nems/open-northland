import { type ProblemRow, problemRowKey, subjectKey } from '@open-northland/editor/check';

/** Whether the walk and the counts stop at a row: what is left to fix. An intended warning stays out. */
export const walked = (row: ProblemRow): boolean => row.section !== 'intended';

/** A stop of the walk: a row and one of the findings it folds. */
export interface WalkStop {
  readonly row: ProblemRow;
  readonly finding: number;
}

/**
 * Where the walk stands: a row by its key and a finding by its subject, with the places they had when
 * the list was last read. A step from a row or a finding that left the list starts from those places.
 */
export interface ListMark {
  readonly row: string;
  /** How many walked rows came before the row. */
  readonly index: number;
  readonly finding: string;
  /** The finding's place in its row. */
  readonly at: number;
}

/** Where a mark stands in the list as read now. */
export interface MarkPlace {
  /** The row's index in the list. */
  readonly index: number;
  /** Its place among the walked rows; null for a row the walk does not stop at. */
  readonly walkIndex: number | null;
  /** The finding's place in the row; null once that finding left it. */
  readonly finding: number | null;
}

function walkedBefore(rows: readonly ProblemRow[], index: number): number {
  return rows.slice(0, index).filter(walked).length;
}

function findingIndex(row: ProblemRow, mark: ListMark): number | null {
  const at = row.findings.findIndex((finding) => subjectKey(finding.subject) === mark.finding);
  return at < 0 ? null : at;
}

export function markStop(rows: readonly ProblemRow[], { row, finding }: WalkStop): ListMark {
  const subject = row.findings[finding]?.subject;
  return {
    row: problemRowKey(row),
    index: walkedBefore(rows, rows.indexOf(row)),
    finding: subject === undefined ? '' : subjectKey(subject),
    at: finding,
  };
}

/** The mark's place in `rows`, or null once its row left the list. */
export function whereIs(rows: readonly ProblemRow[], mark: ListMark | null): MarkPlace | null {
  if (mark === null) return null;
  const index = rows.findIndex((row) => problemRowKey(row) === mark.row);
  const row = rows[index];
  if (row === undefined) return null;
  return {
    index,
    walkIndex: walked(row) ? walkedBefore(rows, index) : null,
    finding: findingIndex(row, mark),
  };
}

/** The mark with the places its row and finding have in `rows` now; a mark whose row or finding left
 *  keeps the places they left from. */
export function followMark(rows: readonly ProblemRow[], mark: ListMark | null): ListMark | null {
  const place = whereIs(rows, mark);
  if (mark === null || place === null) return mark;
  return { ...mark, index: walkedBefore(rows, place.index), at: place.finding ?? mark.at };
}

/**
 * The stop one step in `direction` lands on, in `rows` as read now: the next finding of a folded row,
 * else the next walked row, wrapping at both ends. From a row or a finding that left the list, a step
 * forward lands on what took its place. Null when nothing is left to walk.
 */
export function stepFrom(
  rows: readonly ProblemRow[],
  mark: ListMark | null,
  direction: 1 | -1,
): WalkStop | null {
  const stops = rows.filter(walked);
  const count = stops.length;
  if (count === 0) return null;
  const rowAt = (index: number): ProblemRow => {
    const row = stops[((index % count) + count) % count];
    if (row === undefined) throw new Error('a walk wrapped outside its rows');
    return row;
  };
  const enter = (row: ProblemRow): WalkStop => ({
    row,
    finding: direction === 1 ? 0 : row.findings.length - 1,
  });
  if (mark === null) return enter(rowAt(direction === 1 ? 0 : -1));
  const at = stops.findIndex((row) => problemRowKey(row) === mark.row);
  const row = stops[at];
  if (row === undefined) return enter(rowAt(direction === 1 ? mark.index : mark.index - 1));
  const finding = findingIndex(row, mark);
  const next = finding !== null ? finding + direction : direction === 1 ? mark.at : mark.at - 1;
  if (next >= 0 && next < row.findings.length) return { row, finding: next };
  return enter(rowAt(at + direction));
}
