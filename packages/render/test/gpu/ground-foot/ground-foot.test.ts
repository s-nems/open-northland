import { type Sprite, Texture, TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrawItem } from '../../../src/data/scene/index.js';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { analyseFoot, type FootAnalysis } from '../../../src/gpu/ground-foot/foot-analysis.js';
import { sinkBody } from '../../../src/gpu/ground-foot/foot-bakes.js';
import type { GroundColours } from '../../../src/gpu/ground-foot/foot-ground.js';
import { FOOT_OVERLAY_STRIPS, GroundedFootCache } from '../../../src/gpu/ground-foot/grounded-foot-cache.js';
import { LayerBinder } from '../../../src/gpu/sprite-pool/bind-layers.js';
import type { ResolvedLayer } from '../../../src/gpu/sprite-pool/layers/resolved-layer.js';
import { createPooled } from '../../../src/gpu/sprite-pool/pooled-entity.js';
import * as drawable from '../../../src/gpu/textures/drawable-resource.js';
import { SoftShadowCache } from '../../../src/gpu/textures/soft-shadow-cache.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const W = 40;
const H = 40;
const WALL_BOTTOM = 29;
const GRASS = 0x50731e;
const WALL = [200, 180, 160] as const;

type Box = readonly [x0: number, y0: number, x1: number, y1: number, rgb?: readonly number[]];

/** A `W`×`H` straight-alpha RGBA frame with opaque boxes painted on a clear ground. */
function art(...boxes: readonly Box[]): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(W * H * 4);
  for (const [x0, y0, x1, y1, rgb = WALL] of boxes) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++)
        pixels.set([rgb[0] ?? 0, rgb[1] ?? 0, rgb[2] ?? 0, 255], (y * W + x) * 4);
    }
  }
  return pixels;
}

const WALL_BOX: Box = [5, 10, 34, WALL_BOTTOM];

function analysed(pixels: Uint8ClampedArray): FootAnalysis {
  const a = analyseFoot(pixels, W, 0, 0, W, H);
  if (a === null) throw new Error('expected a ground line');
  return a;
}

const FRAME: AtlasFrame = { x: 0, y: 0, width: W, height: H, offsetX: -W / 2, offsetY: -H };

/** One ground colour everywhere, or none. */
const flat = (colour: number | undefined): GroundColours => ({ pointAt: () => colour });

const luma = ([r = 0, g = 0, b = 0]: readonly number[]): number => r * 0.299 + g * 0.587 + b * 0.114;

describe('GroundedFootCache', () => {
  const source = new TextureSource({ resource: {} as never, width: W, height: H });

  function mockFrames(pixels: Uint8ClampedArray): void {
    vi.spyOn(drawable, 'isDrawableResource').mockReturnValue(true);
    vi.spyOn(drawable, 'readable2dContext').mockImplementation(
      (width, height) =>
        ({
          canvas: { width, height },
          drawImage: vi.fn(),
          getImageData: () => ({ data: pixels.slice() }),
          putImageData: vi.fn(),
        }) as unknown as CanvasRenderingContext2D,
    );
    vi.stubGlobal(
      'ImageData',
      class {
        constructor(
          readonly data: Uint8ClampedArray,
          readonly width: number,
          readonly height: number,
        ) {}
      },
    );
  }

  it('draws every foot as the original until it has ground', () => {
    mockFrames(art(WALL_BOX));
    const cache = new GroundedFootCache();
    expect(cache.overlaysAt(source, FRAME, 1, 0, 0)).toBeNull();
    cache.setGround(flat(GRASS));
    const overlays = cache.overlaysAt(source, FRAME, 1, 0, 0);
    expect(overlays?.shade).not.toBeNull();
    expect(overlays?.cover).not.toBeNull();
    // Each overlay comes as a few strips of its box, views of one canvas framed like the body frame.
    for (const overlay of [overlays?.shade, overlays?.cover]) {
      expect(overlay?.length).toBeGreaterThan(0);
      expect(overlay?.length).toBeLessThanOrEqual(FOOT_OVERLAY_STRIPS);
      for (const strip of overlay ?? []) {
        expect(strip.source).toBe(overlay?.[0]?.source);
        expect([strip.orig.width, strip.orig.height]).toEqual([FRAME.width, FRAME.height]);
      }
    }
    // A second foot on like ground shares the bake.
    expect(cache.overlaysAt(source, FRAME, 1, 100, 50)).toBe(overlays);
    cache.setGround(null);
    expect(cache.overlaysAt(source, FRAME, 1, 0, 0)).toBeNull();
  });
});

