/**
 * `.pcx` picture decoder - palette-indexed RLE images, plus the embedded 256-color palette.
 *
 * Implemented from the published PCX layout and checked against files from an owned game copy.
 *
 * Layout (header is 128 bytes, all multi-byte fields little-endian):
 *   u8  manufacturer (0x0A)   u8 version   u8 encoding (1 = RLE)   u8 bitsPerPixel (8)
 *   u16 xMin @4   u16 yMin @6   u16 xMax @8   u16 yMax @10   ...   (rest unused by the decode)
 *   ... RLE-encoded pixel rows from offset 0x80
 *   [optional] u8 0x0C marker + 256×3 RGB palette as the final 769 bytes.
 *
 * width = xMax - xMin + 1, height = yMax - yMin + 1. Like the original we decode each row into a
 * scanline of `(width + 1) & ~1` bytes (the even-aligned width - the game's pictures are single-plane
 * 8bpp, so this equals the header `bytesPerLine`) and keep the first `width` of them. RLE: a byte
 * < 0xC0 is a literal; a byte >= 0xC0 is a run of `(byte & 0x3F)` copies of the following byte. Runs
 * never cross a scanline boundary (a run overflowing the row is truncated there, as the original does).
 *
 * Palette detection requires the standard 0x0C marker at `length - 769`; every inspected game `.pcx`
 * carries it.
 */

import { viewOf } from './byte-cursor.js';
import { assertPaletteBytes, PALETTE_RGB_BYTES, paletteToRgba, type RgbaImage } from './image.js';
import { DecodeLimitError } from './limit.js';

const HEADER_BYTES = 0x80;
const PALETTE_TRAILER_BYTES = 1 + PALETTE_RGB_BYTES; // 0x0C marker + 256 RGB triples
const PALETTE_MARKER = 0x0c;
const MANUFACTURER = 0x0a;
const ENCODING_RLE = 1;
const OFFSET = {
  manufacturer: 0,
  encoding: 2,
  bitsPerPixel: 3,
  xMin: 4,
  yMin: 6,
  xMax: 8,
  yMax: 10,
  planes: 65,
  bytesPerLine: 66,
} as const;

/** The fields of a `.pcx` header that say which pictures `decodePcx` reads as written. */
export interface PcxHeader {
  readonly width: number;
  readonly height: number;
  readonly bitsPerPixel: number;
  readonly planes: number;
  readonly bytesPerLine: number;
  /** The file starts with the 0x0A mark and declares RLE, the only encoding the decoder reads. */
  readonly rleMarked: boolean;
}

/**
 * The header of `bytes`, read without decoding a pixel, so a caller of untrusted files can refuse one
 * before allocating its picture. Throws a `pcx:`-prefixed error for a buffer shorter than the header or
 * a picture without area.
 */
export function pcxHeader(bytes: Uint8Array): PcxHeader {
  if (bytes.length < HEADER_BYTES) {
    throw new Error(`pcx: buffer of ${bytes.length} bytes is too short for the 128-byte header`);
  }
  const view = viewOf(bytes);
  const width = view.getUint16(OFFSET.xMax, true) - view.getUint16(OFFSET.xMin, true) + 1;
  const height = view.getUint16(OFFSET.yMax, true) - view.getUint16(OFFSET.yMin, true) + 1;
  if (width <= 0 || height <= 0) throw new Error(`pcx: invalid dimensions ${width}x${height}`);
  return {
    width,
    height,
    bitsPerPixel: view.getUint8(OFFSET.bitsPerPixel),
    planes: view.getUint8(OFFSET.planes),
    bytesPerLine: view.getUint16(OFFSET.bytesPerLine, true),
    rleMarked:
      view.getUint8(OFFSET.manufacturer) === MANUFACTURER && view.getUint8(OFFSET.encoding) === ENCODING_RLE,
  };
}

/** A decoded `.pcx`: indexed pixels plus the embedded palette (if the file carried one). */
export interface PcxImage {
  readonly width: number;
  readonly height: number;
  /** Row-major (top→bottom) palette indices, length `width * height`. */
  readonly pixels: Uint8Array;
  /** 256 RGB triples (768 bytes), or `undefined` if the file had no 256-color trailer. */
  readonly palette: Uint8Array | undefined;
  /** Whether the pixel data filled every row; a file that ends early leaves the rows after it holding
   *  the last row's tail. */
  readonly complete: boolean;
}

/**
 * Decodes a `.pcx` into indexed pixels and its embedded palette. Each row is a scanline of `rowBytes`,
 * the even-aligned width unless the caller reads the header's own; one shorter than the width throws.
 * Throws a `pcx:`-prefixed error on a structurally invalid header, and a {@link DecodeLimitError} when
 * the header declares more than `maxPixels`, before allocating them. Truncated pixel data is tolerated,
 * matching the original decoder, and reported in `complete`.
 */
