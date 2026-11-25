/**
 * The size a picture file declares in its header, read without decoding a pixel, so a caller bounds
 * what a decoder would allocate before it runs. Each layout follows its published specification:
 * PNG (W3C), JPEG (ITU-T T.81), GIF89a, BMP (Microsoft `BITMAPINFOHEADER`), WebP (RFC 9649) and AVIF
 * (ISO/IEC 23008-12 `ispe`, AV1 Image File Format).
 */
import { viewOf } from './byte-cursor.js';

/** The picture formats this reader knows. */
export type PictureFormat = 'png' | 'jpeg' | 'gif' | 'bmp' | 'webp' | 'avif';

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
const WEBP_DATA_AT = 20;
const VP8_SIZE_AT = 6;
const VP8_HEIGHT_AT = 8;
const VP8_SIDE_MASK = 0x3fff;
const VP8_START_CODE = [0x9d, 0x01, 0x2a] as const;
const VP8_START_AT = 3;
const VP8L_SIGNATURE = 0x2f;
const VP8L_SIDE_BITS = 14;
const VP8X_WIDTH_AT = 4;
const VP8X_HEIGHT_AT = 7;

const BOX_HEADER_BYTES = 8;
const BOX_LARGE_HEADER_BYTES = 16;
/** A box size of 1 means a 64-bit size follows the type; 0 means the box runs to the file's end. */
const BOX_LARGE_SIZE = 1;
const BOX_TO_END = 0;
const FULL_BOX_BYTES = 4;
const AVIF_BRANDS: ReadonlySet<string> = new Set(['avif', 'avis']);
const FTYP_MAJOR_AT = 8;
const FTYP_BRANDS_AT = 16;
const BRAND_BYTES = 4;
/** The boxes from the file to an image's spatial extents: `meta`, `iprp`, `ipco`, `ispe`. */
const AVIF_PATH = ['meta', 'iprp', 'ipco'] as const;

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
  if (ascii(0, 'RIFF') && ascii(RIFF_FORM_AT, 'WEBP')) return webpHeader(bytes, view, has, ascii, sized);
  if (ascii(BRAND_BYTES, 'ftyp')) return avifHeader(bytes, view, ascii, sized);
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

/** The size of a lossy, lossless or extended WebP from its first chunk. */
function webpHeader(
  bytes: Uint8Array,
  view: DataView,
  has: Has,
  ascii: (at: number, text: string) => boolean,
  sized: Sized,
): PictureHeader | null {
  const data = WEBP_DATA_AT;
  if (ascii(WEBP_CHUNK_AT, 'VP8 ')) {
    if (!has(data + VP8_HEIGHT_AT, 2)) return null;
    if (!VP8_START_CODE.every((byte, i) => bytes[data + VP8_START_AT + i] === byte)) return null;
    const width = view.getUint16(data + VP8_SIZE_AT, true) & VP8_SIDE_MASK;
    return sized('webp', width, view.getUint16(data + VP8_HEIGHT_AT, true) & VP8_SIDE_MASK);
  }
  if (ascii(WEBP_CHUNK_AT, 'VP8L')) {
    if (!has(data, 1 + 4) || bytes[data] !== VP8L_SIGNATURE) return null;
    const bits = view.getUint32(data + 1, true);
    const width = (bits & VP8_SIDE_MASK) + 1;
    return sized('webp', width, ((bits >>> VP8L_SIDE_BITS) & VP8_SIDE_MASK) + 1);
  }
  if (ascii(WEBP_CHUNK_AT, 'VP8X')) {
    if (!has(data + VP8X_HEIGHT_AT, 3)) return null;
    const u24 = (at: number) => view.getUint16(at, true) + ((bytes[at + 2] ?? 0) << 16);
    return sized('webp', u24(data + VP8X_WIDTH_AT) + 1, u24(data + VP8X_HEIGHT_AT) + 1);
  }
  return null;
}

/** An AVIF's largest spatial extent among its image properties, which is the whole image's. */
function avifHeader(
  bytes: Uint8Array,
  view: DataView,
  ascii: (at: number, text: string) => boolean,
  sized: Sized,
): PictureHeader | null {
  const [ftyp] = boxes(bytes, view, 0, bytes.length);
  if (ftyp?.type !== 'ftyp') return null;
  const brands = [ftyp.start + FTYP_MAJOR_AT, ...brandOffsets(ftyp.start + FTYP_BRANDS_AT, ftyp.end)];
  if (!brands.some((at) => [...AVIF_BRANDS].some((brand) => ascii(at, brand)))) return null;
  let level = [{ type: 'file', start: 0, end: bytes.length, body: 0 }];
  for (const type of AVIF_PATH) {
    const found = level
      .flatMap((box) => boxes(bytes, view, box.body, box.end))
      .filter((box) => box.type === type);
    // `meta` is a full box: its children follow its version and flags.
    level = found.map((box) => (type === 'meta' ? { ...box, body: box.body + FULL_BOX_BYTES } : box));
  }
  let width = 0;
  let height = 0;
  for (const ispe of level.flatMap((box) => boxes(bytes, view, box.body, box.end))) {
    if (ispe.type !== 'ispe' || ispe.body + FULL_BOX_BYTES + 8 > ispe.end) continue;
    const w = view.getUint32(ispe.body + FULL_BOX_BYTES);
    const h = view.getUint32(ispe.body + FULL_BOX_BYTES + 4);
    if (w * h > width * height) [width, height] = [w, h];
  }
  return sized('avif', width, height);
}

function brandOffsets(from: number, end: number): number[] {
  const offsets: number[] = [];
  for (let at = from; at + BRAND_BYTES <= end; at += BRAND_BYTES) offsets.push(at);
  return offsets;
}

interface Box {
  readonly type: string;
  readonly start: number;
  /** Where its contents begin, after its header. */
  readonly body: number;
  readonly end: number;
}

/** The boxes between `from` and `end`, stopping at one that runs past `end`. */
function boxes(bytes: Uint8Array, view: DataView, from: number, end: number): Box[] {
  const found: Box[] = [];
  let at = from;
  while (at + BOX_HEADER_BYTES <= end) {
    const size = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + BOX_HEADER_BYTES));
    let body = at + BOX_HEADER_BYTES;
    let length = size;
    if (size === BOX_LARGE_SIZE) {
      if (at + BOX_LARGE_HEADER_BYTES > end) break;
      length = Number(view.getBigUint64(at + BOX_HEADER_BYTES));
      body = at + BOX_LARGE_HEADER_BYTES;
    } else if (size === BOX_TO_END) length = end - at;
    if (length < body - at || at + length > end) break;
    found.push({ type, start: at, body, end: at + length });
    at += length;
  }
  return found;
}
