import { describe, expect, it } from 'vitest';
import { lowestOf } from '../../../src/players/comparison/marks.js';

describe('the mark of a column', () => {
  it('goes to the lowest value only where the values differ', () => {
    expect(lowestOf([5, 3, null, 8])).toBe(3);
    expect(lowestOf([4, 4, null])).toBeNull();
    expect(lowestOf([7])).toBeNull();
    expect(lowestOf([])).toBeNull();
  });
});
