import { Texture, TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  hasPrescaledPages,
  isMagnifiedTexture,
  markMagnifiedTexture,
  markPixelArtSource,
  prescaledPageOf,
  setPixelArtMagnification,
  setPrescaledPage,
  setWorldShadowStyle,
} from '../../../src/gpu/pixel-art/registry.js';

// The mode is module-global and the worker shares modules across files.
afterEach(() => {
  setPixelArtMagnification('off');
  setWorldShadowStyle(null);
});

describe('pixel-art registry', () => {
  it('magnifies only textures minted from a marked page', () => {
    const page = new TextureSource({ width: 8, height: 8 });
    const other = new TextureSource({ width: 8, height: 8 });
    markPixelArtSource(page);
    const fromPage = new Texture({ source: page });
    const fromOther = new Texture({ source: other });
    const bake = new Texture({ source: other });
    markMagnifiedTexture(fromPage);
    markMagnifiedTexture(fromOther);
    markMagnifiedTexture(bake, page); // a bake derived from the marked page
    expect(isMagnifiedTexture(fromPage)).toBe(true);
    expect(isMagnifiedTexture(fromOther)).toBe(false);
    expect(isMagnifiedTexture(bake)).toBe(true);
    fromPage.destroy();
    fromOther.destroy();
    bake.destroy();
    page.destroy();
    other.destroy();
  });

  it('lends a page its prescaled twin until the twin is withdrawn', () => {
    const page = new TextureSource({ width: 8, height: 8 });
    const twin = new TextureSource({ width: 16, height: 16 });
    expect(hasPrescaledPages()).toBe(false);
    setPrescaledPage(page, twin);
    setPrescaledPage(page, twin); // a repeat registers one twin, not two
    expect(prescaledPageOf(page)).toBe(twin);
    expect(hasPrescaledPages()).toBe(true);
    setPrescaledPage(page, null);
    expect(prescaledPageOf(page)).toBeUndefined();
    expect(hasPrescaledPages()).toBe(false);
    page.destroy();
    twin.destroy();
  });
});
