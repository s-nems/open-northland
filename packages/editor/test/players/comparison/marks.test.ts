import { describe, expect, it } from 'vitest';
import { lowestGoods, lowestOf } from '../../../src/players/comparison/marks.js';

describe('the mark of a column', () => {
  it('goes to the lowest value only where the values differ', () => {
    expect(lowestOf([5, 3, null, 8])).toBe(3);
    expect(lowestOf([4, 4, null])).toBeNull();
    expect(lowestOf([7])).toBeNull();
    expect(lowestOf([])).toBeNull();
  });

  it('marks no value near the others: only one under a share of the column’s middle value', () => {
    expect(lowestOf([17, 16, 17, 17, 17, 17])).toBeNull();
    expect(lowestOf([265, 151, 78, 19, 133, 223])).toBe(19);
    // The middle of an even count lies between its two middle values: 155, then 190.
    expect(lowestOf([130, 200, 120, 180])).toBeNull();
    expect(lowestOf([100, 200, 300, 180])).toBe(100);
  });
});

describe('the marks of the deposits', () => {
  it('compare each good apart, a seat without one counting none of it', () => {
    const marks = lowestGoods([
      new Map([
        ['Glina', 311],
        ['Żelazo', 29],
      ]),
      new Map([
        ['Glina', 345],
        ['Żelazo', 136],
      ]),
      new Map([['Glina', 385]]),
      new Map([
        ['Glina', 390],
        ['Żelazo', 33],
      ]),
    ]);
    expect(marks).toEqual(new Map([['Żelazo', 0]]));
  });
});
