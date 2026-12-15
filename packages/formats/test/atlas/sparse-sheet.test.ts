import { describe, expect, it } from 'vitest';
import { readSparseBox, readSparseSheet, sparseIndexedSheet } from '../../src/atlas/sparse-sheet.js';

const WIDTH = 9;
const HEIGHT = 4;

/** Rows of uncovered, fully covered, partly covered and stray-index texels, runs of each kind side by
 *  side and at both ends of a row. */
function sheetPixels(): Uint8Array {
  const coverages = [255, 255, 0, 0, 40, 255, 128, 0, 255];
  const pixels = new Uint8Array(WIDTH * HEIGHT * 2);
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const i = (y * WIDTH + x) * 2;
      const coverage = coverages[(x + y) % coverages.length] ?? 0;
      // An uncovered texel holds index 0, except one whose index must survive too.
      pixels[i] = coverage === 0 && !(x === 3 && y === 1) ? 0 : 1 + ((x * 7 + y * 13) % 250);
      pixels[i + 1] = coverage;
    }
  }
  return pixels;
}

describe('sparseIndexedSheet', () => {
  it('reads back every texel of the sheet as stored', () => {
    const pixels = sheetPixels();
    expect(readSparseSheet(sparseIndexedSheet(pixels, WIDTH, HEIGHT))).toEqual(pixels);
  });

  it('reads any box of it, overwriting what the buffer held', () => {
    const pixels = sheetPixels();
    const sheet = sparseIndexedSheet(pixels, WIDTH, HEIGHT);
    for (const [x, y, width, height] of [
      [0, 0, WIDTH, HEIGHT],
      [3, 1, 4, 2],
      [8, 0, 1, 4],
      [2, 3, 5, 1],
    ] as const) {
      const box = new Uint8Array(width * height * 2).fill(0xee);
      readSparseBox(sheet, x, y, width, height, box);
      const expected = new Uint8Array(width * height * 2);
      for (let row = 0; row < height; row++) {
        const from = ((y + row) * WIDTH + x) * 2;
        expected.set(pixels.subarray(from, from + width * 2), row * width * 2);
      }
      expect(box).toEqual(expected);
    }
  });

  it('keeps no bytes for an uncovered texel and one for a fully covered one', () => {
    const pixels = new Uint8Array([0, 0, 5, 255, 6, 255, 0, 0]);
    expect(sparseIndexedSheet(pixels, 4, 1).bytes).toEqual(new Uint8Array([5, 6]));
  });

  it('refuses bytes that do not fill the sheet', () => {
    expect(() => sparseIndexedSheet(new Uint8Array(3), WIDTH, HEIGHT)).toThrow(/bytes/);
  });
});
