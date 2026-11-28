import type { PictureType } from './assets.js';

/** A picture's sides in px. */
export interface PictureSides {
  readonly width: number;
  readonly height: number;
}

/** A PNG's first chunk is its header (PNG specification, "IHDR Image header"): after the signature,
 *  the chunk's length, 13, and its type, then the width and height as big-endian 32-bit numbers. */
const PNG_IHDR_LENGTH_AT = 8;
const PNG_IHDR_TYPE_AT = 12;
const PNG_WIDTH_AT = 16;
const PNG_HEIGHT_AT = 20;
const PNG_IHDR_END = 24;
const PNG_IHDR_BYTES = 13;
const PNG_IHDR_TYPE = 'IHDR';

/** The WebP container, RFC 9649 section 2.4: `RIFF`, the size of the file from offset 8 on as a
 *  little-endian 32-bit number, `WEBP`, then chunks. A chunk is its four-character type, its payload
 *  size and its payload, padded with one byte to an even size. */
const RIFF_SIZE_AT = 4;
const RIFF_FORM_AT = 8;
const RIFF_HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;
const CHUNK_SIZE_AT = 4;
const FOURCC_BYTES = 4;
/** RFC 9649 section 2.7: the extended header's payload is a flags byte, three reserved bytes, then
 *  the canvas width and height less one as little-endian 24-bit numbers. */
const VP8X_BYTES = 10;
const VP8X_ANIMATION_FLAG = 0x02;
const VP8X_WIDTH_AT = 4;
const VP8X_HEIGHT_AT = 7;
/** RFC 6386 section 9.1: a key frame's 3-byte frame tag (bit 0 clear), the start code, then the
 *  width and height as little-endian 16-bit numbers whose top two bits scale and are not sides. */
const VP8_KEY_FRAME_BIT = 0x01;
const VP8_START_CODE = [0x9d, 0x01, 0x2a] as const;
const VP8_START_AT = 3;
const VP8_WIDTH_AT = 6;
const VP8_HEIGHT_AT = 8;
const VP8_HEADER_BYTES = 10;
const VP8_SIDE_MASK = 0x3fff;
/** RFC 9649 section 3.2: the lossless signature byte, then 14 bits of width less one, 14 of height
 *  less one, the alpha bit and a 3-bit version that must be 0, in one little-endian 32-bit number. */
const VP8L_SIGNATURE = 0x2f;
const VP8L_HEADER_BYTES = 5;
const VP8L_SIDE_BITS = 14;
const VP8L_VERSION_SHIFT = 29;

const VP8 = 'VP8 ';
const VP8L = 'VP8L';
const VP8X = 'VP8X';
const ALPH = 'ALPH';
/** The chunks only an animation holds. */
const ANIMATION_CHUNKS: ReadonlySet<string> = new Set(['ANIM', 'ANMF']);

