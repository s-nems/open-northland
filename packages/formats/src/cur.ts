/**
 * Windows cursor (`.cur`) decoder - the ICO/CUR container: a directory of DIB (BMP) images plus a
 * per-image hotspot. A `.cur` is byte-identical to a `.ico` except the two `ICONDIRENTRY` fields that
 * an icon uses for colour-planes / bit-count instead carry the cursor hotspot (X, Y).
 *
 * The original uses the operating system's cursor loader, so this decoder reads the same public
 * Microsoft container layout (all multi-byte fields little-endian):
 *
 *   ICONDIR    : u16 reserved(0), u16 type(2 = cursor / 1 = icon), u16 count
 *   ICONDIRENTRY[count], 16 bytes each:
 *     u8 width(0 = 256), u8 height, u8 colorCount, u8 reserved,
 *     u16 hotspotX, u16 hotspotY,          (planes / bitCount in a .ico)
 *     u32 bytesInRes, u32 imageOffset
 *   image = a bottom-up `BITMAPINFOHEADER` DIB whose `biHeight` is doubled (the XOR colour bitmap
 *     stacked over a 1-bpp AND transparency mask). Real height = biHeight / 2.
 *
 * The game's three cursors each pack 1/4/8-bpp variants of one 32×32 image, so the highest depth
 * selected is always the 8-bpp entry; only 8/24/32-bpp are implemented. Transparency comes from the
 * AND mask: a set AND bit means fully transparent.
 */

import { viewOf } from './byte-cursor.js';
import type { RgbaImage } from './image.js';

const ICONDIR_BYTES = 6;
const ICONDIRENTRY_BYTES = 16;
const RES_TYPE_CURSOR = 2;
const RES_TYPE_ICON = 1;
/** A `BITMAPINFOHEADER` is 40 bytes. */
const DIB_HEADER_BYTES = 40;
/** Byte offsets of the `BITMAPINFOHEADER` fields this decoder reads (from the header start). */
const DIB_BIWIDTH_OFFSET = 4;
const DIB_BIHEIGHT_OFFSET = 8;
const DIB_BITCOUNT_OFFSET = 14;
const DIB_COMPRESSION_OFFSET = 16;
const DIB_CLRUSED_OFFSET = 32;

/** Rounds a byte count up to the next 4-byte boundary (DIB rows are 32-bit aligned). */
const align4 = (n: number): number => (n + 3) & ~3;

export interface DecodedCursor {
  readonly width: number;
  readonly height: number;
  /** Hotspot in pixels from the top-left: where the click lands. */
  readonly hotspotX: number;
  readonly hotspotY: number;
  readonly image: RgbaImage;
}

/** The ICONDIRENTRY fields this decoder reads. */
interface DirEntry {
  readonly hotspotX: number;
  readonly hotspotY: number;
  readonly imageOffset: number;
}

/**
 * Decodes a `.cur` into straight RGBA, choosing the highest-colour-depth image in the directory and
 * taking transparency from its AND mask. Throws a `cursor:`-prefixed error on a structurally invalid
 * container or an unsupported pixel format.
 */
export function decodeCursor(bytes: Uint8Array): DecodedCursor {
  if (bytes.length < ICONDIR_BYTES) {
    throw new Error(`cursor: buffer of ${bytes.length} bytes is too short for the ICONDIR header`);
  }
  const view = viewOf(bytes);
  const type = view.getUint16(2, true);
  if (type !== RES_TYPE_CURSOR && type !== RES_TYPE_ICON) {
    throw new Error(`cursor: not a cursor/icon (ICONDIR type ${type}, expected 1 or 2)`);
  }
  const count = view.getUint16(4, true);
  if (count === 0) throw new Error('cursor: directory has no images');
  if (ICONDIR_BYTES + count * ICONDIRENTRY_BYTES > bytes.length) {
    throw new Error(`cursor: directory of ${count} entries overruns the buffer`);
  }

  const entries: DirEntry[] = [];
  for (let i = 0; i < count; i++) {
    const base = ICONDIR_BYTES + i * ICONDIRENTRY_BYTES;
    entries.push({
      hotspotX: view.getUint16(base + 4, true),
      hotspotY: view.getUint16(base + 6, true),
      imageOffset: view.getUint32(base + 12, true),
    });
  }

  // Pick the richest image: highest bit depth, then largest area (earlier entry breaks a full tie).
  let best = -1;
  let bestBits = -1;
  let bestArea = -1;
  for (let i = 0; i < count; i++) {
    const off = entries[i]?.imageOffset ?? 0;
    if (off + DIB_HEADER_BYTES > bytes.length) continue;
    const bitCount = view.getUint16(off + DIB_BITCOUNT_OFFSET, true);
    const width = view.getInt32(off + DIB_BIWIDTH_OFFSET, true);
    const height = Math.trunc(view.getInt32(off + DIB_BIHEIGHT_OFFSET, true) / 2); // biHeight = XOR + AND, so halve it
    const area = width * height;
    if (bitCount > bestBits || (bitCount === bestBits && area > bestArea)) {
      best = i;
      bestBits = bitCount;
      bestArea = area;
    }
  }
  if (best < 0) throw new Error('cursor: no image entry has a readable DIB header');

  // The hotspot comes from the selected entry, not entry 0's lower-depth fallback, matching the
  // original's Win32 best-fit, which uses the selected image's own hotspot.
  const chosen = entries[best] as DirEntry;
  const image = decodeDib(bytes, view, chosen.imageOffset);
  return {
    width: image.width,
    height: image.height,
    hotspotX: chosen.hotspotX,
    hotspotY: chosen.hotspotY,
    image,
  };
}

