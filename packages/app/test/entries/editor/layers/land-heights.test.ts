import { describe, expect, it } from 'vitest';
import { countLandHeights } from '../../../../src/entries/editor/layers/land-heights.js';

/** A row of 200 cells: `heights` and the cells of `water`. */
function landOf(heights: number[], water: ReadonlySet<number> = new Set()) {
  return countLandHeights(heights, heights.length, 1, (cell) => water.has(cell));
}

describe('the land heights the „Wysokości” ramp spans', () => {
  it('runs between the heights the land holds once a lone peak and pit are left past its ends, water left out', () => {
    const heights = Array.from({ length: 200 }, (_, cell) => 20 + (cell % 11));
    heights[0] = 200;
    heights[1] = 0;
    // Deep water under the sea counts for nothing.
    heights[2] = 0;
    heights[3] = 0;
    const land = landOf(heights, new Set([2, 3]));
    expect(land.range).toEqual({ low: 20, middle: 25, high: 30, below: true, above: true });
  });

  it('spans the lowest to the highest where the shares meet, as on a flat map with one hill', () => {
    const heights = new Array<number>(200).fill(50);
    heights[100] = 60;
    heights[101] = 70;
    expect(landOf(heights).range).toEqual({ low: 50, middle: 50, high: 70, below: false, above: false });
    expect(landOf(new Array<number>(200).fill(50)).range).toEqual({
      low: 50,
      middle: 50,
      high: 50,
      below: false,
      above: false,
    });
  });

  it('counts again only the cells an edit names, and says whether the ends moved', () => {
    const heights = new Array<number>(200).fill(50);
    const land = landOf(heights);
    heights[10] = 90;
    expect(land.range.high).toBe(50);
    expect(land.recount({ minCol: 10, maxCol: 10, minRow: 0, maxRow: 0 })).toBe(true);
    expect(land.range).toEqual({ low: 50, middle: 50, high: 90, below: false, above: false });
    expect(land.recount({ minCol: 0, maxCol: 5, minRow: 0, maxRow: 0 })).toBe(false);
  });

  it('gives a map all of water one height', () => {
    expect(landOf([5, 6], new Set([0, 1])).range).toEqual({
      low: 0,
      middle: 0,
      high: 0,
      below: false,
      above: false,
    });
  });
});
