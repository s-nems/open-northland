import { rampPalette } from './palette.js';

const HEADER_BYTES = 128;
const RLE_RUN = 0xc0;
const RLE_MAX_RUN = 0x3f;
const PALETTE_MARKER = 0x0c;

/**
 * A single-plane 8bpp `.pcx` of `width * height` row-major palette indices, with per-row RLE and, if
 * given, a trailer of 256 RGB triples. It names its byte offsets itself, so a wrong one in the decoder
 * fails the round trip.
 */
export function encodePcx(input: {
  readonly width: number;
  readonly height: number;
  readonly pixels: Uint8Array;
  readonly palette?: Uint8Array;
}): Uint8Array {
  const { width, height, pixels, palette } = input;
  if (pixels.length !== width * height)
    throw new Error(`${pixels.length} pixels for a ${width}x${height} picture`);
  const rowBytes = (width + 1) & ~1;
  const header = new Uint8Array(HEADER_BYTES);
  const view = new DataView(header.buffer);
  view.setUint8(0, 0x0a); // manufacturer
  view.setUint8(1, 5); // version: 3.0 with palette
  view.setUint8(2, 1); // encoding: RLE
  view.setUint8(3, 8); // bits per pixel
  view.setUint16(8, width - 1, true); // xMax; xMin stays 0
  view.setUint16(10, height - 1, true); // yMax; yMin stays 0
  view.setUint8(65, 1); // planes
  view.setUint16(66, rowBytes, true); // bytes per line
  view.setUint16(68, 1, true); // palette type: colour
  const out = [...header];
  const row = new Uint8Array(rowBytes);
  for (let y = 0; y < height; y++) {
    row.fill(0); // the pad byte of an odd width
    row.set(pixels.subarray(y * width, (y + 1) * width));
    for (let x = 0; x < rowBytes; ) {
      const value = row[x] ?? 0;
      let run = 1;
      while (run < RLE_MAX_RUN && row[x + run] === value) run++;
      if (run > 1 || value >= RLE_RUN) out.push(RLE_RUN | run);
      out.push(value);
      x += run;
    }
  }
  if (palette !== undefined) {
    out.push(PALETTE_MARKER);
    for (const byte of palette) out.push(byte);
  }
  return Uint8Array.from(out);
}

/**
 * A small indexed picture (mixes runs and an escaped >= 0xC0 value), encoded with its palette. Pass a
 * `palette` to make two carriers distinguishable - the default ramp is shared, so two `samplePcx()`
 * files are byte-identical and cannot prove which one a decoder read.
 */
export const samplePcx = (
  palette: Uint8Array = rampPalette(),
): { bytes: Uint8Array; width: number; height: number } => {
  const width = 4;
  const height = 3;
  const pixels = Uint8Array.from([0, 0, 1, 200, 5, 5, 5, 5, 9, 0, 9, 0]);
  return { bytes: encodePcx({ width, height, pixels, palette }), width, height };
};

/** A 2×2 palette carrier (the shape the real `Data/gui/palettes/*.pcx` are: tiny image, 256-colour trailer). */
export const paletteCarrier = (): Uint8Array =>
  encodePcx({ width: 2, height: 2, pixels: Uint8Array.from([0, 1, 2, 3]), palette: rampPalette() });