/**
 * Decodes one bottom-up `BITMAPINFOHEADER` DIB (the cursor's XOR colour bitmap + 1-bpp AND mask) at
 * `off` into straight RGBA. Only the uncompressed `BI_RGB` form is supported.
 */
function decodeDib(bytes: Uint8Array, view: DataView, off: number): RgbaImage {
  const width = view.getInt32(off + DIB_BIWIDTH_OFFSET, true);
  const height = Math.trunc(view.getInt32(off + DIB_BIHEIGHT_OFFSET, true) / 2);
  const bitCount = view.getUint16(off + DIB_BITCOUNT_OFFSET, true);
  const compression = view.getUint32(off + DIB_COMPRESSION_OFFSET, true);
  if (width <= 0 || height <= 0) throw new Error(`cursor: invalid DIB dimensions ${width}x${height}`);
  if (compression !== 0) throw new Error(`cursor: unsupported DIB compression ${compression} (only BI_RGB)`);
  if (bitCount !== 8 && bitCount !== 24 && bitCount !== 32) {
    throw new Error(`cursor: unsupported bit depth ${bitCount} (only 8/24/32-bpp implemented)`);
  }

  // Palette (BGRA quads) for paletted DIBs; true-colour DIBs carry the colour inline.
  const paletted = bitCount <= 8;
  const clrUsed = view.getUint32(off + DIB_CLRUSED_OFFSET, true);
  const numColors = paletted ? clrUsed || 1 << bitCount : 0;
  const paletteStart = off + DIB_HEADER_BYTES;
  const xorStart = paletteStart + numColors * 4;

  const xorRowBytes = align4(Math.ceil((bitCount * width) / 8));
  const andRowBytes = align4(Math.ceil(width / 8));
  const andStart = xorStart + xorRowBytes * height;
  if (andStart + andRowBytes * height > bytes.length) {
    throw new Error(`cursor: DIB pixel stream is truncated for ${width}x${height} @ ${bitCount}bpp`);
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcY = height - 1 - y; // rows are stored bottom-up
    const xorRow = xorStart + srcY * xorRowBytes;
    const andRow = andStart + srcY * andRowBytes;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const andBit = ((bytes[andRow + (x >> 3)] ?? 0) >> (7 - (x & 7))) & 1;
      if (andBit !== 0) continue; // AND set → transparent; leave RGBA all-zero
      let r = 0;
      let g = 0;
      let b = 0;
      if (bitCount === 8) {
        const p = paletteStart + (bytes[xorRow + x] ?? 0) * 4;
        b = bytes[p] ?? 0;
        g = bytes[p + 1] ?? 0;
        r = bytes[p + 2] ?? 0;
      } else {
        // 24/32-bpp true-colour: BGR(A) inline. A 32-bpp DIB's per-pixel alpha is ignored because the
        // AND mask governs transparency.
        const step = bitCount / 8;
        const p = xorRow + x * step;
        b = bytes[p] ?? 0;
        g = bytes[p + 1] ?? 0;
        r = bytes[p + 2] ?? 0;
      }
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = 0xff;
    }
  }
  return { width, height, rgba };
}
