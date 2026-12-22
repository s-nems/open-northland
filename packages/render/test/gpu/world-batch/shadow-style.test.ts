import { Sprite, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { isShadowTexture } from '../../../src/gpu/pixel-art/registry.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { DEFAULT_SHADOW_STYLE, setCastShadowTransform } from '../../../src/gpu/world-batch/shadow-style.js';

const SOURCE = new TextureSource({ width: 64, height: 64 });

describe('setCastShadowTransform', () => {
  it.each([1, 2])('keeps an elevated floating body attached to its waterline at scale %s', (scale) => {
    const spr = new Sprite();
    setCastShadowTransform(spr, scale, DEFAULT_SHADOW_STYLE, -11 * scale, -18 * scale, -8 * scale);
    spr.updateLocalTransform();
    const m = spr.localTransform;
    expect(m.tx).toBeCloseTo(-5.5 * scale);
    expect(m.ty).toBeCloseTo(-11 * scale);
    // The bottom-left body pixel remains on the waterline after projection.
    expect(m.tx + m.c * 10).toBeCloseTo(-11 * scale);
    expect(m.ty + m.d * 10).toBeCloseTo(-8 * scale);
    spr.destroy();
  });
});

describe('TextureCache.castSilhouette', () => {
  const frame = { x: 4, y: 8, width: 16, height: 32, offsetX: -8, offsetY: -27 };

  it('keeps only the frame top rows a head cast asks for, anchored where the whole frame is', () => {
    const cache = new TextureCache();
    const cropped = cache.castSilhouette(SOURCE, frame, 9);
    expect(cropped.frame.y).toBe(frame.y); // the kept rows are the top ones, so the anchor is unmoved
    expect(cropped.frame.height).toBe(9);
    expect(cropped.frame.width).toBe(frame.width);
    expect(isShadowTexture(cropped)).toBe(true);
  });
});
