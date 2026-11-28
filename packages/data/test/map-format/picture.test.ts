import { describe, expect, it } from 'vitest';
import { pictureSides, webpLargestSides, webpPicture } from '../../src/map-format/picture.js';
import { ALPHA_FLAG, ANIMATION_FLAG, chunk, vp8, vp8l, vp8x, webpFile } from '../support/webp.js';
import { pngHead } from './validate/fixture.js';

const WIDTH = 300;
const HEIGHT = 200;
/** The canvas's 24-bit sides reach far past any cap. */
const HUGE = 1 << 24;

describe('reading a WebP picture', () => {
  it('reads the sides of a simple lossy, a simple lossless and an extended file', () => {
    expect(webpPicture(webpFile([vp8(WIDTH, HEIGHT)]))).toEqual({
      width: WIDTH,
      height: HEIGHT,
      lossless: false,
    });
    expect(webpPicture(webpFile([vp8l(WIDTH, HEIGHT)]))).toEqual({
      width: WIDTH,
      height: HEIGHT,
      lossless: true,
    });
    // As Chromium writes a picture with transparency: header, colour profile, alpha, lossy frame.
    const extended = webpFile([
      vp8x(WIDTH, HEIGHT, ALPHA_FLAG),
      chunk('ICCP', [1, 2, 3]),
      chunk('ALPH', [0]),
      vp8(WIDTH, HEIGHT),
    ]);
    expect(pictureSides('image/webp', extended)).toEqual({ width: WIDTH, height: HEIGHT });
    expect(
      webpPicture(webpFile([vp8x(WIDTH, HEIGHT), vp8l(WIDTH, HEIGHT), chunk('EXIF', [9])]))?.lossless,
    ).toBe(true);
  });

  it('reads sides past the caps as they are, for the asset stage to refuse', () => {
    const LOSSLESS_MAX_SIDE = 1 << 14;
    const largest = webpFile([
      vp8x(LOSSLESS_MAX_SIDE, LOSSLESS_MAX_SIDE),
      vp8l(LOSSLESS_MAX_SIDE, LOSSLESS_MAX_SIDE),
    ]);
    expect(pictureSides('image/webp', largest)).toEqual({
      width: LOSSLESS_MAX_SIDE,
      height: LOSSLESS_MAX_SIDE,
    });
    // A canvas the bitstream does not fill names sides no decoder was given.
    expect(webpPicture(webpFile([vp8x(HUGE, HUGE), vp8l(1, 1)]))).toBeNull();
  });

  it('refuses an animation, by its flag or by its chunks', () => {
    expect(webpPicture(webpFile([vp8x(WIDTH, HEIGHT, ANIMATION_FLAG), vp8(WIDTH, HEIGHT)]))).toBeNull();
    const frame = chunk('ANMF', new Array<number>(16).fill(0));
    expect(
      webpPicture(
        webpFile([vp8x(WIDTH, HEIGHT), chunk('ANIM', [0, 0, 0, 0, 0, 0]), frame, vp8(WIDTH, HEIGHT)]),
      ),
    ).toBeNull();
    expect(webpPicture(webpFile([vp8x(WIDTH, HEIGHT), frame, vp8(WIDTH, HEIGHT)]))).toBeNull();
  });

  it('refuses a RIFF size that disagrees with the file', () => {
    const chunks = [vp8(WIDTH, HEIGHT)];
    const length = webpFile(chunks).length;
    const RIFF_FORM_AT = 8;
    expect(webpPicture(webpFile(chunks, length - RIFF_FORM_AT + 2))).toBeNull();
    expect(webpPicture(webpFile(chunks, length - RIFF_FORM_AT - 2))).toBeNull();
    expect(webpPicture(webpFile(chunks, 0xffffffff))).toBeNull();
  });

  it('refuses a chunk cut short, its pad byte missing, or a header cut in half', () => {
    expect(webpPicture(webpFile([chunk('VP8 ', vp8(WIDTH, HEIGHT).slice(8), 1000)]))).toBeNull();
    expect(webpPicture(webpFile([chunk('VP8L', vp8l(WIDTH, HEIGHT).slice(8), 0xffffffff)]))).toBeNull();
    const padded = webpFile([vp8x(WIDTH, HEIGHT), chunk('EXIF', [1]), vp8(WIDTH, HEIGHT)]);
    const unpadded = webpFile([vp8x(WIDTH, HEIGHT), vp8(WIDTH, HEIGHT), chunk('EXIF', [1]).slice(0, -1)]);
    expect(webpPicture(padded)).not.toBeNull();
    expect(webpPicture(unpadded)).toBeNull();
    expect(webpPicture(webpFile([vp8(WIDTH, HEIGHT), [0x56, 0x50, 0x38]]))).toBeNull();
  });

  it('refuses a bitstream whose own header is missing, cut or wrong', () => {
    expect(webpPicture(webpFile([vp8(WIDTH, HEIGHT, { keyFrame: false })]))).toBeNull();
    const badStart = vp8(WIDTH, HEIGHT);
    badStart.splice(8 + 3, 1, 0);
    expect(webpPicture(webpFile([badStart]))).toBeNull();
    expect(webpPicture(webpFile([vp8(0, HEIGHT)]))).toBeNull();
    expect(webpPicture(webpFile([chunk('VP8 ', vp8(WIDTH, HEIGHT).slice(8, 8 + 9))]))).toBeNull();
    const badSignature = vp8l(WIDTH, HEIGHT);
    badSignature.splice(8, 1, 0x2e);
    expect(webpPicture(webpFile([badSignature]))).toBeNull();
    expect(webpPicture(webpFile([vp8l(WIDTH, HEIGHT, { version: 1 })]))).toBeNull();
    expect(webpPicture(webpFile([chunk('VP8L', vp8l(WIDTH, HEIGHT).slice(8, 8 + 4))]))).toBeNull();
  });

  it('refuses an extended file whose header or bitstreams do not make one still picture', () => {
    expect(webpPicture(webpFile([vp8x(WIDTH, HEIGHT), vp8(WIDTH + 1, HEIGHT)]))).toBeNull();
    expect(webpPicture(webpFile([vp8x(WIDTH, HEIGHT), vp8(WIDTH, HEIGHT), vp8l(WIDTH, HEIGHT)]))).toBeNull();
    expect(webpPicture(webpFile([vp8x(WIDTH, HEIGHT), chunk('ALPH', [0])]))).toBeNull();
    expect(
      webpPicture(webpFile([chunk('VP8X', vp8x(WIDTH, HEIGHT).slice(8, 8 + 9)), vp8(WIDTH, HEIGHT)])),
    ).toBeNull();
    // A simple file is its one bitstream; a header after it is not the extended form.
    expect(webpPicture(webpFile([vp8(WIDTH, HEIGHT), chunk('EXIF', [1, 2])]))).toBeNull();
    expect(webpPicture(webpFile([chunk('EXIF', [1, 2]), vp8(WIDTH, HEIGHT)]))).toBeNull();
    expect(webpPicture(webpFile([]))).toBeNull();
  });

  it('reads the layouts a browser encoder writes, each chunk built here', () => {
    const profile = chunk('ICCP', new Array<number>(456).fill(7));
    const lossy = webpFile([
      vp8x(WIDTH, HEIGHT, ALPHA_FLAG),
      profile,
      chunk('ALPH', [0, 1, 2]),
      vp8(WIDTH, HEIGHT),
    ]);
    expect(webpPicture(lossy)).toEqual({ width: WIDTH, height: HEIGHT, lossless: false });
    const lossless = webpFile([vp8x(WIDTH, HEIGHT, ALPHA_FLAG), profile, vp8l(WIDTH, HEIGHT)]);
    expect(webpPicture(lossless)).toEqual({ width: WIDTH, height: HEIGHT, lossless: true });
  });

  it('refuses what browsers refuse to draw: a second extended header, and alpha beside a lossless bitstream', () => {
    expect(webpPicture(webpFile([vp8x(WIDTH, HEIGHT), vp8x(WIDTH, HEIGHT), vp8(WIDTH, HEIGHT)]))).toBeNull();
    expect(webpPicture(webpFile([vp8x(WIDTH, HEIGHT), vp8(WIDTH, HEIGHT), vp8x(WIDTH, HEIGHT)]))).toBeNull();
    const alphaBeside = webpFile([vp8x(WIDTH, HEIGHT, ALPHA_FLAG), chunk('ALPH', [0]), vp8l(WIDTH, HEIGHT)]);
    expect(webpPicture(alphaBeside)).toBeNull();
  });

  it('reads no other file as a WebP, whatever bytes it holds, and never throws', () => {
    const wave = webpFile([vp8(WIDTH, HEIGHT)]);
    wave.set([0x57, 0x41, 0x56, 0x45], 8);
    expect(webpPicture(wave)).toBeNull();
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    expect(webpPicture(png)).toBeNull();
    const whole = webpFile([
      vp8x(WIDTH, HEIGHT),
      chunk('ICCP', [1, 2, 3]),
      chunk('ALPH', [0]),
      vp8(WIDTH, HEIGHT),
    ]);
    for (let length = 0; length < whole.length; length++) {
      expect(webpPicture(whole.subarray(0, length))).toBeNull();
    }
    // Every byte of a valid file set to each of a few values: read or refused, never thrown.
    for (let at = 0; at < whole.length; at++) {
      for (const value of [0x00, 0x01, 0x7f, 0xff]) {
        const changed = whole.slice();
        changed[at] = value;
        expect(() => webpPicture(changed)).not.toThrow();
      }
    }
  });

  it('reads a file that starts inside a larger buffer', () => {
    const file = webpFile([vp8l(WIDTH, HEIGHT)]);
    const OFFSET = 3;
    const buffer = new Uint8Array(file.length + OFFSET * 2);
    buffer.set(file, OFFSET);
    expect(webpPicture(buffer.subarray(OFFSET, OFFSET + file.length))).toEqual({
      width: WIDTH,
      height: HEIGHT,
      lossless: true,
    });
  });
});

