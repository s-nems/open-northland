import { describe, expect, it } from 'vitest';
import { createStaleMarks } from '../../../../../src/entries/editor/stages/texts/stale.js';

describe('the marks „do sprawdzenia”', () => {
  it('marks the translations of a changed required text until each is written again', () => {
    const marks = createStaleMarks();
    marks.requiredChanged('/t1', 'Zima', ['eng', 'ger']);
    expect(marks.isStale('/t1', 'eng', 'Mroźna zima')).toBe(true);
    marks.translated('/t1', 'eng');
    expect(marks.isStale('/t1', 'eng', 'Mroźna zima')).toBe(false);
    expect(marks.isStale('/t1', 'ger', 'Mroźna zima')).toBe(true);
  });

  it('clears a mark while the required text is back to the one its translation was written for', () => {
    const marks = createStaleMarks();
    marks.requiredChanged('/t1', 'Zima', ['eng']);
    marks.requiredChanged('/t1', 'Mroźna zima', ['eng']);
    expect(marks.isStale('/t1', 'eng', 'Zima')).toBe(false);
    expect(marks.isStale('/t1', 'eng', 'Mroźna zima')).toBe(true);
  });
});
