import { describe, expect, it } from 'vitest';
import { HEIGHT_RANGE } from '../../src/terrain/height-stroke.js';
import { pictureRelief } from '../../src/terrain/picture-relief.js';

const SIDE = 60;
/** The left half deep water, the right half mountain. */
const PLAN = {
  size: { width: SIDE, height: SIDE },
  names: ['water 2x2', 'mountain 3x3'],
  cells: Uint8Array.from({ length: SIDE * SIDE }, (_, cell) => ((cell % SIDE) * 2 < SIDE ? 0 : 1)),
};
const SEED = 7;

/** The mean height of the cells of `columns` over every row. */
function meanOver(heights: Uint8Array, columns: readonly number[]): number {
  let sum = 0;
  for (let row = 0; row < SIDE; row++) for (const column of columns) sum += heights[row * SIDE + column] ?? 0;
  return sum / (SIDE * columns.length);
}

describe('the relief of a picture', () => {
  it('lays each ground at its height, water low and mountain high, sloping between them', () => {
    const heights = pictureRelief(PLAN, SEED);
    expect(heights).toHaveLength(SIDE * SIDE);
    const water = meanOver(heights, [0, 1, 2, 3, 4]);
    const mountain = meanOver(heights, [55, 56, 57, 58, 59]);
    expect(water).toBeLessThan(20);
    expect(mountain).toBeGreaterThan(50);
    const border = SIDE / 2;
    const step = (row: number) =>
      Math.abs((heights[row * SIDE + border] ?? 0) - (heights[row * SIDE + border - 1] ?? 0));
    expect(Math.max(...Array.from({ length: SIDE }, (_, row) => step(row)))).toBeLessThan(mountain - water);
    expect(heights.every((height) => height >= HEIGHT_RANGE.least && height <= HEIGHT_RANGE.most)).toBe(true);
  });

  it('gives the same seed the same relief and another seed another', () => {
    expect(pictureRelief(PLAN, SEED)).toEqual(pictureRelief(PLAN, SEED));
    expect(pictureRelief(PLAN, SEED + 1)).not.toEqual(pictureRelief(PLAN, SEED));
  });
});