describe('the largest picture a WebP names, as an upload bounds its decode', () => {
  /** An animation frame of `width` by `height` px at the canvas's corner, holding `frame`. */
  const animationFrame = (width: number, height: number, frame: readonly number[]) => {
    const u24 = (value: number) => [value & 0xff, (value >>> 8) & 0xff, value >>> 16];
    const FRAME_TIMING = [0, 0, 0, 0];
    return chunk('ANMF', [
      ...u24(0),
      ...u24(0),
      ...u24(width - 1),
      ...u24(height - 1),
      ...FRAME_TIMING,
      ...frame,
    ]);
  };

  it('names an animation frame or a bitstream larger than the canvas, where a still check refuses it', () => {
    const animated = webpFile([vp8x(WIDTH, HEIGHT, ANIMATION_FLAG), animationFrame(HUGE - 1, 2, vp8(1, 1))]);
    expect(webpLargestSides(animated)).toEqual({ width: HUGE - 1, height: 2 });
    expect(webpPicture(animated)).toBeNull();
    const understated = webpFile([vp8x(1, 1), vp8(WIDTH, HEIGHT)]);
    expect(webpLargestSides(understated)).toEqual({ width: WIDTH, height: HEIGHT });
  });

  it('reads nothing from a bitstream, header or frame it cannot read, and never throws', () => {
    expect(webpLargestSides(webpFile([vp8(WIDTH, HEIGHT, { keyFrame: false })]))).toBeNull();
    expect(webpLargestSides(webpFile([chunk('VP8X', [0, 0, 0])]))).toBeNull();
    expect(webpLargestSides(webpFile([vp8x(WIDTH, HEIGHT), chunk('ANMF', [0, 0, 0])]))).toBeNull();
    expect(
      webpLargestSides(webpFile([vp8x(WIDTH, HEIGHT), animationFrame(WIDTH, HEIGHT, [1, 2, 3])])),
    ).toBeNull();
    const whole = webpFile([vp8x(WIDTH, HEIGHT), animationFrame(WIDTH, HEIGHT, vp8l(WIDTH, HEIGHT))]);
    for (let length = 0; length < whole.length; length++) {
      expect(() => webpLargestSides(whole.subarray(0, length))).not.toThrow();
    }
  });
});

describe('reading a PNG picture', () => {
  it('reads its header chunk only after its signature', () => {
    const header = pngHead(WIDTH, HEIGHT);
    expect(pictureSides('image/png', header)).toEqual({ width: WIDTH, height: HEIGHT });
    const unsigned = header.slice();
    unsigned[0] = 0;
    expect(pictureSides('image/png', unsigned)).toBeNull();
  });
});
