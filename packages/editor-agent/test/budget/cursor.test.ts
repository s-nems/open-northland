import { describe, expect, it } from 'vitest';
import { cursorText, readCursor } from '../../src/budget/cursor.js';

const REV = 7;

describe('a cursor', () => {
  it('reads back the offset it was issued with', () => {
    expect(readCursor(cursorText({ offset: 1234, rev: REV }), REV)).toEqual({
      ok: true,
      offset: 1234,
      changedSince: null,
    });
  });

  it('still reads after the map changed, naming the rev it was issued at', () => {
    expect(readCursor(cursorText({ offset: 3, rev: REV }), REV + 1)).toEqual({
      ok: true,
      offset: 3,
      changedSince: REV,
    });
  });

  it('is refused when the server did not issue it', () => {
    const read = readCursor('page 2', REV);
    expect(read.ok).toBe(false);
    expect(read.ok ? '' : read.refusal).toMatch(/^badCursor {2}cursor "page 2"/);
  });
});
