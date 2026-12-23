import { describe, expect, it } from 'vitest';
import { forEachPlacement } from '../../src/map/placements.js';

/**
 * The shared `[hx, hy, typeIndex]` placement iterator - the one home for the triple stride the object,
 * collision and resource joins read a decoded map's `objects.placements` lane through.
 */
describe('forEachPlacement', () => {
  it('drops a partial trailing triple instead of yielding an incomplete placement', () => {
    const seen: number[] = [];
    // One full triple plus a two-value tail: the tail is not a placement and must be skipped.
    forEachPlacement([1, 2, 3, 4, 5], (hx) => seen.push(hx));
    expect(seen).toEqual([1]);
  });
});