/** Whether `bytes` hold `text` in ASCII at `at`. */
function holdsAscii(bytes: Uint8Array, at: number, text: string): boolean {
  if (at < 0 || at + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[at + i] !== text.charCodeAt(i)) return false;
  return true;
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** The sides in px a PNG's header chunk gives, or null when `bytes` do not open with one. */
function pngSides(bytes: Uint8Array): PictureSides | null {
  if (bytes.length < PNG_IHDR_END) return null;
  const view = viewOf(bytes);
  if (
    !holdsAscii(bytes, PNG_IHDR_TYPE_AT, PNG_IHDR_TYPE) ||
    view.getUint32(PNG_IHDR_LENGTH_AT) !== PNG_IHDR_BYTES
  )
    return null;
  return { width: view.getUint32(PNG_WIDTH_AT), height: view.getUint32(PNG_HEIGHT_AT) };
}

interface Chunk {
  readonly type: string;
  /** Where its payload starts. */
  readonly at: number;
  readonly size: number;
}

/** The sides a lossy or lossless bitstream chunk's own header gives, or null when it has none. */
function bitstreamSides(bytes: Uint8Array, view: DataView, chunk: Chunk): PictureSides | null {
  const { at, size } = chunk;
  let sides: PictureSides;
  if (chunk.type === VP8) {
    if (size < VP8_HEADER_BYTES || ((bytes[at] ?? VP8_KEY_FRAME_BIT) & VP8_KEY_FRAME_BIT) !== 0) return null;
    if (!VP8_START_CODE.every((byte, i) => bytes[at + VP8_START_AT + i] === byte)) return null;
    sides = {
      width: view.getUint16(at + VP8_WIDTH_AT, true) & VP8_SIDE_MASK,
      height: view.getUint16(at + VP8_HEIGHT_AT, true) & VP8_SIDE_MASK,
    };
  } else {
    if (size < VP8L_HEADER_BYTES || bytes[at] !== VP8L_SIGNATURE) return null;
    const bits = view.getUint32(at + 1, true);
    if (bits >>> VP8L_VERSION_SHIFT !== 0) return null;
    sides = { width: (bits & VP8_SIDE_MASK) + 1, height: ((bits >>> VP8L_SIDE_BITS) & VP8_SIDE_MASK) + 1 };
  }
  return sides.width > 0 && sides.height > 0 ? sides : null;
}

/** Every chunk of a WebP file in order, or null when one is cut short or its padding runs past the
 *  file. */
function webpChunks(bytes: Uint8Array, view: DataView): Chunk[] | null {
  const chunks: Chunk[] = [];
  for (let at = RIFF_HEADER_BYTES; at < bytes.length; ) {
    if (at + CHUNK_HEADER_BYTES > bytes.length) return null;
    const type = String.fromCharCode(...bytes.subarray(at, at + FOURCC_BYTES));
    const size = view.getUint32(at + CHUNK_SIZE_AT, true);
    const payload = at + CHUNK_HEADER_BYTES;
    const end = payload + size + (size % 2);
    if (end > bytes.length) return null;
    chunks.push({ type, at: payload, size });
    at = end;
  }
  return chunks;
}

/** A still WebP the format reads: its sides, and whether its bitstream keeps every pixel. */
export interface WebpPicture extends PictureSides {
  readonly lossless: boolean;
}

/**
 * A still WebP picture, or null for any other file: the whole container is walked, its RIFF size
 * must be the file's, and no chunk may run past it. A simple file is one lossy or lossless bitstream
 * chunk; an extended one opens with its only header, is not animated, and holds one bitstream whose
 * own sides are the canvas's, so the listing bounds what a decoder allocates. A second header, or an
 * alpha chunk beside a lossless bitstream, makes a file browsers refuse to draw.
 */
export function webpPicture(bytes: Uint8Array): WebpPicture | null {
  if (!holdsAscii(bytes, 0, 'RIFF') || !holdsAscii(bytes, RIFF_FORM_AT, 'WEBP')) return null;
  const view = viewOf(bytes);
  if (view.getUint32(RIFF_SIZE_AT, true) !== bytes.length - RIFF_FORM_AT) return null;
  const chunks = webpChunks(bytes, view);
  const [first, ...rest] = chunks ?? [];
  if (first === undefined) return null;
  const read = (bitstream: Chunk, canvas: PictureSides | null): WebpPicture | null => {
    const own = bitstreamSides(bytes, view, bitstream);
    if (own === null || (canvas !== null && (own.width !== canvas.width || own.height !== canvas.height)))
      return null;
    return { ...own, lossless: bitstream.type === VP8L };
  };
  if (first.type === VP8 || first.type === VP8L) return rest.length === 0 ? read(first, null) : null;
  if (first.type !== VP8X || first.size !== VP8X_BYTES) return null;
  if (((bytes[first.at] ?? 0) & VP8X_ANIMATION_FLAG) !== 0) return null;
  if (rest.some((chunk) => ANIMATION_CHUNKS.has(chunk.type) || chunk.type === VP8X)) return null;
  const bitstreams = rest.filter((chunk) => chunk.type === VP8 || chunk.type === VP8L);
  const [bitstream] = bitstreams;
  if (bitstream === undefined || bitstreams.length > 1) return null;
  if (bitstream.type === VP8L && rest.some((chunk) => chunk.type === ALPH)) return null;
  const u24 = (at: number) => view.getUint16(at, true) + ((bytes[at + 2] ?? 0) << 16);
  return read(bitstream, {
    width: u24(first.at + VP8X_WIDTH_AT) + 1,
    height: u24(first.at + VP8X_HEIGHT_AT) + 1,
  });
}

/** The sides a picture file of `type` gives in its container, or null when its bytes give none. */
export function pictureSides(type: PictureType, bytes: Uint8Array): PictureSides | null {
  if (type === 'image/png') return pngSides(bytes);
  const webp = webpPicture(bytes);
  return webp === null ? null : { width: webp.width, height: webp.height };
}
