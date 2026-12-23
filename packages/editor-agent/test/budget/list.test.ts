import { describe, expect, it } from 'vitest';
import { cursorKey, cursorText, readCursor } from '../../src/budget/cursor.js';
import { type ListRow, listPage, rowsOf } from '../../src/budget/list.js';

const REV = 7;
const KEY = cursorKey('read_script', {});
const ROW_CHARS = 100;
const ROOM = 1000;
const NARROW = 'narrow with query';

const rows = (count: number, heading?: (index: number) => string): ListRow[] =>
  Array.from({ length: count }, (_, index) => ({
    text: `row ${index} `.padEnd(ROW_CHARS, '.'),
    ...(heading === undefined ? {} : { heading: heading(index) }),
  }));

/** The page from `offset` of `list` in the room. */
const pageOf = (list: readonly ListRow[], offset: number, rev = REV, changedSince: number | null = null) =>
  listPage(rowsOf(list), { offset, rev, key: KEY, changedSince, room: ROOM, narrow: NARROW });

const CURSOR_LINE = /Call again with cursor "([^"]+)"/;

describe('a paged list', () => {
  it('emits whole rows within its room and ends with the rest, a cursor and the hint', () => {
    const page = pageOf(rows(30), 0);
    expect(page.text.length).toBeLessThanOrEqual(ROOM);
    expect(page.shown).toBeGreaterThan(0);
    expect(page.rest).toBe(30 - page.shown);
    const last = page.text.split('\n').at(-1);
    expect(last).toBe(
      `${page.rest} more. Call again with cursor "${cursorText({ offset: page.shown, rev: REV, key: KEY })}", or ${NARROW}.`,
    );
  });

  it('reads every row exactly once when the agent follows the cursors', () => {
    const list = rows(30, (index) => `folder ${Math.floor(index / 10)}`);
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const read = readCursor(cursor, REV, KEY);
      if (!read.ok) throw new Error(read.refusal);
      const page = pageOf(list, read.offset);
      seen.push(...page.text.split('\n').filter((line) => line.startsWith('row ')));
      cursor = CURSOR_LINE.exec(page.text)?.[1];
    } while (cursor !== undefined);
    expect(seen).toEqual(list.map((row) => row.text));
  });

  it('prints one row larger than its room rather than none', () => {
    const page = listPage(rowsOf([{ text: 'x'.repeat(ROOM * 2) }]), {
      offset: 0,
      rev: REV,
      key: KEY,
      changedSince: null,
      room: ROOM,
      narrow: NARROW,
    });
    expect(page.shown).toBe(1);
  });
});
