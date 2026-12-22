/** One 8-bpp image of a synthetic `.cur`. */
export interface CursorImageInput {
  readonly width: number;
  readonly height: number;
  readonly hotspotX: number;
  readonly hotspotY: number;
  /** `width * height` palette indices, top row first; the file stores the bottom row first. */
  readonly pixels: Uint8Array;
  /** 256 RGB triples. */
  readonly palette: Uint8Array;
  /** `width * height` marks, 1 = transparent; all opaque when left out. */
  readonly transparent?: Uint8Array;
}

const DIRECTORY_BYTES = 6;
const ENTRY_BYTES = 16;
const DIB_HEADER_BYTES = 40;
const COLOURS = 256;
const COLOUR_BYTES = 4;
const TYPE_CURSOR = 2;

/** Rows of a DIB end on a 4-byte boundary. */
const align4 = (bytes: number): number => (bytes + 3) & ~3;

/**
 * A `.cur` of 8-bpp images in one directory, so a decoder picks among them as it does on a real
 * multi-depth cursor. It names its byte offsets itself, so a wrong one in the decoder fails the round
 * trip.
 */
export function encodeCursor(images: readonly CursorImageInput[]): Uint8Array {
  const dibs = images.map(encodeDib8);
  const directory = new Uint8Array(DIRECTORY_BYTES + images.length * ENTRY_BYTES);
  const view = new DataView(directory.buffer);
  view.setUint16(2, TYPE_CURSOR, true);
  view.setUint16(4, images.length, true);
  let offset = directory.length;
  images.forEach((image, i) => {
    const entry = DIRECTORY_BYTES + i * ENTRY_BYTES;
    const bytes = dibs[i]?.length ?? 0;
    view.setUint8(entry, image.width & 0xff); // 0 stands for 256
    view.setUint8(entry + 1, image.height & 0xff);
    view.setUint16(entry + 4, image.hotspotX, true);
    view.setUint16(entry + 6, image.hotspotY, true);
    view.setUint32(entry + 8, bytes, true);
    view.setUint32(entry + 12, offset, true);
    offset += bytes;
  });
  const out = new Uint8Array(offset);
  out.set(directory);
  let at = directory.length;
  for (const dib of dibs) {
    out.set(dib, at);
    at += dib.length;
  }
  return out;
}

/** One bottom-up DIB: header, BGRA colour table, 8-bpp colour rows and the 1-bpp transparency mask. */
function encodeDib8(image: CursorImageInput): Uint8Array {
  const { width, height, pixels, palette, transparent } = image;
  const colourRow = align4(width);
  const maskRow = align4(Math.ceil(width / 8));
  const colours = DIB_HEADER_BYTES + COLOURS * COLOUR_BYTES;
  const mask = colours + colourRow * height;
  const out = new Uint8Array(mask + maskRow * height);
  const view = new DataView(out.buffer);
  view.setUint32(0, DIB_HEADER_BYTES, true);
  view.setInt32(4, width, true);
  view.setInt32(8, height * 2, true); // the colour rows and the mask rows
  view.setUint16(12, 1, true); // planes
  view.setUint16(14, 8, true); // bits per pixel
  view.setUint32(32, COLOURS, true);
  for (let i = 0; i < COLOURS; i++) {
    const entry = DIB_HEADER_BYTES + i * COLOUR_BYTES;
    out[entry] = palette[i * 3 + 2] ?? 0;
    out[entry + 1] = palette[i * 3 + 1] ?? 0;
    out[entry + 2] = palette[i * 3] ?? 0;
  }
  for (let y = 0; y < height; y++) {
    const row = height - 1 - y;
    for (let x = 0; x < width; x++) {
      out[colours + row * colourRow + x] = pixels[y * width + x] ?? 0;
      if (!transparent?.[y * width + x]) continue;
      const at = mask + row * maskRow + (x >> 3);
      out[at] = (out[at] ?? 0) | (0x80 >> (x & 7));
    }
  }
  return out;
}
