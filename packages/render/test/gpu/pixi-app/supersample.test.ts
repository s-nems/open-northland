import { describe, expect, it } from 'vitest';
import { oversampleFor } from '../../../src/gpu/pixi-app/supersample.js';

/**
 * The bake targets double the device coverage so the linear downscale ratio stays in (1, 2]: a ratio near
 * 1 leaves nearest-hard palette edges, and above 2 undersamples the GPU's 2×2 linear tap.
 */
describe('oversampleFor - supersample sizing policy', () => {
  it('keeps the downscale ratio in (1, 2] across fractional scales (never undersamples the linear tap)', () => {
    for (const scale of [1.05, 1.2, 1.4, 1.6, 1.9, 2.3]) {
      for (const resolution of [1, 1.5, 2]) {
        const device = scale * resolution;
        const ss = oversampleFor(scale, resolution, 1, 100);
        expect(ss / device).toBeGreaterThan(1 - 1e-9);
        expect(ss / device).toBeLessThanOrEqual(2);
      }
    }
  });

  it('stays pixel-exact at integer device scales (a uniform doubled block averages to the source texel)', () => {
    expect(oversampleFor(1, 1, 1, 6)).toBe(2);
    expect(oversampleFor(2, 1, 1, 6)).toBe(4);
    expect(oversampleFor(1, 2, 1, 6)).toBe(4);
  });
});
