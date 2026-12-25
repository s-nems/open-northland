import { ATLAS_PALETTE_BYTES } from '@open-northland/formats/atlas/paletted-sheet';
import { sparseIndexedSheet } from '@open-northland/formats/atlas/sparse-sheet';
import type { TextureSource } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { BuildingTextureCache } from '../../../src/gpu/textures/building-texture-cache.js';
import * as drawable from '../../../src/gpu/textures/drawable-resource.js';
import { ErasedFrameCache } from '../../../src/gpu/textures/erased-frame-cache.js';
import {
  RecolouredPageSource,
  registerRecolouredFrames,
} from '../../../src/gpu/textures/recoloured-pages.js';
import { StageShadowCache } from '../../../src/gpu/textures/stage-shadow-cache.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';
import { WorldChrome } from '../../../src/gpu/world-renderer/world-chrome.js';

const SIDE = 4;
const RGBA = 4;
/** Half revealed: a reveal bake of its own rather than the whole frame. */
const THRESHOLD = 100;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mockCanvas(): void {
  const image = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * RGBA),
  });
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
  vi.spyOn(drawable, 'readable2dContext').mockImplementation(
    (width, height) =>
      ({
        canvas: { width, height },
        createImageData: image,
        getImageData: () => image(width, height),
        putImageData: vi.fn(),
        clearRect: vi.fn(),
        drawImage: vi.fn(),
      }) as unknown as CanvasRenderingContext2D,
  );
}

function stem(): { page: RecolouredPageSource; frame: AtlasFrame } {
  const frame = { x: 0, y: 0, width: SIDE, height: SIDE, offsetX: 0, offsetY: 0 };
  registerRecolouredFrames([frame], new Uint8Array(ATLAS_PALETTE_BYTES));
  return {
    page: new RecolouredPageSource(sparseIndexedSheet(new Uint8Array(SIDE * SIDE * 2), SIDE, SIDE)),
    frame,
  };
}

/** The filters Pixi is told to set on the uploaded texture of `source`, from now on. */
function filtersSet(source: TextureSource | undefined): string[] {
  const filters: string[] = [];
  source?.on('styleChange', () => filters.push(source.scaleMode));
  return filters;
}

describe('a page sampling flip', () => {
  const COPIES: Record<
    string,
    () => (page: RecolouredPageSource, frame: AtlasFrame) => TextureSource | undefined
  > = {
    'a plain building copy': () => {
      const cache = new BuildingTextureCache({ enhanced: false });
      return (page, frame) => cache.get(page, frame)?.source;
    },
    'an erased copy': () => {
      const cache = new ErasedFrameCache();
      const region = [{ minX: 0, minY: 0, maxX: 1, maxY: 1 }];
      return (page, frame) => cache.get(page, frame, region, { scale: 1 })?.source;
    },
    'a construction-stage copy': () => {
      const cache = new TextureCache();
      const times = { width: SIDE, height: SIDE, values: new Uint8Array(SIDE * SIDE) };
      return (page, frame) => cache.revealed(page, frame, times, THRESHOLD, 1)?.source;
    },
    'a hard stage shadow': () => {
      const cache = new StageShadowCache();
      return (page, frame) => cache.get(page, frame, THRESHOLD, false, 1)?.source;
    },
  };

  it.each(Object.entries(COPIES))('reaches the uploaded texture of %s', (_name, open) => {
    mockCanvas();
    const { page, frame } = stem();
    const copyOf = open();
    const filters = filtersSet(copyOf(page, frame));
    page.scaleMode = 'linear';
    copyOf(page, frame);
    copyOf(page, frame);
    page.scaleMode = 'nearest';
    copyOf(page, frame);
    expect(filters).toEqual(['linear', 'nearest']);
  });

  it('reaches a coloured copy whose holder never asks for it again', () => {
    mockCanvas();
    const { page, frame } = stem();
    const textures = new TextureCache();
    const filters = filtersSet(textures.colouredView(page, frame).source);
    const chrome = new WorldChrome(textures, false);
    chrome.applyWorldSampling(0.5);
    chrome.applyWorldSampling(1);
    expect(filters).toEqual(['linear', 'nearest']);
  });
});