describe('TextureCache ground switch', () => {
  it('opens only its first frame unbudgeted', () => {
    const feet = vi.spyOn(GroundedFootCache.prototype, 'beginFrame');
    const shadows = vi.spyOn(SoftShadowCache.prototype, 'beginFrame');
    const cache = new TextureCache();
    cache.beginFrame();
    cache.beginFrame();
    expect(feet.mock.calls).toEqual([[false], [true]]);
    expect(shadows.mock.calls).toEqual([[false], [true]]);
  });
});

describe('grounded bind', () => {
  const page = new TextureSource({ width: W, height: H });
  const layers: ResolvedLayer[] = [
    {
      source: page,
      frame: FRAME,
      scale: 1,
      boundsExempt: true,
      shadow: true,
      groundFoot: 'shade',
      footStrip: 0,
    },
    { source: page, frame: FRAME, scale: 1, groundFoot: 'body' },
    { source: page, frame: FRAME, scale: 1, boundsExempt: true, groundFoot: 'cover', footStrip: 0 },
  ];
  const item: DrawItem = { ref: 1, kind: 'building', x: 10, y: 50, depth: 0, lift: 6 };
  const frame = { camera: { offsetX: 0, offsetY: 0 }, screenW: 800, screenH: 600 };

  it('sets the foot at the lifted feet and keeps its overlays out of picking', () => {
    const cache = new TextureCache();
    const parts = { shade: new Texture(), body: new Texture(), cover: new Texture() } as const;
    const grounded = vi.spyOn(cache, 'groundedPart').mockImplementation((part) => parts[part]);
    const pe = createPooled('building', undefined);
    new LayerBinder(cache, undefined).bind(pe, item, layers, frame, 1);
    expect(grounded).toHaveBeenCalledWith('cover', page, FRAME, 1, 10, 44, false, 0);
    const sprites = pe.container.children as Sprite[];
    expect(sprites.map((s) => [s.visible, s.texture])).toEqual([
      [true, parts.shade],
      [true, parts.body],
      [true, parts.cover],
    ]);
    if (pe.paletted) throw new Error('expected a plain entity');
    expect(pe.pickExempt).toEqual([true, false, true]);
  });

  it('draws the overlays again after a frame the placeholder stood in for', () => {
    const cache = new TextureCache();
    const parts = { shade: new Texture(), body: new Texture(), cover: new Texture() } as const;
    vi.spyOn(cache, 'groundedPart').mockImplementation((part) => parts[part]);
    const pe = createPooled('building', undefined);
    const binder = new LayerBinder(cache, undefined);
    binder.bind(pe, item, layers, frame, 1);
    binder.bind(pe, item, null, frame, 2);
    binder.bind(pe, item, layers, frame, 3);
    const drawn = (s: Sprite): boolean => s.visible && s.alpha > 0;
    expect((pe.sprites as Sprite[]).map((s) => [drawn(s), s.texture])).toEqual([
      [true, parts.shade],
      [true, parts.body],
      [true, parts.cover],
    ]);
  });
});

describe('foot bakes', () => {
  it('darkens the wall toward its contact', () => {
    const pixels = art(WALL_BOX);
    const a = analysed(pixels.slice());
    sinkBody(pixels, W, 0, 0, a);
    const x = 20;
    const foot = a.footRow[x] ?? 0;
    const atFoot = luma([...pixels.subarray((foot * W + x) * 4)]);
    const high = luma([...pixels.subarray((12 * W + x) * 4)]);
    expect(atFoot).toBeLessThan(high * 0.6);
    expect(pixels[(WALL_BOTTOM * W + x) * 4 + 3]).toBeLessThan(255);
  });
});
