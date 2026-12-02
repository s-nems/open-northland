import { encodePng } from '@open-northland/formats/png';
import { ASSET_MAX_BYTES, MAX_PICTURE_SIDE } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { ANIMATION_FLAG, vp8, vp8l, vp8x, webpFile } from '../../../../map-format/test/support/webp.js';
import { shownMapPicture, wholeMapPicture } from '../../../src/content/map-source/picture.js';
import { pictureOf } from '../../support/map-envelope.js';
import { pngHeaded } from '../../support/png-head.js';

const SIDE = 4;
/** Where a PNG's header chunk holds its width. */
const PNG_WIDTH_AT = 16;
const opaque = (width: number, height: number) =>
  encodePng({ width, height, rgba: new Uint8Array(width * height * 4).fill(255) });

it('refuses a picture without its signature, its image data or its end', async () => {
  const valid = await encodePng({ width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) });
  expect(wholeMapPicture(valid)).toBe(true);
  expect(wholeMapPicture(valid.slice(0, 8))).toBe(false);
  expect(wholeMapPicture(valid.slice(0, -1))).toBe(false);
  const unsigned = valid.slice();
  unsigned[0] = 0;
  expect(wholeMapPicture(unsigned)).toBe(false);
});

describe('a stored picture a menu shows', () => {
  it('takes a whole PNG and a still WebP within the caps', async () => {
    expect(shownMapPicture('image/png', await opaque(SIDE, SIDE))).toBe(true);
    expect(shownMapPicture('image/webp', webpFile([vp8(SIDE, SIDE)]))).toBe(true);
    expect(shownMapPicture('image/webp', webpFile([vp8l(MAX_PICTURE_SIDE, 1)]))).toBe(true);
  });

  it('refuses a side past the cap, or none, and bytes past the cap', async () => {
    expect(shownMapPicture('image/webp', webpFile([vp8l(MAX_PICTURE_SIDE + 1, 1)]))).toBe(false);
    expect(shownMapPicture('image/webp', webpFile([vp8(0, SIDE)]))).toBe(false);
    expect(shownMapPicture('image/webp', webpFile([vp8(SIDE, 0)]))).toBe(false);
    expect(shownMapPicture('image/png', pngHeaded(0, SIDE))).toBe(false);
    // A whole PNG whose header names no width.
    const flat = (await opaque(1, 1)).slice();
    new DataView(flat.buffer).setUint32(PNG_WIDTH_AT, 0);
    expect(shownMapPicture('image/png', flat)).toBe(false);
    const cap = ASSET_MAX_BYTES['image/png'];
    expect(shownMapPicture('image/png', pictureOf(cap))).toBe(true);
    expect(shownMapPicture('image/png', pictureOf(cap + 1))).toBe(false);
  });

  it('refuses a file of another type than its name, a cut-short PNG and a WebP no menu draws still', async () => {
    const png = await opaque(SIDE, SIDE);
    expect(shownMapPicture('image/webp', png)).toBe(false);
    expect(shownMapPicture('image/png', webpFile([vp8(SIDE, SIDE)]))).toBe(false);
    expect(shownMapPicture('image/png', png.slice(0, -1))).toBe(false);
    expect(shownMapPicture('image/webp', webpFile([vp8x(SIDE, SIDE, ANIMATION_FLAG), vp8(SIDE, SIDE)]))).toBe(
      false,
    );
    // A bitstream larger than the canvas its header names.
    expect(shownMapPicture('image/webp', webpFile([vp8x(SIDE, SIDE), vp8(SIDE + 1, SIDE)]))).toBe(false);
  });
});
