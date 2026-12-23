import { describe, expect, it } from 'vitest';
import { countLandHeights } from '../../src/layers/land-heights.js';

/** A row of 200 cells: `heights` and the cells of `water`. */
function landOf(heights: number[], water: ReadonlySet<number> = new Set()) {
  return countLandHeights(heights, heights.length, 1, (cell) => water.has(cell));
}

describe('the land heights the „Wysokości” ramp spans', () => {
  it('counts again only the cells an edit names, and says whether the ends moved', () => {
    const heights = new Array<number>(200).fill(50);
    const land = landOf(heights);
    heights[10] = 90;
    expect(land.range.high).toBe(50);
    expect(land.recount({ minCol: 10, maxCol: 10, minRow: 0, maxRow: 0 })).toBe(true);
    expect(land.range).toEqual({ low: 50, middle: 50, high: 90, below: false, above: false });
    expect(land.recount({ minCol: 0, maxCol: 5, minRow: 0, maxRow: 0 })).toBe(false);
  });
});
