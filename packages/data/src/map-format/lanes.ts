import { z } from 'zod';

// Globals of Node 16 on and of every browser, which this package's ES2022 lib leaves undeclared.
declare function atob(data: string): string;
declare function btoa(data: string): string;

/** The widths a lane packs its values at, narrowest first. */
export const LANE_ENCODINGS = ['u8', 'u16', 'u32'] as const;
export type LaneEncoding = (typeof LANE_ENCODINGS)[number];

/** A run of unsigned integers: standard padded base64 of the values packed little-endian at `encoding`. */
export const Lane = z.strictObject({ encoding: z.enum(LANE_ENCODINGS), data: z.string() });
export type Lane = z.infer<typeof Lane>;

/** How many values a lane holds: one per cell of a `width x height` grid (row-major), or `length`. */
export type LaneShape =
  | { readonly kind: 'cell'; readonly width: number; readonly height: number }
  | { readonly kind: 'column'; readonly length: number };

/** The values a lane may hold, both ends inclusive; `min` defaults to 0. */
export interface LaneBound {
  readonly min?: number;
  readonly max: number;
}

/** A decoded lane, at the narrowest width that holds its bound's `max`. */
export type LaneValues = Uint8Array | Uint16Array | Uint32Array;

/** A lane the reader refuses. `path` names the lane in its document, such as `ground.a`; `entry` the
 *  offending entry, such as `[300500] (x 500, y 300)`. */
export class LaneError extends Error {
  readonly path: string;

  constructor(path: string, reason: string, entry = '') {
    super(`${path}${entry}: ${reason}`);
    this.name = 'LaneError';
    this.path = path;
  }
}

const BYTE_BITS = 8;
const WIDTH_BYTES: Readonly<Record<LaneEncoding, number>> = { u8: 1, u16: 2, u32: 4 };
const WIDTH_MAX: Readonly<Record<LaneEncoding, number>> = { u8: 0xff, u16: 0xffff, u32: 0xffff_ffff };
/** Bytes per `String.fromCharCode` call, well under every engine's argument limit. */
const CHARS_PER_CALL = 0x8000;
/** Base64 turns each 3 bytes into 4 characters. */
const BASE64_GROUP_BYTES = 3;
const BASE64_GROUP_CHARS = 4;

/** Packs `values` at the narrowest width that holds the largest; a value that is not a u32 throws. */
export function encodeLane(values: ArrayLike<number>): Lane {
  let largest = 0;
  for (let i = 0; i < values.length; i++) {
    const value = values[i] ?? 0;
    if (!Number.isInteger(value) || value < 0 || value > WIDTH_MAX.u32) {
      throw new RangeError(`lane value ${value} at index ${i} is not an unsigned 32-bit integer`);
    }
    if (value > largest) largest = value;
  }
  const encoding = narrowestEncoding(largest);
  return { encoding, data: packBase64(values, WIDTH_BYTES[encoding]) };
}

/** Decodes a lane of any width and checks its length against `shape` and every value against `bound`.
 *  A refusal names the cell as `x, y` on a cell lane and the index otherwise. */
export function decodeLane(lane: Lane, shape: LaneShape, bound: LaneBound, path: string): LaneValues {
  const length = shape.kind === 'cell' ? shape.width * shape.height : shape.length;
  const width = WIDTH_BYTES[lane.encoding];
  const bytes = laneBytes(lane, path);
  if (bytes.length !== length * width) {
    throw new LaneError(
      path,
      `${bytes.length} bytes decoded, ${length} ${lane.encoding} values need ${length * width}`,
    );
  }
  assertPadded(lane, bytes.length, path);
  const min = bound.min ?? 0;
  const values = valuesFor(bound.max, length);
  for (let i = 0; i < length; i++) {
    const value = packedValue(bytes, i * width, width);
    if (value < min || value > bound.max) {
      throw new LaneError(path, `value ${value} is outside ${min}..${bound.max}`, where(shape, i));
    }
    values[i] = value;
  }
  return values;
}

/** Packs strictly ascending indexes as a gap-coded set: the first index, then each difference to the
 *  previous one. Indexes out of order throw. */
