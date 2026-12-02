import { describe, expect, it } from 'vitest';
import { hexDistanceBetween } from '../src/hex-distance.js';

describe('the half-cell map-point distance', () => {
  it('reads row parity and the free columns the same on negative, off-map coordinates', () => {
    // The `%`/`Math.floor` form, whose remainder carries the dividend's sign.
    const remainderForm = (ahx: number, ahy: number, bhx: number, bhy: number): number => {
      const dx = bhx - ahx;
      const rows = Math.abs(bhy - ahy);
      let columns = Math.abs(dx);
      if (rows % 2 !== 0 && (bhy % 2 === 0 ? dx > 0 : dx < 0)) columns--;
      return rows + Math.max(0, columns - Math.floor(rows / 2));
    };
    const span = 7;
    let mismatches = 0;
    for (let ahx = -span; ahx <= span; ahx++) {
      for (let ahy = -span; ahy <= span; ahy++) {
        for (let bhx = -span; bhx <= span; bhx++) {
          for (let bhy = -span; bhy <= span; bhy++) {
            if (hexDistanceBetween(ahx, ahy, bhx, bhy) !== remainderForm(ahx, ahy, bhx, bhy)) mismatches++;
          }
        }
      }
    }
    expect(mismatches).toBe(0);
  });

  it('counts columns straight across and rows straight down, at guidepost ranges', () => {
    expect(hexDistanceBetween(0, 0, 50, 0)).toBe(50);
    expect(hexDistanceBetween(0, 0, 0, 50)).toBe(50);
    expect(hexDistanceBetween(0, 0, 0, 51)).toBe(51);
    // Twenty rows down carry ten columns for free; the eleventh costs one.
    expect(hexDistanceBetween(0, 0, 10, 20)).toBe(20);
    expect(hexDistanceBetween(0, 0, 11, 20)).toBe(21);
    expect(hexDistanceBetween(0, 0, -10, 20)).toBe(20);
  });
});
