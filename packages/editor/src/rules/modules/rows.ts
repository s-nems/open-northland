import { removedAt } from '../script/rules.js';
import { sameRow } from './module.js';

/** A table of a module: its rows, the module with other rows in their place, and how many it holds. */
export interface Rows<Row, Module> {
  readonly rows: readonly Row[];
  put(rows: readonly Row[]): Module;
  readonly min: number;
  readonly max: number;
}

/** Row `at` of `rows`; throws for a row the table lacks, which a form never names. */
export function rowAt<Row>(rows: readonly Row[], at: number, table: string): Row {
  const row = rows[at];
  if (row === undefined) throw new RangeError(`rules: no row ${at} in ${table}`);
  return row;
}

/** `held` with row `at` of `rows` changed by `change`; `held` itself when the row holds those values
 *  already, so no step is recorded. */
export function changedRow<Row extends object, Module>(
  held: Module,
  rows: Rows<Row, Module>,
  at: number,
  change: (row: Row) => Row,
  table: string,
): Module {
  const old = rowAt(rows.rows, at, table);
  const next = change(old);
  if (sameRow(old, next)) return held;
  return rows.put(rows.rows.map((row, index) => (index === at ? next : row)));
}

/** The module without row `at`, or null when the table keeps its least. */
export function withoutRow<Row, Module>(rows: Rows<Row, Module>, at: number, table: string): Module | null {
  rowAt(rows.rows, at, table);
  return rows.rows.length <= rows.min ? null : rows.put(removedAt(rows.rows, at));
}

/** `rows` with row `at` at `seconds`, put back in order of time; null when another row has that time. */
export function retimed<Row extends { readonly atSeconds: number }>(
  rows: readonly Row[],
  at: number,
  seconds: number,
): Row[] | null {
  if (rows.some((row, index) => index !== at && row.atSeconds === seconds)) return null;
  return rows
    .map((row, index) => (index === at ? { ...row, atSeconds: seconds } : row))
    .sort((a, b) => a.atSeconds - b.atSeconds);
}
