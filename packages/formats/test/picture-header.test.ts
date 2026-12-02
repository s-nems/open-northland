import { describe, expect, it } from 'vitest';
import { pictureHeader } from '../src/picture-header.js';

const WIDTH = 3000;
const HEIGHT = 2000;

/** Bytes from a list of byte values and ASCII runs. */
function bytesOf(...parts: readonly (number | string | readonly number[])[]): Uint8Array {
  const out: number[] = [];
  for (const part of parts) {
    if (typeof part === 'number') out.push(part);
    else if (typeof part === 'string') out.push(...[...part].map((char) => char.charCodeAt(0)));
    else out.push(...part);
  }
  return Uint8Array.from(out);
}
const u16le = (value: number) => [value & 0xff, value >>> 8];
const u16be = (value: number) => [value >>> 8, value & 0xff];
const u32le = (value: number) => [...u16le(value & 0xffff), ...u16le(value >>> 16)];
const u32be = (value: number) => [...u16be(value >>> 16), ...u16be(value & 0xffff)];
/** An ISO BMFF box of `type` holding `body`. */
const box = (type: string, ...body: readonly number[][]) => {
  const inner = body.flat();
  return [...u32be(inner.length + 8), ...[...type].map((char) => char.charCodeAt(0)), ...inner];
};
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const FULL_BOX = [0, 0, 0, 0];
/** A RIFF chunk of `type` holding `data`, padded to an even length. */
const chunk = (type: string, ...data: readonly (number | readonly number[])[]) => {
  const body = [...bytesOf(...data)];
  return [...ascii(type), ...u32le(body.length), ...body, ...(body.length % 2 === 0 ? [] : [0])];
};
const webp = (...chunks: number[][]) => bytesOf('RIFF', u32le(0), 'WEBP', ...chunks);
/** A lossy bitstream's frame header naming `width` x `height`. */
const vp8Frame = (width: number, height: number) =>
  chunk('VP8 ', [0, 0, 0], [0x9d, 0x01, 0x2a], u16le(width), u16le(height));
/** Sides less one, 24 bits each. */
const u24 = (value: number) => [value & 0xff, (value >>> 8) & 0xff, value >>> 16];

describe('pictureHeader', () => {
  it('reads the declared size of each format without its pixels', () => {
    const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const png = bytesOf(PNG_SIGNATURE, u32be(13), 'IHDR', u32be(WIDTH), u32be(HEIGHT));
    const gif = bytesOf('GIF89a', u16le(WIDTH), u16le(HEIGHT), 0, 0, 0, 0x3b);
    const bmp = bytesOf('BM', u32le(0), u32le(0), u32le(54), u32le(40), u32le(WIDTH), u32le(-HEIGHT >>> 0));
    // An APP0 segment, then a progressive frame header: precision, height, width.
    const jpeg = bytesOf([0xff, 0xd8, 0xff, 0xe0], u16be(4), [0, 0], [0xff, 0xc2], u16be(11), 8, [
      ...u16be(HEIGHT),
      ...u16be(WIDTH),
    ]);

    const vp8x = webp(chunk('VP8X', u32le(0), u24(WIDTH - 1), u24(HEIGHT - 1)));
    const vp8l = webp(chunk('VP8L', 0x2f, u32le((WIDTH - 1) | ((HEIGHT - 1) << 14))));
    const vp8 = webp(vp8Frame(WIDTH, HEIGHT));
    const sizes = [png, gif, bmp, jpeg, vp8x, vp8l, vp8].map(pictureHeader);
    expect(sizes).toEqual(
      ['png', 'gif', 'bmp', 'jpeg', 'webp', 'webp', 'webp'].map((format) => ({
        format,
        width: WIDTH,
        height: HEIGHT,
      })),
    );
  });

  it('names the largest picture any field a decoder reads names, where a field can understate it', () => {
    // A WebP canvas of 100 x 100 over a lossy frame and an animation frame of the full size.
    const canvas = chunk('VP8X', u32le(0), u24(99), u24(99));
    expect(pictureHeader(webp(canvas, vp8Frame(WIDTH, HEIGHT)))).toEqual({
      format: 'webp',
      width: WIDTH,
      height: HEIGHT,
    });
    const frame = chunk(
      'ANMF',
      u24(0),
      u24(0),
      u24(WIDTH - 1),
      u24(HEIGHT - 1),
      [0, 0, 0, 0],
      vp8Frame(10, 10),
    );
    expect(pictureHeader(webp(canvas, frame))).toEqual({ format: 'webp', width: WIDTH, height: HEIGHT });
  });

  it('grows a GIF to a first frame that reaches past its screen', () => {
    const frame = [0x2c, ...u16le(10), ...u16le(20), ...u16le(WIDTH), ...u16le(HEIGHT), 0];
    const extension = [0x21, 0xf9, 4, 0, 0, 0, 0, 0];
    const gif = bytesOf('GIF89a', u16le(16), u16le(16), 0x80, 0, 0, Array(6).fill(0), extension, frame);
    expect(pictureHeader(gif)).toEqual({ format: 'gif', width: WIDTH + 10, height: HEIGHT + 20 });
  });

  it('answers null for other files, AVIF among them, a cut or misheaded PNG and a declared size of zero', () => {
    const tiff = bytesOf('II', 42, 0, u32le(8));
    const heic = bytesOf(box('ftyp', ascii('heic'), u32be(0), ascii('mif1')));
    const avif = bytesOf(
      box('ftyp', ascii('avif'), u32be(0), ascii('mif1')),
      box('meta', FULL_BOX, box('iprp', box('ipco', box('ispe', FULL_BOX, u32be(64), u32be(64))))),
    );
    const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const cutPng = bytesOf(pngSignature, u32be(13), 'IHDR', u32be(WIDTH));
    // A header chunk is 13 bytes long; one that says otherwise is no PNG header.
    const misheadedPng = bytesOf(pngSignature, u32be(12), 'IHDR', u32be(WIDTH), u32be(HEIGHT));
    const jpegWithoutFrame = bytesOf(0xff, 0xd8, 0xff, 0xda, u16be(2));
    const emptyGif = bytesOf('GIF87a', u16le(0), u16le(HEIGHT), 0, 0, 0);
    for (const bytes of [
      tiff,
      heic,
      avif,
      cutPng,
      misheadedPng,
      jpegWithoutFrame,
      emptyGif,
      new Uint8Array(),
    ]) {
      expect(pictureHeader(bytes)).toBeNull();
    }
  });
});
