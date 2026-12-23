import { Texture, TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { AtlasFrame, BuildTimeSheet } from '../../../src/data/sprites/index.js';
import { isMagnifiedTexture, markPixelArtSource } from '../../../src/gpu/pixel-art/registry.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';

const SOURCE = new TextureSource({ width: 64, height: 64 });
const FRAME: AtlasFrame = { x: 10, y: 20, width: 30, height: 40, offsetX: 0, offsetY: 0 };

describe('TextureCache.cropped', () => {
  it('keeps only the bottom rows - crops hiddenTop pixels off the TOP of the frame', () => {
    const cache = new TextureCache();
    const tex = cache.cropped(SOURCE, FRAME, 12);
    expect(tex.frame.x).toBe(FRAME.x);
    expect(tex.frame.y).toBe(FRAME.y + 12);
    expect(tex.frame.width).toBe(FRAME.width);
    expect(tex.frame.height).toBe(FRAME.height - 12);
  });
});

describe('TextureCache.revealed', () => {
  const TIMES: BuildTimeSheet = { width: 64, height: 64, values: new Uint8Array(64 * 64) };

  it('returns the plain full frame at threshold 255 (fully revealed, no bake)', () => {
    const cache = new TextureCache();
    expect(cache.revealed(SOURCE, FRAME, TIMES, 255, 1)).toBe(cache.get(SOURCE, FRAME));
  });

  it('returns null when the atlas pixels are not CPU-readable (the caller falls back to the crop)', () => {
    // A bare TextureSource has no drawable resource, so no canvas bake is possible headless.
    expect(new TextureCache().revealed(SOURCE, FRAME, TIMES, 100, 1)).toBeNull();
  });
});

describe('TextureCache.adopt', () => {
  it('serves an app-loaded pixel-art texture as a world page that magnifies like the atlas sprites', () => {
    const page = new TextureSource({ width: 24, height: 23 });
    markPixelArtSource(page);
    const texture = new Texture({ source: page });
    const cache = new TextureCache();
    cache.adopt(texture);
    expect(cache.pageSources().has(page)).toBe(true);
    expect(isMagnifiedTexture(texture)).toBe(true);
    cache.clear();
    expect(texture.destroyed).toBe(false);
  });
});

describe('TextureCache.clear', () => {
  it('destroys the cached textures, not just the map entries', () => {
    const cache = new TextureCache();
    const full = cache.get(SOURCE, FRAME);
    const crop = cache.cropped(SOURCE, FRAME, 12);
    cache.clear();
    expect(full.destroyed).toBe(true);
    expect(crop.destroyed).toBe(true);
  });

  it('hangs no resize listener per view on the page, so tearing down many views stays linear', () => {
    const page = new TextureSource({ width: 64, height: 64 });
    const lut = new TextureSource({ width: 4, height: 1 });
    const before = page.listenerCount('resize');
    const cache = new TextureCache();
    const frames = Array.from({ length: 8 }, (_, i): AtlasFrame => ({ ...FRAME, x: i }));
    for (const frame of frames) {
      cache.unmagnified(cache.get(page, frame));
      cache.cropped(page, frame, 3);
      cache.grownView(cache.castSilhouette(page, frame), 2);
      cache.palettedCropped(page, frame, lut, 3);
      cache.palettedFrame(page, frame, lut);
    }
    expect(page.listenerCount('resize')).toBe(before);
    cache.clear();
    expect(page.listenerCount('resize')).toBe(before);
  });

  it('leaves the shared atlas page alive - the renderer borrows it, the app owns it', () => {
    const page = new TextureSource({ width: 64, height: 64 });
    const cache = new TextureCache();
    cache.get(page, FRAME);
    cache.clear();
    expect(page.destroyed).toBe(false);
  });
});
