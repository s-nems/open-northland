import { sparseIndexedSheet } from '@open-northland/formats/atlas/sparse-sheet';
import { describe, expect, it } from 'vitest';
import {
  alphaMaskOf,
  lazyAlphaMask,
  MASK_BAND_ROWS,
  maskSolidAt,
  SOLID_ALPHA_MIN,
} from '../../../../src/gpu/sprite-pool/picking/alpha-mask.js';
import { RecolouredPageSource } from '../../../../src/gpu/textures/recoloured-pages.js';
import { pixelMask } from '../../../support/alpha-mask.js';

/**
 * `alphaMaskOf` needs a real 2d context and returns null without one, leaving the picker on its box hit,
 * so only the threshold, packing and bounds logic is exercised here.
 */

/** An RGBA buffer of `width×height` with the given per-pixel alphas (row-major). */
function rgbaWithAlpha(width: number, height: number, alphas: readonly number[]): Uint8Array {
  const rgba = new Uint8Array(width * height * 4);
  alphas.forEach((a, i) => {
    rgba[i * 4 + 3] = a;
  });
  return rgba;
}

describe('maskSolidAt', () => {
  it('marks a texel solid exactly when alpha >= SOLID_ALPHA_MIN', () => {
    const mask = pixelMask(rgbaWithAlpha(2, 2, [0, SOLID_ALPHA_MIN - 1, SOLID_ALPHA_MIN, 255]), 2, 2);
    expect(maskSolidAt(mask, 0, 0)).toBe(false); // fully transparent
    expect(maskSolidAt(mask, 1, 0)).toBe(false); // soft shadow, below the threshold
    expect(maskSolidAt(mask, 0, 1)).toBe(true); // exactly at the threshold
    expect(maskSolidAt(mask, 1, 1)).toBe(true); // fully opaque
  });

  it('reads coverage from green on an indexed sheet, whose alpha is opaque everywhere', () => {
    const GREEN = 1;
    // Index 9 uncovered, then index 0 covered: the layout's red is never coverage.
    const rgba = Uint8Array.from([9, 0, 0, 255, 0, 255, 0, 255]);
    const mask = pixelMask(rgba, 2, 1, GREEN);
    expect(maskSolidAt(mask, 0, 0)).toBe(false);
    expect(maskSolidAt(mask, 1, 0)).toBe(true);
  });
});

describe('lazyAlphaMask', () => {
  const ALPHA = 3;
  // An odd width, so packed rows do not start on byte boundaries, and a partial last band.
  const width = 37;
  const height = MASK_BAND_ROWS * 2 + 5;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba[i * 4 + ALPHA] = (i * 97 + 13) % 256;
  const rowsOf = (y0: number, rows: number): Uint8Array =>
    rgba.subarray(y0 * width * 4, (y0 + rows) * width * 4);

  it('answers every texel of every band by its own alpha', () => {
    const lazy = lazyAlphaMask(width, height, { channel: ALPHA, stride: 4 }, rowsOf);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = rgba[(y * width + x) * 4 + ALPHA] ?? 0;
        expect(maskSolidAt(lazy, x, y)).toBe(alpha >= SOLID_ALPHA_MIN);
      }
    }
  });
});

describe('alphaMaskOf, recoloured page', () => {
  it("reads coverage from each texel's second byte, the same mask for every recolour", () => {
    const bytes = new Uint8Array([7, 0, 7, SOLID_ALPHA_MIN, 9, 255, 9, SOLID_ALPHA_MIN - 1]);
    const mask = alphaMaskOf(new RecolouredPageSource(sparseIndexedSheet(bytes, 2, 2)));
    if (mask === null) throw new Error('no mask');
    expect([
      maskSolidAt(mask, 0, 0),
      maskSolidAt(mask, 1, 0),
      maskSolidAt(mask, 0, 1),
      maskSolidAt(mask, 1, 1),
    ]).toEqual([false, true, true, false]);
  });
});
