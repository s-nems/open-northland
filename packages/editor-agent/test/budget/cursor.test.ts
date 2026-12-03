import { describe, expect, it } from 'vitest';
import { cursorKey, cursorText, readCursor } from '../../src/budget/cursor.js';

const REV = 7;
const KEY = cursorKey('read_script', { query: 'spawn' });

describe('a cursor', () => {
  it('reads back the offset it was issued with', () => {
    expect(readCursor(cursorText({ offset: 1234, rev: REV, key: KEY }), REV, KEY)).toEqual({
      ok: true,
      offset: 1234,
      changedSince: null,
    });
  });

  it('still reads after the map changed, naming the rev it was issued at', () => {
    expect(readCursor(cursorText({ offset: 3, rev: REV, key: KEY }), REV + 1, KEY)).toEqual({
      ok: true,
      offset: 3,
      changedSince: REV,
    });
  });

  it('is refused when the server did not issue it', () => {
    const read = readCursor('page 2', REV, KEY);
    expect(read.ok).toBe(false);
    expect(read.ok ? '' : read.refusal).toMatch(/^badCursor {2}cursor "page 2"/);
  });

  it('is refused by another tool or other arguments, the cursor argument aside', () => {
    expect(cursorKey('read_script', { query: 'spawn', cursor: 'c1.2.abc' })).toBe(KEY);
    const written = cursorText({ offset: 3, rev: REV, key: KEY });
    for (const key of [
      cursorKey('find_things', { query: 'spawn' }),
      cursorKey('read_script', { query: 'win' }),
    ]) {
      const read = readCursor(written, REV, key);
      expect(read.ok ? '' : read.refusal).toMatch(
        /^otherCursor {2}cursor "[^"]+" is not a cursor of this call: it was issued for another call .* or not by this server\. Start the query again without cursor\.$/,
      );
    }
  });
});
