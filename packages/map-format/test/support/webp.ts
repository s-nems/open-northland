/** WebP files built chunk by chunk as RFC 9649 lays them out, so a test can craft each refusal. */

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const u32 = (value: number) => [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, value >>> 24];
const u24 = (value: number) => [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff];

/** A chunk: its type, its payload size, its payload and the pad byte an odd size takes. */
export function chunk(type: string, payload: readonly number[], size = payload.length): number[] {
  return [...ascii(type), ...u32(size), ...payload, ...(payload.length % 2 === 1 ? [0] : [])];
}

/** A file of `chunks` whose RIFF size is the file's from offset 8, or `riffSize`. */
export function webpFile(chunks: readonly (readonly number[])[], riffSize?: number): Uint8Array<ArrayBuffer> {
  const body = [...ascii('WEBP'), ...chunks.flat()];
  return new Uint8Array([...ascii('RIFF'), ...u32(riffSize ?? body.length), ...body]);
}

/** A lossy key frame's header (RFC 6386 section 9.1), shown, with `extra` bytes of data after it. */
export function vp8(width: number, height: number, { keyFrame = true, extra = 2 } = {}): number[] {
  const SHOWN = 0x10;
  const tag = [SHOWN | (keyFrame ? 0 : 1), 0, 0];
  const sides = [width & 0xff, width >>> 8, height & 0xff, height >>> 8];
  return chunk('VP8 ', [...tag, 0x9d, 0x01, 0x2a, ...sides, ...new Array<number>(extra).fill(0)]);
}

/** A lossless bitstream's header (RFC 9649 section 3.2) with `extra` bytes of data after it. */
export function vp8l(width: number, height: number, { version = 0, extra = 3 } = {}): number[] {
  const SIDE_BITS = 14;
  const VERSION_SHIFT = 29;
  const bits = ((width - 1) | ((height - 1) << SIDE_BITS) | (version << VERSION_SHIFT)) >>> 0;
  return chunk('VP8L', [0x2f, ...u32(bits), ...new Array<number>(extra).fill(0)]);
}

/** The extended header (RFC 9649 section 2.7) of a `width` by `height` canvas with `flags`. */
export function vp8x(width: number, height: number, flags = 0): number[] {
  return chunk('VP8X', [flags, 0, 0, 0, ...u24(width - 1), ...u24(height - 1)]);
}

export const ALPHA_FLAG = 0x10;
export const ANIMATION_FLAG = 0x02;
