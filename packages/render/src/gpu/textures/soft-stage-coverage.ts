import { SHADOW_ALPHA } from '@open-northland/formats/atlas/bake';
import {
  SHADOW_BLUR_KERNEL,
  SHADOW_BLUR_KERNEL_SUM,
  SHADOW_BLUR_PADDING,
  SHADOW_BLUR_RADIUS,
} from './soft-shadow-cache.js';

/** Bytes per texel of an indexed page box, and where its coverage sits. */
const INDEX_COVERAGE_BYTES = 2;
const COVERAGE_BYTE = 1;
const RGBA = 4;
const ALPHA = 3;
/** The threshold bytes a texel can hold. */
const THRESHOLD_LEVELS = 256;
/** A kernel tap's weight in the 2D sums: the product of its two axis taps. */
const KERNEL_DIVISOR = SHADOW_BLUR_KERNEL_SUM * SHADOW_BLUR_KERNEL_SUM;
const KERNEL_TAPS = SHADOW_BLUR_KERNEL.length;

/**
 * A construction-stage shadow's coverage softened as `softenShadowAlpha` softens a silhouette, at one
 * threshold at a time. The blur is linear, so moving to another threshold stamps the kernel of each
 * texel that appears in between, or takes it off for each that vanishes: a step costs its changed
 * texels, not a blur of the frame. A step that would change more than a blur costs re-blurs instead,
 * as when sites far apart in progress share the frame. Integer sums keep it equal to softening the
 * hard bake, rounding included.
 */
export class SoftStageCoverage {
  /** The padded size of the softened frame. */
  readonly width: number;
  readonly height: number;
  private readonly frameWidth: number;
  /** Per padded texel, the sum of `SHADOW_ALPHA` times the kernel weight of every stamped texel. */
  private readonly sums: Uint16Array;
  /** The covered texels, frame-local, grouped by threshold byte; `starts` opens each group. */
  private readonly order: Uint32Array;
  private readonly starts = new Uint32Array(THRESHOLD_LEVELS + 1);
  /** The highest threshold byte stamped; -1 before any. */
  private stamped = -1;

  /** `texels`: the frame's box of its indexed page, palette index then coverage. */
  constructor(texels: Uint8Array, frameWidth: number, frameHeight: number) {
    this.frameWidth = frameWidth;
    this.width = frameWidth + SHADOW_BLUR_PADDING * 2;
    this.height = frameHeight + SHADOW_BLUR_PADDING * 2;
    this.sums = new Uint16Array(this.width * this.height);
    const texelCount = frameWidth * frameHeight;
    const counts = new Uint32Array(THRESHOLD_LEVELS);
    for (let i = 0; i < texelCount; i++) {
      if ((texels[i * INDEX_COVERAGE_BYTES + COVERAGE_BYTE] ?? 0) === 0) continue;
      const level = texels[i * INDEX_COVERAGE_BYTES] ?? 0;
      counts[level] = (counts[level] ?? 0) + 1;
    }
    for (let level = 0; level < THRESHOLD_LEVELS; level++) {
      this.starts[level + 1] = (this.starts[level] ?? 0) + (counts[level] ?? 0);
    }
    this.order = new Uint32Array(this.starts[THRESHOLD_LEVELS] ?? 0);
    const next = this.starts.slice(0, THRESHOLD_LEVELS);
    for (let i = 0; i < texelCount; i++) {
      if ((texels[i * INDEX_COVERAGE_BYTES + COVERAGE_BYTE] ?? 0) === 0) continue;
      const level = texels[i * INDEX_COVERAGE_BYTES] ?? 0;
      this.order[next[level] ?? 0] = i;
      next[level] = (next[level] ?? 0) + 1;
    }
  }

  /** What the coverage holds in memory. */
  get bytes(): number {
    return this.sums.byteLength + this.order.byteLength + this.starts.byteLength;
  }

  /** At most what building a frame's coverage and its first {@link write} spend, in the units of
   *  {@link costTo}: before the frame's thresholds are read. */
  static firstCost(frameWidth: number, frameHeight: number): number {
    const texels = frameWidth * frameHeight;
    const padded = (frameWidth + SHADOW_BLUR_PADDING * 2) * (frameHeight + SHADOW_BLUR_PADDING * 2);
    return texels * 2 + (texels + padded) * KERNEL_TAPS + padded;
  }

