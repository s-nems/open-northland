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

  it('is refused when the server did not issue it', () => {
    const read = readCursor('page 2', REV, KEY);
    expect(read.ok).toBe(false);
    expect(read.ok ? '' : read.refusal).toMatch(/^badCursor {2}cursor "page 2"/);
  });
});
