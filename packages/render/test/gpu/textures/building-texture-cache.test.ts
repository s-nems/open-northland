import { Sprite, TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrawItem } from '../../../src/data/scene/index.js';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { markPixelArtSource } from '../../../src/gpu/pixel-art/registry.js';
import { LayerBinder } from '../../../src/gpu/sprite-pool/bind-layers.js';
import type { ResolvedLayer } from '../../../src/gpu/sprite-pool/layers/resolved-layer.js';
import * as alphaMask from '../../../src/gpu/sprite-pool/picking/alpha-mask.js';
import { pixelHit } from '../../../src/gpu/sprite-pool/picking/pick.js';
import { createPooled } from '../../../src/gpu/sprite-pool/pooled-entity.js';
import * as drawable from '../../../src/gpu/textures/drawable-resource.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { WrittenPageSource } from '../../../src/gpu/textures/written-page-source.js';
import { pixelMask } from '../../support/alpha-mask.js';

afterEach(() => vi.restoreAllMocks());

const FRAME: AtlasFrame = {
  x: 20,
  y: 30,
  width: 10,
  height: 12,
  offsetX: -5,
  offsetY: -9,
  selectionEllipse: { cx: 5, cy: 10, rx: 4, ry: 2 },
};

function mockCanvas(): ReturnType<typeof vi.fn> {
  const drawImage = vi.fn();
  vi.spyOn(drawable, 'isDrawableResource').mockReturnValue(true);
  vi.spyOn(drawable, 'readable2dContext').mockImplementation(
    (width, height) =>
      ({
        canvas: { width, height },
        drawImage,
        getImageData: () => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: vi.fn(),
      }) as unknown as CanvasRenderingContext2D,
  );
  return drawImage;
}

describe('building frame cache', () => {
  it('isolates the atlas frame at native resolution, caches once, and releases only owned sources', () => {
    const drawImage = mockCanvas();
    const page = new TextureSource({ width: 64, height: 64, scaleMode: 'nearest' });
    const cache = new TextureCache();
    const original = cache.get(page, FRAME);
    const texture = cache.getBuilding(page, FRAME);
    expect(drawImage).toHaveBeenCalledWith(page.resource, 20, 30, 10, 12, 2, 2, 10, 12);
    expect(texture).not.toBe(original);
    expect(texture.source.autoGenerateMipmaps).toBe(true);
    expect(texture.source.scaleMode).toBe('linear');
    expect(texture.source.width).toBe(14);
    expect(texture.source.height).toBe(16);
    expect(cache.getBuilding(page, FRAME)).toBe(texture);
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(page.autoGenerateMipmaps).toBe(false);
    expect(page.scaleMode).toBe('nearest');
    expect(cache.get(page, FRAME)).toBe(original);
    const sprite = new Sprite(texture);
    expect(sprite.width).toBe(10);
    expect(sprite.height).toBe(12);
    expect(sprite.visualBounds).toMatchObject({ minX: -0, minY: -0, maxX: 10, maxY: 12 });
    expect(texture.frame).toMatchObject({ x: 2, y: 2, width: 10, height: 12 });
    sprite.destroy();
    const ownedSource = texture.source;
    cache.clear();
    expect(texture.destroyed).toBe(true);
    expect(ownedSource.destroyed).toBe(true);
    expect(page.destroyed).toBe(false);
    page.destroy();
  });

  it('bypasses authored mipmapped sources, oversized frames, and unreadable resources', () => {
    const cache = new TextureCache();
    const page = new TextureSource({ width: 2048, height: 2048 });
    expect(cache.getBuilding(page, FRAME)).toBe(cache.get(page, FRAME));
    const drawImage = mockCanvas();
    const ownedPage = new TextureSource({ width: 64, height: 64, autoGenerateMipmaps: true });
    expect(cache.getBuilding(ownedPage, FRAME)).toBe(cache.get(ownedPage, FRAME));
    const suppliedMips = new TextureSource({ width: 64, height: 64, mipLevelCount: 7 });
    expect(cache.getBuilding(suppliedMips, FRAME)).toBe(cache.get(suppliedMips, FRAME));
    const oversized = { ...FRAME, width: 1100, height: 1100 };
    expect(cache.getBuilding(page, oversized)).toBe(cache.get(page, oversized));
    expect(drawImage).not.toHaveBeenCalled();
    cache.clear();
    page.destroy();
    ownedPage.destroy();
    suppliedMips.destroy();
  });

  it('never hands a prescaler a page rewritten in place, even one served as a pixel-art world page', () => {
    const cache = new TextureCache();
    const canvas = { width: 64, height: 64 } as unknown as HTMLCanvasElement;
    const rewritten = new WrittenPageSource(canvas);
    markPixelArtSource(rewritten);
    cache.get(rewritten, { ...FRAME });
    expect(cache.pageSources().has(rewritten)).toBe(true);
    expect(cache.isPrescalable(rewritten)).toBe(false);
    cache.clear();
    rewritten.destroy();
  });

  it('caps GPU storage including the mip chain without evicting textures retained by sprites', () => {
    const drawImage = mockCanvas();
    const cache = new TextureCache();
    const page = new TextureSource({ width: 2048, height: 2048 });
    // A padded 1024-square mip chain is 5,592,404 bytes: six fit in 32 MiB, seven do not.
    const frames = Array.from({ length: 7 }, () => ({ ...FRAME, width: 1020, height: 1020 }));
    const textures = frames.map((frame) => cache.getBuilding(page, frame));
    expect(drawImage).toHaveBeenCalledTimes(6);
    expect(textures[6]?.source).toBe(page);
    expect(textures[0]?.destroyed).toBe(false);
    cache.clear();
    expect(textures[0]?.destroyed).toBe(true);
    page.destroy();
  });
});

