import { describe, expect, it } from 'vitest';
import { hexDistance } from '../../src/nav/halfcell.js';

/**
 * The map-point distance every script `range` is measured in. The lattice staggers: rows lean half a
 * column against each other, so the six nodes around a point are its two column neighbours, the two
 * rows above and below in its own column, and the two the row leans towards.
 */
describe('the half-cell map-point distance', () => {
  it('leans the other way from an odd row', () => {
    const from = { hx: 4, hy: 5 };
    expect(hexDistance(from, { hx: 5, hy: 6 })).toBe(1);
    expect(hexDistance(from, { hx: 3, hy: 6 })).toBe(2);
  });

  it('is symmetric, and a diagonal walk covers one column per two rows for free', () => {
    const a = { hx: 4, hy: 4 };
    const b = { hx: 9, hy: 14 };
    expect(hexDistance(a, b)).toBe(hexDistance(b, a));
    // Ten rows carry five columns; the run costs the rows alone.
    expect(hexDistance(a, b)).toBe(10);
    // One column past what the rows carry costs one more step.
    expect(hexDistance(a, { hx: 10, hy: 14 })).toBe(11);
  });
});
