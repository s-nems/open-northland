import { SHADOW_ALPHA } from '@open-northland/formats/atlas/bake';
import { sparseIndexedSheet } from '@open-northland/formats/atlas/sparse-sheet';
import { TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { isShadowTexture } from '../../../src/gpu/pixel-art/registry.js';
import * as drawable from '../../../src/gpu/textures/drawable-resource.js';
import { RecolouredPageSource } from '../../../src/gpu/textures/recoloured-pages.js';
import { SHADOW_BLUR_PADDING } from '../../../src/gpu/textures/soft-shadow-cache.js';
import { StageShadowCache } from '../../../src/gpu/textures/stage-shadow-cache.js';

const ALPHA = 3;
const RGBA = 4;
const COVERED = 255;
/** One row of four texels: three covered at rising thresholds, the last uncovered. */
const BYTES = [0, 100, 200, 50];
const COVERAGE = [COVERED, COVERED, COVERED, 0];
const frame: AtlasFrame = { x: 0, y: 0, width: BYTES.length, height: 1, offsetX: -2, offsetY: -1 };

function page(): RecolouredPageSource {
  const texels = new Uint8Array(BYTES.flatMap((byte, i) => [byte, COVERAGE[i] ?? 0]));
  return new RecolouredPageSource(sparseIndexedSheet(texels, BYTES.length, 1));
}

/** Each bake's image as put on its canvas. */
function captureBakes(): ImageData[] {
  const bakes: ImageData[] = [];
  vi.spyOn(drawable, 'readable2dContext').mockImplementation(
    (width, height) =>
      ({
        canvas: { width, height },
        createImageData: (w: number, h: number) => ({
          width: w,
          height: h,
          data: new Uint8ClampedArray(w * h * RGBA),
        }),
        putImageData: (image: ImageData) => bakes.push(image),
      }) as unknown as CanvasRenderingContext2D,
  );
  return bakes;
}

const alphas = (image: ImageData | undefined): number[] =>
  Array.from({ length: (image?.data.length ?? 0) / RGBA }, (_, i) => image?.data[i * RGBA + ALPHA] ?? 0);

afterEach(() => vi.restoreAllMocks());

describe('construction-stage shadows', () => {
  it('darken a covered texel once the threshold reaches its byte, as the silhouettes do', () => {
    const bakes = captureBakes();
    const cache = new StageShadowCache();
    const texture = cache.get(page(), frame, 100, false, 1);
    expect(alphas(bakes[0])).toEqual([SHADOW_ALPHA, SHADOW_ALPHA, 0, 0]);
    expect(texture !== null && isShadowTexture(texture)).toBe(true);
    // The same quantised threshold binds the same bake.
    expect(cache.get(page(), frame, 101, false, 2)).toBe(texture);
    expect(bakes).toHaveLength(1);
    cache.clear();
    expect(texture?.destroyed).toBe(true);
  });

  it('soften as the silhouettes do, grown by the blur and placed by a negative trim', () => {
    captureBakes();
    const cache = new StageShadowCache();
    const hard = cache.get(page(), frame, 255, false, 1);
    const soft = cache.get(page(), frame, 255, true, 1);
    expect(soft).not.toBe(hard);
    expect(soft?.trim).toMatchObject({
      x: -SHADOW_BLUR_PADDING,
      y: -SHADOW_BLUR_PADDING,
      width: frame.width + SHADOW_BLUR_PADDING * 2,
      height: frame.height + SHADOW_BLUR_PADDING * 2,
    });
    expect(soft?.orig).toMatchObject({ width: frame.width, height: frame.height });
    cache.clear();
  });

  it('soften within a frame budget, drawn hard until a later frame softens them', () => {
    captureBakes();
    // Two wholly covered frames, either of which softens within one frame's budget but not both.
    const SIDE = 400;
    const wide = new RecolouredPageSource(
      sparseIndexedSheet(new Uint8Array(SIDE * 2 * SIDE * 2).fill(COVERED), SIDE * 2, SIDE),
    );
    const left: AtlasFrame = { x: 0, y: 0, width: SIDE, height: SIDE, offsetX: 0, offsetY: 0 };
    const right: AtlasFrame = { ...left, x: SIDE };
    const reads = vi.spyOn(wide, 'readBox');
    const cache = new StageShadowCache();
    cache.beginFrame(true);
    const first = cache.get(wide, left, 255, true, 1);
    const standIn = cache.get(wide, right, 255, true, 1);
    // The turned-away frame read its texels for its hard bake only, not for a softened coverage.
    expect(reads).toHaveBeenCalledTimes(2);
    expect(first?.trim?.x).toBe(-SHADOW_BLUR_PADDING);
    expect([cache.deferrals, cache.deferredBakes]).toEqual([1, true]);
    expect(standIn).not.toBeNull();
    expect(cache.get(wide, right, 255, false, 1)).toBe(standIn);
    cache.beginFrame(true);
    expect(cache.get(wide, right, 255, true, 2)?.trim?.x).toBe(-SHADOW_BLUR_PADDING);
    expect(cache.deferredBakes).toBe(false);
    cache.clear();
  });

  it('draw nothing from a page without palette indices to read thresholds from', () => {
    captureBakes();
    expect(
      new StageShadowCache().get(new TextureSource({ width: 4, height: 1 }), frame, 255, false, 1),
    ).toBeNull();
  });
});
