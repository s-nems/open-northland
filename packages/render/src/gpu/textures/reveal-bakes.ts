import type { Texture } from 'pixi.js';
import { clamp } from '../../data/math.js';

/** The build-time threshold at which every pixel of a frame shows. */
export const FULL_THRESHOLD = 255;

/**
 * Threshold quantisation step for the per-pixel reveal bakes: the eased reveal walks 0-255 thresholds in
 * steps of this size, so one construction pass bakes at most 256/step textures over its lifetime.
 */
const REVEAL_QUANT = 4;

/**
 * Baked reveal textures retained per atlas frame - enough for a few same-type sites at different progress
 * on screen at once. A bake is a real pixel copy rather than a free sub-rect view, hence the tight cap;
 * progress only rises, so an evicted bake is not coming back.
 */
const REVEAL_BAKES_PER_ATLAS_FRAME = 4;

export interface RevealBake {
  readonly texture: Texture;
  /** The pool frame this bake was last bound on - the eviction guard. */
  stamp: number;
}

/** `threshold` on the bake grid; the stage and its shadow step together on it. */
export function quantisedThreshold(threshold: number): number {
  return Math.min(
    FULL_THRESHOLD,
    Math.round(clamp(threshold, 0, FULL_THRESHOLD) / REVEAL_QUANT) * REVEAL_QUANT,
  );
}

/** Destroys one frame's oldest bakes past the cap, sparing any bound this frame: a live sprite may hold it. */
export function evictOldBakes(byThreshold: Map<number, RevealBake>, frameStamp: number): void {
  if (byThreshold.size <= REVEAL_BAKES_PER_ATLAS_FRAME) return;
  for (const [key, old] of byThreshold) {
    if (byThreshold.size <= REVEAL_BAKES_PER_ATLAS_FRAME) break;
    if (old.stamp >= frameStamp) continue;
    old.texture.destroy(true);
    byThreshold.delete(key);
  }
}
