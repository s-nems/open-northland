import { BufferImageSource, type GlRenderingContext, GlTexture, type TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { GroundPageArray } from '../../../src/gpu/terrain/page-arrays.js';

const PAGE_SIZE = 4;
/** More pages than the array allocates room for when it first uploads three. */
const PAGES_PAST_ROOM = 12;

const page = (): TextureSource =>
  new BufferImageSource({
    resource: new Uint8Array(PAGE_SIZE * PAGE_SIZE * 4),
    width: PAGE_SIZE,
    height: PAGE_SIZE,
  });

/** A GL context that records the array's allocations (their layer counts) and the layers it uploads. */
function recordingGl(): { gl: GlRenderingContext; allocated: number[]; uploaded: number[] } {
  const allocated: number[] = [];
  const uploaded: number[] = [];
  const gl = {
    TEXTURE_2D_ARRAY: 0x8c1a,
    UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,
    texImage3D: (_target: number, level: number, _format: number, _w: number, _h: number, depth: number) => {
      if (level === 0) allocated.push(depth);
    },
    texSubImage3D: (_target: number, _level: number, _x: number, _y: number, layer: number) => {
      uploaded.push(layer);
    },
    pixelStorei: () => undefined,
  };
  return { gl: gl as unknown as GlRenderingContext, allocated, uploaded };
}

describe('GroundPageArray', () => {
  it('uploads each page once a mesh drawing it is wanted, and all of them again once it outgrows its layers', () => {
    const pages = Array.from({ length: PAGES_PAST_ROOM }, page);
    const [first] = pages;
    if (first === undefined) throw new Error('no page');
    const array = new GroundPageArray(first);
    const texture = new GlTexture({} as WebGLTexture);
    const { gl, allocated, uploaded } = recordingGl();
    expect(pages.slice(0, 3).map((held) => array.layerOf(held))).toEqual([0, 1, 2]);
    array.want([0, 2]);
    array.upload(texture, gl);
    array.upload(texture, gl);
    expect(uploaded).toEqual([0, 2]);
    array.want([1, 2]);
    array.upload(texture, gl);
    expect(uploaded).toEqual([0, 2, 1]);
    expect(allocated).toHaveLength(1);
    const [room = 0] = allocated;
    // Pages past the room it allocated: the next upload allocates anew and uploads every wanted page.
    for (const held of pages.slice(3)) array.layerOf(held);
    expect(pages.length).toBeGreaterThan(room);
    array.want([room]);
    array.upload(texture, gl);
    expect(allocated).toHaveLength(2);
    expect(allocated[1]).toBeGreaterThanOrEqual(pages.length);
    expect(uploaded.slice(3).sort((a, b) => a - b)).toEqual([0, 1, 2, room]);
  });

  it('takes only pages of its own shape', () => {
    const array = new GroundPageArray(page());
    const larger = new BufferImageSource({
      resource: new Uint8Array(64),
      width: 2 * PAGE_SIZE,
      height: PAGE_SIZE,
    });
    expect(array.accepts(page())).toBe(true);
    expect(array.accepts(larger)).toBe(false);
  });
});
