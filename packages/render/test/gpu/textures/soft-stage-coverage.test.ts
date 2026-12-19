import { SHADOW_ALPHA } from '@open-northland/formats/atlas/bake';
import { describe, expect, it } from 'vitest';
import { SHADOW_BLUR_PADDING, softenShadowAlpha } from '../../../src/gpu/textures/soft-shadow-cache.js';
import { SoftStageCoverage } from '../../../src/gpu/textures/soft-stage-coverage.js';

// Large enough that a jump across most bytes re-blurs while a step of one byte stamps.
const WIDTH = 40;
const HEIGHT = 30;
const RGBA = 4;
const ALPHA = 3;
const COVERED = 255;

/** Threshold bytes over the whole byte range, every fifth texel uncovered. */
function texels(): Uint8Array {
  const box = new Uint8Array(WIDTH * HEIGHT * 2);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    box[i * 2] = (i * 47) % 256;
    box[i * 2 + 1] = i % 5 === 0 ? 0 : COVERED;
  }
  return box;
}

/** The hard bake at `threshold`, padded and softened the way a silhouette is. */
function softenedHard(box: Uint8Array, threshold: number): number[] {
  const width = WIDTH + SHADOW_BLUR_PADDING * 2;
  const height = HEIGHT + SHADOW_BLUR_PADDING * 2;
  const rgba = new Uint8ClampedArray(width * height * RGBA);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    if (box[i * 2 + 1] === 0 || (box[i * 2] ?? 0) > threshold) continue;
    const x = (i % WIDTH) + SHADOW_BLUR_PADDING;
    const y = Math.floor(i / WIDTH) + SHADOW_BLUR_PADDING;
    rgba[(y * width + x) * RGBA + ALPHA] = SHADOW_ALPHA;
  }
  softenShadowAlpha(rgba, width, height);
  return Array.from(rgba);
}

describe('a softened stage coverage', () => {
  it('equals softening the hard bake at each threshold it steps or jumps to, down as well as up', () => {
    const box = texels();
    const coverage = new SoftStageCoverage(box, WIDTH, HEIGHT);
    for (const threshold of [0, 60, 61, 200, 255, 120, 0]) {
      const rgba = new Uint8ClampedArray(coverage.width * coverage.height * RGBA);
      coverage.write(threshold, rgba);
      expect(Array.from(rgba), `at ${threshold}`).toEqual(softenedHard(box, threshold));
    }
  });
});
