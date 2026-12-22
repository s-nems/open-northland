import { colourIndexedSheet, GREY_ALPHA_INDEXED } from '@open-northland/formats/atlas/paletted-sheet';
import { sparseIndexedSheet } from '@open-northland/formats/atlas/sparse-sheet';
import type { GlTexture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { isIndexedSource, palettedLutOf, palettedRowOf } from '../../../src/gpu/pixel-art/registry.js';
import { PaletteRowsLut } from '../../../src/gpu/textures/palette-rows-lut.js';
import {
  colourRecolouredFrame,
  RECOLOURED_PAGE_UPLOADER,
  RELEASE_UNPACKED_MS,
  RecolouredPageSource,
  registerRecolouredFrames,
} from '../../../src/gpu/textures/recoloured-pages.js';
import { TextureCache } from '../../../src/gpu/textures/texture-cache.js';

const WIDTH = 7;
const HEIGHT = 5;
const RGB = 3;
const RGBA = 4;

/** Every (index, coverage) pair a sheet can hold, coverage 0 and partial among them. */
function syntheticSheet(): Uint8Array {
  const pixels = new Uint8Array(WIDTH * HEIGHT * 2);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    pixels[i * 2] = (i * 37) % 256;
    pixels[i * 2 + 1] = [0, 1, 128, 254, 255][i % 5] ?? 0;
  }
  return pixels;
}

const pageOf = (pixels: Uint8Array): RecolouredPageSource =>
  new RecolouredPageSource(sparseIndexedSheet(pixels, WIDTH, HEIGHT));

/** A page that tells the bytes of the options Pixi keeps from its construction. */
class OptionsPage extends RecolouredPageSource {
  keptOptionBytes(): number {
    return this.options.resource?.byteLength ?? 0;
  }
}

/** The bytes an upload of `page` hands WebGL. */
function upload(page: RecolouredPageSource): unknown {
  const gl = { texImage2D: vi.fn(), texSubImage2D: vi.fn(), pixelStorei: vi.fn(), UNPACK_ALIGNMENT: 1 };
  const glTexture = {
    target: 1,
    width: 0,
    height: 0,
    format: 2,
    type: 3,
    internalFormat: 4,
  } as unknown as GlTexture;
  RECOLOURED_PAGE_UPLOADER.upload(page, glTexture, gl as unknown as WebGL2RenderingContext, 2);
  return gl.texImage2D.mock.calls[0]?.[8];
}

function palette(seed: number): Uint8Array {
  return Uint8Array.from({ length: 256 * RGB }, (_, i) => (i * seed + 11) % 256);
}

const frameAt = (x: number, y: number, width: number, height: number): AtlasFrame => ({
  x,
  y,
  width,
  height,
  offsetX: 0,
  offsetY: 0,
});

describe('RecolouredPageSource', () => {
  it('is an indexed RG8 page holding the sheet bytes as they are', () => {
    const pixels = syntheticSheet();
    const page = pageOf(pixels);
    expect(page.format).toBe('rg8unorm');
    expect(page.readBox(0, 0, WIDTH, HEIGHT)).toEqual(pixels);
    expect(isIndexedSource(page)).toBe(true);
    // A straight-alpha label would make Pixi blend the premultiplied shader output again.
    expect(page.alphaMode).toBe('premultiply-alpha-on-upload');
  });

  it('uploads the texels it came with, or unpacks its sheet once they were released', () => {
    vi.useFakeTimers();
    try {
      const pixels = syntheticSheet();
      const sheet = sparseIndexedSheet(pixels, WIDTH, HEIGHT);
      const soon = new OptionsPage(sheet, pixels);
      const late = new RecolouredPageSource(sheet, pixels.slice());
      expect(upload(soon)).toBe(pixels);
      // Neither the page nor the options Pixi keeps hold the texels past the upload.
      expect(soon.resource.byteLength).toBe(0);
      expect(soon.keptOptionBytes()).toBe(0);
      vi.advanceTimersByTime(RELEASE_UNPACKED_MS);
      expect(late.resource.byteLength).toBe(0);
      expect(upload(late)).toEqual(pixels);
      expect(upload(soon)).toEqual(pixels);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('colourRecolouredFrame', () => {
  it('colours a frame exactly as the whole sheet is coloured for its RGBA page', () => {
    const pixels = syntheticSheet();
    const colours = palette(5);
    const whole = new Uint8Array(WIDTH * HEIGHT * RGBA);
    colourIndexedSheet(pixels, GREY_ALPHA_INDEXED, colours, whole);
    const frame = frameAt(2, 1, 4, 3);
    const out = new Uint8Array(frame.width * frame.height * RGBA);
    colourRecolouredFrame(pageOf(pixels), frame, colours, out);
    for (let y = 0; y < frame.height; y++) {
      const row = whole.subarray(
        ((frame.y + y) * WIDTH + frame.x) * RGBA,
        ((frame.y + y) * WIDTH + frame.x + frame.width) * RGBA,
      );
      expect(Array.from(out.subarray(y * frame.width * RGBA, (y + 1) * frame.width * RGBA))).toEqual(
        Array.from(row),
      );
    }
  });
});

describe('TextureCache over a recoloured page', () => {
  it('draws each stem through its own LUT row, off the prescaled pages', () => {
    const page = pageOf(syntheticSheet());
    const lut = new PaletteRowsLut();
    const cache = new TextureCache();
    cache.setRecolourLut(lut);
    const one = frameAt(0, 0, 3, 3);
    const two = frameAt(0, 0, 3, 3);
    registerRecolouredFrames([one], palette(3));
    registerRecolouredFrames([two], palette(7));
    const a = cache.get(page, one);
    const b = cache.get(page, two);
    expect(a.source).toBe(page);
    expect(palettedLutOf(a)).toBe(lut.source);
    expect(palettedRowOf(a)).toBe(0);
    expect(palettedRowOf(b)).toBe(1);
    expect(palettedRowOf(cache.cropped(page, two, 1))).toBe(1);
    expect(cache.pageSources().has(page)).toBe(false);
    expect(cache.recolourRow(page, two)).toBe(1);
  });
});