export function decodePcx(
  bytes: Uint8Array,
  maxPixels = Number.POSITIVE_INFINITY,
  rowBytes?: number,
): PcxImage {
  const { width, height } = pcxHeader(bytes);
  const view = viewOf(bytes);
  if (width * height > maxPixels) {
    throw new DecodeLimitError(`pcx: ${width}x${height} is more than ${maxPixels} pixels`);
  }
  const alignedRowBytes = rowBytes ?? (width + 1) & ~1;
  if (alignedRowBytes < width)
    throw new Error(`pcx: scanlines of ${alignedRowBytes} bytes for ${width} pixels`);

  const pixels = new Uint8Array(width * height);
  // Reused across rows and intentionally not cleared: truncated data leaks the previous row's tail,
  // exactly as the original's shared row buffer does.
  const row = new Uint8Array(alignedRowBytes);
  let src = HEADER_BYTES;
  let complete = true;

  for (let y = 0; y < height; y++) {
    let written = 0;
    while (written < alignedRowBytes && src < bytes.length) {
      const value = view.getUint8(src);
      if (value < 0xc0) {
        row[written++] = value;
        src += 1;
      } else {
        const count = value & 0x3f;
        if (src + 1 >= bytes.length) break;
        const fill = view.getUint8(src + 1);
        for (let k = 0; k < count && written < alignedRowBytes; k++) row[written++] = fill;
        src += 2;
      }
    }
    if (written < alignedRowBytes) complete = false;
    pixels.set(row.subarray(0, width), y * width);
  }

  let palette: Uint8Array | undefined;
  if (
    bytes.length >= PALETTE_TRAILER_BYTES &&
    view.getUint8(bytes.length - PALETTE_TRAILER_BYTES) === PALETTE_MARKER
  ) {
    palette = bytes.slice(bytes.length - PALETTE_RGB_BYTES); // a copy, not a view into the input
  }

  return { width, height, pixels, palette, complete };
}

/**
 * Expands indexed pixels to straight RGBA using the image's palette. Indices are bytes and a valid
 * palette has 256 entries, so an index is never out of range.
 */
export function expandToRgba(image: Omit<PcxImage, 'complete'>): RgbaImage {
  const { width, height, pixels, palette } = image;
  if (palette === undefined) {
    throw new Error('pcx: cannot expand to RGBA - image has no palette');
  }
  assertPaletteBytes(palette, 'pcx');
  // A `.pcx` picture is fully opaque.
  return { width, height, rgba: paletteToRgba(pixels, palette, () => 0xff) };
}

export interface PcxImageInput {
  readonly width: number;
  readonly height: number;
  /** `width * height` palette indices, row-major (top→bottom). */
  readonly pixels: Uint8Array;
  /** 256 RGB triples (768 bytes). Omit to write a picture with no palette trailer. */
  readonly palette?: Uint8Array;
}

/**
 * Inverse of `decodePcx`: a single-plane 8bpp `.pcx` with per-row RLE and, if given, a 0x0C-marked
 * 256-color trailer. Kept faithful so a decode can be round-tripped without committing copyrighted
 * fixtures.
 */
export function encodePcx(input: PcxImageInput): Uint8Array {
  const { width, height, pixels, palette } = input;
  if (width <= 0 || height <= 0) {
    throw new Error(`pcx: cannot encode invalid dimensions ${width}x${height}`);
  }
  if (pixels.length !== width * height) {
    throw new Error(
      `pcx: pixels length ${pixels.length} does not match ${width}x${height} = ${width * height}`,
    );
  }
  if (palette !== undefined) assertPaletteBytes(palette, 'pcx');

  const alignedRowBytes = (width + 1) & ~1;
  const out: number[] = [];

  const header = new Uint8Array(HEADER_BYTES);
  const hv = new DataView(header.buffer);
  header[OFFSET.manufacturer] = MANUFACTURER;
  header[1] = 5; // version: 3.0 with palette
  header[OFFSET.encoding] = ENCODING_RLE;
  header[OFFSET.bitsPerPixel] = 8;
  hv.setUint16(OFFSET.xMax, width - 1, true); // xMin stays 0
  hv.setUint16(OFFSET.yMax, height - 1, true); // yMin stays 0
  header[OFFSET.planes] = 1;
  hv.setUint16(OFFSET.bytesPerLine, alignedRowBytes, true);
  hv.setUint16(68, 1, true); // palette type: color
  for (const b of header) out.push(b);

  const rowBuf = new Uint8Array(alignedRowBytes);
  for (let y = 0; y < height; y++) {
    rowBuf.fill(0); // pad byte (odd widths) is encoded but discarded on decode
    rowBuf.set(pixels.subarray(y * width, y * width + width));
    let i = 0;
    while (i < alignedRowBytes) {
      const cur = rowBuf[i] ?? 0;
      let run = 1;
      while (i + run < alignedRowBytes && (rowBuf[i + run] ?? 0) === cur && run < 0x3f) run++;
      if (run > 1 || cur >= 0xc0) {
        out.push(0xc0 | run, cur);
      } else {
        out.push(cur);
      }
      i += run;
    }
  }

  if (palette !== undefined) {
    out.push(PALETTE_MARKER);
    for (const b of palette) out.push(b);
  }

  return Uint8Array.from(out);
}