export function encodeIndexSet(indexes: ArrayLike<number>): Lane {
  const gaps = new Array<number>(indexes.length);
  let previous = -1;
  for (let i = 0; i < indexes.length; i++) {
    const index = indexes[i] ?? 0;
    if (index <= previous) throw new RangeError(`set index ${index} at entry ${i} does not ascend`);
    gaps[i] = i === 0 ? index : index - previous;
    previous = index;
  }
  return encodeLane(gaps);
}

/** Decodes a gap-coded set of a grid with `size` nodes or cells into its ascending indexes. Every gap
 *  after the first is at least 1 and every index below `size`. */
export function decodeIndexSet(lane: Lane, size: number, path: string): Uint32Array {
  const width = WIDTH_BYTES[lane.encoding];
  const bytes = laneBytes(lane, path);
  if (bytes.length % width !== 0) {
    throw new LaneError(path, `${bytes.length} bytes decoded, not a whole number of ${lane.encoding} values`);
  }
  assertPadded(lane, bytes.length, path);
  const indexes = new Uint32Array(bytes.length / width);
  let index = 0;
  for (let i = 0; i < indexes.length; i++) {
    const gap = packedValue(bytes, i * width, width);
    if (i > 0 && gap === 0) throw new LaneError(path, `gap 0 repeats index ${index}`, `[${i}]`);
    index += gap;
    if (index >= size) throw new LaneError(path, `index ${index} lies past the grid's ${size}`, `[${i}]`);
    indexes[i] = index;
  }
  return indexes;
}

function narrowestEncoding(value: number): LaneEncoding {
  return LANE_ENCODINGS.find((encoding) => value <= WIDTH_MAX[encoding]) ?? 'u32';
}

function valuesFor(max: number, length: number): LaneValues {
  switch (narrowestEncoding(max)) {
    case 'u8':
      return new Uint8Array(length);
    case 'u16':
      return new Uint16Array(length);
    case 'u32':
      return new Uint32Array(length);
  }
}

function where(shape: LaneShape, index: number): string {
  if (shape.kind === 'column') return `[${index}]`;
  return `[${index}] (x ${index % shape.width}, y ${Math.floor(index / shape.width)})`;
}

function packBase64(values: ArrayLike<number>, width: number): string {
  const bytes = new Uint8Array(values.length * width);
  for (let i = 0; i < values.length; i++) {
    const value = values[i] ?? 0;
    // A Uint8Array store keeps the low byte of the shifted value.
    for (let b = 0; b < width; b++) bytes[i * width + b] = value >>> (b * BYTE_BITS);
  }
  let binary = '';
  for (let at = 0; at < bytes.length; at += CHARS_PER_CALL) {
    binary += Reflect.apply(String.fromCharCode, null, bytes.subarray(at, at + CHARS_PER_CALL));
  }
  return btoa(binary);
}

/** The little-endian value of `width` bytes at `at`, read from a binary string. */
function packedValue(bytes: string, at: number, width: number): number {
  const low = bytes.charCodeAt(at);
  if (width === WIDTH_BYTES.u8) return low;
  const word = low | (bytes.charCodeAt(at + 1) << BYTE_BITS);
  if (width === WIDTH_BYTES.u16) return word;
  const high = bytes.charCodeAt(at + 2) | (bytes.charCodeAt(at + 3) << BYTE_BITS);
  return (word | (high << (2 * BYTE_BITS))) >>> 0;
}

/** The lane's bytes as a binary string, one character per byte. */
function laneBytes(lane: Lane, path: string): string {
  try {
    return atob(lane.data);
  } catch {
    throw new LaneError(path, 'data is not base64');
  }
}

/** `atob` also takes unpadded text and skips whitespace. Padded text without whitespace is exactly four
 *  characters per started three bytes and ends in `=` whenever the last group is short; whitespace
 *  could only make up that length where the padding is missing, which the ending catches. */
function assertPadded(lane: Lane, byteCount: number, path: string): void {
  const padded = Math.ceil(byteCount / BASE64_GROUP_BYTES) * BASE64_GROUP_CHARS;
  const short = byteCount % BASE64_GROUP_BYTES !== 0;
  if (lane.data.length !== padded || (short && !lane.data.endsWith('='))) {
    throw new LaneError(path, 'data is not padded base64 without line breaks');
  }
}
