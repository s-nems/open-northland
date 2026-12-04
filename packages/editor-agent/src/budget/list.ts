import { cursorText } from './cursor.js';

/** One row of a list; `heading` is printed above it where it differs from the row before's. */
export interface ListRow {
  readonly text: string;
  readonly heading?: string;
}

/** Rows made as the page reaches them, so a page reads only what it prints. */
export interface ListSource {
  readonly length: number;
  at(index: number): ListRow;
}

export interface ListRequest {
  readonly offset: number;
  /** The map's rev now, which the next cursor carries. */
  readonly rev: number;
  /** The key of the call (`cursorKey`), which the next cursor carries. */
  readonly key: string;
  /** The rev a stale cursor was issued at, or null. */
  readonly changedSince: number | null;
  /** The characters the page may take, its last line included. */
  readonly room: number;
  /** What the last line of a cut page suggests besides the cursor: `narrow with query or folder`. */
  readonly narrow: string;
}

export interface ListPage {
  readonly text: string;
  readonly shown: number;
  /** Rows left after the page. */
  readonly rest: number;
}

/** The longest last line, beside the narrowing hint. */
const END_LINE_CHARS = 80;
const CONTINUED = ' (continued)';

export const rowsOf = (rows: readonly ListRow[]): ListSource => ({
  length: rows.length,
  at: (index) => rows[index] ?? { text: '' },
});

/**
 * The rows of `source` from `offset` that fit `room`, whole, at least one; a cut page ends with
 * `N more. Call again with cursor "<cursor>"`, the first page with the hint.
 */
export function listPage(source: ListSource, request: ListRequest): ListPage {
  const { offset, rev, key, changedSince, room, narrow } = request;
  const lines: string[] = [];
  if (changedSince !== null)
    lines.push(`The map changed since this cursor (rev ${changedSince}, now ${rev}): rows may have moved.`);
  if (offset >= source.length && source.length > 0) {
    lines.push(`No rows past this cursor: the list holds ${source.length}. Leave cursor out to start over.`);
    return { text: lines.join('\n'), shown: 0, rest: 0 };
  }
  const limit = room - END_LINE_CHARS - narrow.length;
  let used = lines.reduce((sum, line) => sum + line.length + 1, 0);
  let heading: string | undefined;
  let index = offset;
  for (; index < source.length; index++) {
    const row = source.at(index);
    const headed = row.heading !== undefined && row.heading !== heading;
    const head = headed ? `${row.heading}${index === offset && offset > 0 ? CONTINUED : ''}` : null;
    const { text } = row;
    const piece = (head === null ? 0 : head.length + 1) + text.length + 1;
    if (used + piece > limit && index > offset) break;
    if (head !== null) lines.push(head);
    lines.push(text);
    heading = row.heading;
    used += piece;
  }
  const rest = source.length - index;
  if (rest > 0) {
    const cursor = cursorText({ offset: index, rev, key });
    // A later page's call already holds a cursor, so it was told how to narrow on the first page.
    const or = offset === 0 ? `, or ${narrow}` : '';
    lines.push(`${rest} more. Call again with cursor "${cursor}"${or}.`);
  }
  return { text: lines.join('\n'), shown: index - offset, rest };
}
