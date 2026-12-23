import type { TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createLayerDrawBox, layerDrawBox } from '../../../../src/gpu/sprite-pool/index.js';
import type { ResolvedLayer } from '../../../../src/index.js';

/** Pure feet-local box arithmetic, so this fake source is never sampled. */
const source = {} as TextureSource;

/** A resolved layer whose 10x10 frame sits at draw offset (−4, −20) - a feet-anchored body. */
const layer = (extra: Partial<ResolvedLayer> = {}): ResolvedLayer => ({
  source,
  frame: { x: 0, y: 0, width: 10, height: 10, offsetX: -4, offsetY: -20 },
  scale: 1,
  ...extra,
});

describe('layerDrawBox', () => {
  it('crops a reveal layer from the top and shifts it down so its base stays put', () => {
    const box = createLayerDrawBox();
    layerDrawBox(box, layer({ reveal: 1 }), 0.25, false);
    // A quarter risen hides the top 8 of 10 rows, and the drawn top moves down by exactly that much, so
    // the layer's bottom edge does not move as it rises.
    expect(box.hiddenTop).toBe(8);
    expect(box.drawnOy).toBe(-12);
    expect(box.oy + box.height).toBe(box.drawnOy + (box.height - box.hiddenTop));
  });

  it('crops nothing when the caller bound a per-pixel reveal texture', () => {
    const box = createLayerDrawBox();
    layerDrawBox(box, layer({ reveal: 1 }), 0.25, true);
    // The baked TimeMask reveals pixels in place, so the quad still draws whole.
    expect(box.hiddenTop).toBe(0);
    expect(box.drawnOy).toBe(-20);
  });

  it('hides a fully unrevealed layer by cropping its whole height', () => {
    const box = createLayerDrawBox();
    layerDrawBox(box, layer({ reveal: 1 }), 0, false);
    // The pool reads `hiddenTop >= frame.height` as "draw nothing this frame" (a 0% foundation).
    expect(box.hiddenTop).toBe(10);
  });
});