  /** The kernel taps {@link write} spends to reach `threshold`, the copy out included. */
  costTo(threshold: number): number {
    return Math.min(this.walkTaps(threshold), this.blurTaps(threshold)) + this.sums.length;
  }

  /** Writes the softened coverage of the texels whose byte is `<= threshold` into the alpha of `rgba`,
   *  a padded frame of RGBA texels whose colour stays black. */
  write(threshold: number, rgba: Uint8ClampedArray): void {
    if (this.walkTaps(threshold) > this.blurTaps(threshold)) this.blur(threshold);
    while (this.stamped < threshold) this.stampLevel(++this.stamped, 1);
    while (this.stamped > threshold) this.stampLevel(this.stamped--, -1);
    for (let i = 0; i < this.sums.length; i++) rgba[i * RGBA + ALPHA] = (this.sums[i] ?? 0) / KERNEL_DIVISOR;
  }

  /** The covered texels whose byte is `<= level`. */
  private countUpTo(level: number): number {
    return level < 0 ? 0 : (this.starts[Math.min(level, THRESHOLD_LEVELS - 1) + 1] ?? 0);
  }

  private walkTaps(threshold: number): number {
    return Math.abs(this.countUpTo(threshold) - this.countUpTo(this.stamped)) * KERNEL_TAPS * KERNEL_TAPS;
  }

  /** A row pass over the stamped texels, then a column pass over the padded frame. */
  private blurTaps(threshold: number): number {
    return (this.countUpTo(threshold) + this.sums.length) * KERNEL_TAPS;
  }

  /** The sums of the texels whose byte is `<= threshold`, by the blur's two passes. */
  private blur(threshold: number): void {
    const rows = new Uint8Array(this.sums.length);
    const end = this.countUpTo(threshold);
    for (let o = 0; o < end; o++) {
      const texel = this.order[o] ?? 0;
      const x = (texel % this.frameWidth) + SHADOW_BLUR_PADDING;
      const y = Math.floor(texel / this.frameWidth) + SHADOW_BLUR_PADDING;
      const at = y * this.width + x;
      for (let dx = -SHADOW_BLUR_RADIUS; dx <= SHADOW_BLUR_RADIUS; dx++) {
        rows[at + dx] = (rows[at + dx] ?? 0) + (SHADOW_BLUR_KERNEL[dx + SHADOW_BLUR_RADIUS] ?? 0);
      }
    }
    this.sums.fill(0);
    for (let y = 0; y < this.height; y++) {
      const row = y * this.width;
      for (let dy = -SHADOW_BLUR_RADIUS; dy <= SHADOW_BLUR_RADIUS; dy++) {
        if (y + dy < 0 || y + dy >= this.height) continue;
        const weight = SHADOW_ALPHA * (SHADOW_BLUR_KERNEL[dy + SHADOW_BLUR_RADIUS] ?? 0);
        const from = (y + dy) * this.width;
        for (let x = 0; x < this.width; x++) {
          this.sums[row + x] = (this.sums[row + x] ?? 0) + weight * (rows[from + x] ?? 0);
        }
      }
    }
    this.stamped = threshold;
  }

  private stampLevel(level: number, sign: 1 | -1): void {
    const end = this.starts[level + 1] ?? 0;
    for (let o = this.starts[level] ?? 0; o < end; o++) this.stamp(this.order[o] ?? 0, sign);
  }

  private stamp(texel: number, sign: 1 | -1): void {
    const x = (texel % this.frameWidth) + SHADOW_BLUR_PADDING;
    const y = Math.floor(texel / this.frameWidth) + SHADOW_BLUR_PADDING;
    for (let dy = -SHADOW_BLUR_RADIUS; dy <= SHADOW_BLUR_RADIUS; dy++) {
      const rowWeight = sign * SHADOW_ALPHA * (SHADOW_BLUR_KERNEL[dy + SHADOW_BLUR_RADIUS] ?? 0);
      const row = (y + dy) * this.width + x;
      for (let dx = -SHADOW_BLUR_RADIUS; dx <= SHADOW_BLUR_RADIUS; dx++) {
        const at = row + dx;
        this.sums[at] = (this.sums[at] ?? 0) + rowWeight * (SHADOW_BLUR_KERNEL[dx + SHADOW_BLUR_RADIUS] ?? 0);
      }
    }
  }
}
