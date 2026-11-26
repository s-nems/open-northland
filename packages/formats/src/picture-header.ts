/**
 * The size a picture file declares in its header, read without decoding a pixel, so a caller bounds
 * what a decoder would allocate before it runs. Each layout follows its published specification:
 * PNG (W3C), JPEG (ITU-T T.81), GIF89a, BMP (Microsoft `BITMAPINFOHEADER`) and WebP (RFC 9649).
 * AVIF is not read: its `ispe` property does not bound what its decoder allocates.
 */
import { viewOf } from './byte-cursor.js';

/** The picture formats this reader knows. */
export type PictureFormat = 'png' | 'jpeg' | 'gif' | 'bmp' | 'webp';

export interface PictureHeader {
  readonly format: PictureFormat;
  readonly width: number;
  readonly height: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const PNG_IHDR_TYPE_AT = 12;
const PNG_WIDTH_AT = 16;
const PNG_HEIGHT_AT = 20;

const GIF_SCREEN_AT = 6;
const GIF_FLAGS_AT = 10;
const GIF_BLOCKS_AT = 13;
const GIF_COLOUR_TABLE = 0x80;
const GIF_COLOUR_BITS = 0x07;
const GIF_RGB_BYTES = 3;
const GIF_EXTENSION = 0x21;
const GIF_IMAGE = 0x2c;
const GIF_IMAGE_BYTES = 10;

const BMP_DIB_SIZE_AT = 14;
const BMP_WIDTH_AT = 18;
const BMP_CORE_HEADER_BYTES = 12;
const BMP_CORE_HEIGHT_AT = 20;
const BMP_HEIGHT_AT = 22;

const JPEG_MARK = 0xff;
const JPEG_START = 0xd8;
const JPEG_END = 0xd9;
const JPEG_SCAN = 0xda;
const JPEG_TEM = 0x01;
const JPEG_RESTART_FIRST = 0xd0;
const JPEG_RESTART_LAST = 0xd7;
const JPEG_FRAME_FIRST = 0xc0;
const JPEG_FRAME_LAST = 0xcf;
/** Markers in the frame range that start no frame: Huffman tables, the reserved JPG, arithmetic
 *  conditioning. */
const JPEG_NOT_FRAMES: ReadonlySet<number> = new Set([0xc4, 0xc8, 0xcc]);
/** After the marker: the segment length (2), the sample precision (1), then height and width. */
const JPEG_HEIGHT_AFTER = 5;
const JPEG_WIDTH_AFTER = 7;

const RIFF_FORM_AT = 8;
const WEBP_CHUNK_AT = 12;
const RIFF_CHUNK_HEADER_BYTES = 8;
const VP8_SIZE_AT = 6;
const VP8_HEIGHT_AT = 8;
const VP8_SIDE_MASK = 0x3fff;
const VP8_START_CODE = [0x9d, 0x01, 0x2a] as const;
const VP8_START_AT = 3;
const VP8L_SIGNATURE = 0x2f;
const VP8L_SIDE_BITS = 14;
const VP8X_WIDTH_AT = 4;
const VP8X_HEIGHT_AT = 7;
/** An animation frame: its offsets, then its sides less one at 6 and 9, then its own chunks at 16. */
const ANMF_WIDTH_AT = 6;
const ANMF_HEIGHT_AT = 9;
const ANMF_FRAME_AT = 16;

/** The size `bytes` declares as a picture of a known format, or null for any other file or a header
 *  cut short. */
export function pictureHeader(bytes: Uint8Array): PictureHeader | null {
  const view = viewOf(bytes);
  const has = (at: number, length: number) => at >= 0 && at + length <= bytes.length;
  const ascii = (at: number, text: string) =>
    has(at, text.length) && [...text].every((char, i) => bytes[at + i] === char.charCodeAt(0));
  const sized = (format: PictureFormat, width: number, height: number): PictureHeader | null =>
    width > 0 && height > 0 ? { format, width, height } : null;

  if (PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) {
    if (!ascii(PNG_IHDR_TYPE_AT, 'IHDR') || !has(PNG_HEIGHT_AT, 4)) return null;
    return sized('png', view.getUint32(PNG_WIDTH_AT), view.getUint32(PNG_HEIGHT_AT));
  }
  if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return gifHeader(bytes, view, has, sized);
  if (ascii(0, 'BM') && has(BMP_DIB_SIZE_AT, 4)) {
    if (view.getUint32(BMP_DIB_SIZE_AT, true) === BMP_CORE_HEADER_BYTES) {
      if (!has(BMP_CORE_HEIGHT_AT, 2)) return null;
      return sized('bmp', view.getUint16(BMP_WIDTH_AT, true), view.getUint16(BMP_CORE_HEIGHT_AT, true));
    }
    if (!has(BMP_HEIGHT_AT, 4)) return null;
    // A negative height stores the rows top down.
    return sized('bmp', view.getInt32(BMP_WIDTH_AT, true), Math.abs(view.getInt32(BMP_HEIGHT_AT, true)));
  }
  if (bytes[0] === JPEG_MARK && bytes[1] === JPEG_START) return jpegHeader(bytes, view, has, sized);
  if (ascii(0, 'RIFF') && ascii(RIFF_FORM_AT, 'WEBP')) return webpHeader(bytes, view, has, sized);
  return null;
}

type Has = (at: number, length: number) => boolean;
type Sized = (format: PictureFormat, width: number, height: number) => PictureHeader | null;

/** The logical screen, grown to the first frame where it reaches past it, as decoders draw it. */
function gifHeader(bytes: Uint8Array, view: DataView, has: Has, sized: Sized): PictureHeader | null {
  if (!has(GIF_SCREEN_AT, 4)) return null;
  let width = view.getUint16(GIF_SCREEN_AT, true);
  let height = view.getUint16(GIF_SCREEN_AT + 2, true);
  const flags = bytes[GIF_FLAGS_AT] ?? 0;
  let at = GIF_BLOCKS_AT;
  if (flags & GIF_COLOUR_TABLE) at += GIF_RGB_BYTES * 2 ** ((flags & GIF_COLOUR_BITS) + 1);
  while (has(at, 1)) {
    const block = bytes[at];
    if (block === GIF_IMAGE) {
      if (!has(at, GIF_IMAGE_BYTES)) return null;
      width = Math.max(width, view.getUint16(at + 1, true) + view.getUint16(at + 5, true));
      height = Math.max(height, view.getUint16(at + 3, true) + view.getUint16(at + 7, true));
      break;
    }
    if (block !== GIF_EXTENSION) break;
    // The label, then sub-blocks each led by its length, ended by an empty one.
    at += 2;
    while (has(at, 1) && bytes[at] !== 0) at += (bytes[at] ?? 0) + 1;
    at += 1;
  }
  return sized('gif', width, height);
}

/** The size of the first frame header, found walking the segments up to the first scan. */
function jpegHeader(bytes: Uint8Array, view: DataView, has: Has, sized: Sized): PictureHeader | null {
  let at = 2;
  while (has(at, 2)) {
    if (bytes[at] !== JPEG_MARK) return null;
    const marker = bytes[at + 1] ?? 0;
    if (marker === JPEG_MARK) {
      at += 1;
      continue;
    }
    if (marker === JPEG_END || marker === JPEG_SCAN) return null;
    if (marker === JPEG_TEM || (marker >= JPEG_RESTART_FIRST && marker <= JPEG_RESTART_LAST)) {
      at += 2;
      continue;
    }
    if (!has(at + 2, 2)) return null;
    if (marker >= JPEG_FRAME_FIRST && marker <= JPEG_FRAME_LAST && !JPEG_NOT_FRAMES.has(marker)) {
      if (!has(at + JPEG_WIDTH_AFTER, 2)) return null;
      return sized('jpeg', view.getUint16(at + JPEG_WIDTH_AFTER), view.getUint16(at + JPEG_HEIGHT_AFTER));
    }
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

/**
 * The largest picture a WebP's chunks name: the extended canvas, every lossy and lossless bitstream's
 * frame and every animation frame, so no field a decoder reads names more than the answer.
 */
function webpHeader(bytes: Uint8Array, view: DataView, has: Has, sized: Sized): PictureHeader | null {
  let width = 0;
  let height = 0;
  const take = (w: number, h: number): void => {
    if (w * h > width * height) [width, height] = [w, h];
  };
  const u24 = (at: number) => view.getUint16(at, true) + ((bytes[at + 2] ?? 0) << 16);
  // An animation frame's own chunks are walked once: a frame inside a frame is not read.
  const walk = (from: number, end: number, inFrame: boolean): boolean => {
    for (let at = from; at + RIFF_CHUNK_HEADER_BYTES <= end; ) {
      const type = String.fromCharCode(...bytes.subarray(at, at + 4));
      const size = view.getUint32(at + 4, true);
      const data = at + RIFF_CHUNK_HEADER_BYTES;
      if (data + size > end) return false;
      if (type === 'VP8 ') {
        if (!has(data + VP8_HEIGHT_AT, 2)) return false;
        if (!VP8_START_CODE.every((byte, i) => bytes[data + VP8_START_AT + i] === byte)) return false;
        take(
          view.getUint16(data + VP8_SIZE_AT, true) & VP8_SIDE_MASK,
          view.getUint16(data + VP8_HEIGHT_AT, true) & VP8_SIDE_MASK,
        );
      } else if (type === 'VP8L') {
        if (!has(data, 1 + 4) || bytes[data] !== VP8L_SIGNATURE) return false;
        const bits = view.getUint32(data + 1, true);
        take((bits & VP8_SIDE_MASK) + 1, ((bits >>> VP8L_SIDE_BITS) & VP8_SIDE_MASK) + 1);
      } else if (type === 'VP8X') {
        if (!has(data + VP8X_HEIGHT_AT, 3)) return false;
        take(u24(data + VP8X_WIDTH_AT) + 1, u24(data + VP8X_HEIGHT_AT) + 1);
      } else if (type === 'ANMF' && !inFrame) {
        if (size < ANMF_FRAME_AT) return false;
        take(u24(data + ANMF_WIDTH_AT) + 1, u24(data + ANMF_HEIGHT_AT) + 1);
        if (!walk(data + ANMF_FRAME_AT, data + size, true)) return false;
      }
      // A chunk of odd size is padded to an even one.
      at = data + size + (size % 2);
    }
    return true;
  };
  if (!walk(WEBP_CHUNK_AT, bytes.length, false)) return null;
  return sized('webp', width, height);
}
