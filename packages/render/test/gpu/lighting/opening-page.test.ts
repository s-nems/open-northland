import { TextureSource } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bodyLights } from '../../../src/data/lighting/night-openings.js';
import type { AtlasFrame } from '../../../src/data/sprites/index.js';
import { OpeningPages } from '../../../src/gpu/lighting/opening-page.js';
import { markPixelArtSource } from '../../../src/gpu/pixel-art/registry.js';
import * as drawable from '../../../src/gpu/textures/drawable-resource.js';
import { useOpaquePages } from '../../support/canvas.js';

const HOUSE = 200;
const frame = (size = HOUSE): AtlasFrame => ({
  x: 0,
  y: 0,
  width: size,
  height: size,
  offsetX: 0,
  offsetY: 0,
});
/** A window that fills its body, so its picture is the body's size. */
const lights = (size = HOUSE) =>
  bodyLights([{ kind: 'window', panes: 'light', outline: [0, 0, size, 0, size, size, 0, size] }]);
const page = () => new TextureSource({ width: 512, height: 512, scaleMode: 'nearest' });

describe('OpeningPages', () => {
  beforeEach(() => useOpaquePages());
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('paints two bodies a frame at most, and each only once', () => {
    const pages = new OpeningPages();
    const source = page();
    const ofHouse = lights();
    const frames = [frame(), frame(), frame()] as const;
    pages.beginFrame();
    const [first, second, third] = frames.map((f) => pages.get({ source, frame: f }, ofHouse));
    expect([first?.length, second?.length, third]).toEqual([1, 1, undefined]);
    pages.beginFrame();
    expect(pages.get({ source, frame: frames[2] }, ofHouse)).toHaveLength(1);
    expect(pages.get({ source, frame: frames[0] }, ofHouse)).toBe(first);
  });

  it('lays the pictures of bodies beside each other on one page, in rows', () => {
    const pages = new OpeningPages();
    const source = page();
    const at = Array.from({ length: 6 }, () => {
      pages.beginFrame();
      return pages.get({ source, frame: frame() }, lights())?.[0]?.texture;
    });
    expect(new Set(at.map((texture) => texture?.source)).size).toBe(1);
    // Five pictures of 200 px and their gaps fill a row of 1024.
    expect(at.map((texture) => [texture?.frame.x, texture?.frame.y])).toEqual([
      [0, 0],
      [201, 0],
      [402, 0],
      [603, 0],
      [804, 0],
      [0, 201],
    ]);
  });

  it('follows the sampling its body page is flipped to after it was painted', () => {
    const pages = new OpeningPages();
    const source = page();
    markPixelArtSource(source);
    const [picture] = pages.get({ source, frame: frame() }, lights()) ?? [];
    expect(picture?.texture.source.scaleMode).toBe('nearest');
    source.scaleMode = 'linear';
    pages.beginFrame();
    expect(picture?.texture.source.scaleMode).toBe('linear');
  });

  it('leaves a body dark whose page cannot be read, without asking again', () => {
    const pages = new OpeningPages();
    const layer = { source: page(), frame: frame() };
    const ofHouse = lights();
    const context = vi.spyOn(drawable, 'readable2dContext').mockImplementation(() => {
      return {
        drawImage: () => {
          throw new DOMException('closed');
        },
        getImageData: () => null,
      } as unknown as CanvasRenderingContext2D;
    });
    expect(pages.get(layer, ofHouse)).toEqual([]);
    const asked = context.mock.calls.length;
    pages.beginFrame();
    expect(pages.get(layer, ofHouse)).toEqual([]);
    expect(context).toHaveBeenCalledTimes(asked);
  });

  it('frees its pages and pictures', () => {
    const pages = new OpeningPages();
    const [picture] = pages.get({ source: page(), frame: frame() }, lights()) ?? [];
    const own = picture?.texture.source;
    pages.destroy();
    expect([picture?.texture.destroyed, own?.destroyed]).toEqual([true, true]);
  });
});