describe('building sampling bind', () => {
  it('toggles the existing sprite back to its atlas while retaining offsets, picking bounds and selection', () => {
    mockCanvas();
    const page = new TextureSource({ width: 64, height: 64 });
    const cache = new TextureCache();
    const binder = new LayerBinder(cache, undefined);
    const pe = createPooled('building', undefined);
    const item: DrawItem = { ref: 1, kind: 'building', x: 0, y: 0, depth: 0 };
    const layer: ResolvedLayer = { source: page, frame: FRAME, scale: 2 };
    const frame = { camera: { offsetX: 0, offsetY: 0 }, screenW: 800, screenH: 600 };
    binder.bind(pe, item, [layer], { ...frame, enhancedSampling: true }, 1);
    const sprite = pe.container.children[0] as Sprite;
    expect(sprite.texture.source).not.toBe(page);
    expect(sprite.position).toMatchObject({ x: -10, y: -18 });
    expect(pe.bounds).toEqual({ minX: -10, minY: -18, maxX: 10, maxY: 6 });
    expect(pe.selectionEllipse).toEqual({ cx: 0, cy: 2, rx: 8, ry: 4 });
    const rgba = new Uint8ClampedArray(14 * 16 * 4);
    rgba[(2 * 14 + 2) * 4 + 3] = 255;
    vi.spyOn(alphaMask, 'alphaMaskOf').mockReturnValue(pixelMask(rgba, 14, 16));
    expect(pixelHit(pe, 1, -10, -18)).toBe(true);
    expect(pixelHit(pe, 1, -8, -18)).toBe(false);
    binder.bind(pe, item, [layer], { ...frame, enhancedSampling: false }, 2);
    expect(sprite.texture).toBe(cache.get(page, FRAME));
    expect(pe.bounds).toEqual({ minX: -10, minY: -18, maxX: 10, maxY: 6 });
    pe.container.destroy({ children: true });
    cache.clear();
    page.destroy();
  });
});
