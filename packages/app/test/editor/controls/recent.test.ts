import { describe, expect, it } from 'vitest';
import { RECENT_SWATCHES, withRecent } from '../../../src/editor/controls/recent.js';

describe('withRecent', () => {
  it('keeps the swatches painted with last, the newest first', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(withRecent(six, 'c')).toEqual(['c', 'a', 'b', 'd', 'e', 'f']);
    expect(withRecent(six, 'g')).toEqual(['g', 'a', 'b', 'c', 'd', 'e']);
    expect(withRecent(six, 'g')).toHaveLength(RECENT_SWATCHES);
  });
});
