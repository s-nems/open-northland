import { base64ToBytes, bytesToBase64 } from '@open-northland/data';

/** The widths a lane packs its values at, narrowest first. */
export const LANE_ENCODINGS = ['u8', 'u16', 'u32'] as const;
export type LaneEncoding = (typeof LANE_ENCODINGS)[number];

/** A run of unsigned integers: standard padded base64 of the values packed little-endian at `encoding`. */
export interface Lane {
  readonly encoding: LaneEncoding;
  readonly data: string;
}

/** The coding of a lane that holds a set of ascending indexes as gaps: the first index, then each
 *  difference to the one before. */
export const GAP_CODING = 'gaps';

/** A set of ascending indexes, stored as a lane of their gaps that says so. */
export interface IndexSet {
  readonly encoding: LaneEncoding;
  readonly coding: typeof GAP_CODING;
  readonly data: string;
}

/** How many values a lane holds: one per cell of a `width x height` grid (row-major), or `length`. */
export type LaneShape =
  | { readonly kind: 'cell'; readonly width: number; readonly height: number }
  | { readonly kind: 'column'; readonly length: number };

/** The values a lane may hold, both ends inclusive; `min` defaults to 0. */
export interface LaneBound {
  readonly min?: number;
  readonly max: number;
}

/** The typed array a lane decodes into at each in-memory width. */
export interface LaneArrays {
  readonly u8: Uint8Array;
  readonly u16: Uint16Array;
  readonly u32: Uint32Array;
}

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
const LANE_ARRAYS: { readonly [E in LaneEncoding]: new (length: number) => LaneArrays[E] } = {
  u8: Uint8Array,
  u16: Uint16Array,
  u32: Uint32Array,
};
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
  return { encoding, data: bytesToBase64(packedBytes(values, WIDTH_BYTES[encoding])) };
}

/** Decodes a lane packed at any width into a `memory`-wide array, the width the caller keeps the lane's
 *  kind at whatever this map holds, and checks its length against `shape` and every value against
 *  `bound`. A value `memory` cannot hold is refused like one past the bound. A refusal names the cell
 *  as `x, y` on a cell lane and the index otherwise. */
export function decodeLane<Memory extends LaneEncoding>(
  lane: Lane,
  shape: LaneShape,
  bound: LaneBound,
  memory: Memory,
  path: string,
): LaneArrays[Memory] {
  const length = shape.kind === 'cell' ? shape.width * shape.height : shape.length;
  const width = packedWidth(lane, path);
  const bytes = laneBytes(lane, path);
  if (bytes.length !== length * width) {
    throw new LaneError(
      path,
      `${bytes.length} bytes decoded, ${length} ${lane.encoding} values need ${length * width}`,
    );
  }
  assertPadded(lane, bytes.length, path);
  const min = bound.min ?? 0;
  const max = Math.min(bound.max, WIDTH_MAX[memory]);
  const values = new LANE_ARRAYS[memory](length);
  for (let i = 0; i < length; i++) {
    const value = packedValue(bytes, i * width, width);
    if (value < min || value > max) {
      throw new LaneError(path, `value ${value} is outside ${min}..${max}`, where(shape, i));
    }
    values[i] = value;
  }
  return values;
}

/** Packs strictly ascending indexes as a gap-coded set: the first index, then each difference to the
 *  previous one. Indexes out of order throw. */
export function encodeIndexSet(indexes: ArrayLike<number>): IndexSet {
  const gaps = new Array<number>(indexes.length);
  let previous = -1;
  for (let i = 0; i < indexes.length; i++) {
    const index = indexes[i] ?? 0;
    if (index <= previous) throw new RangeError(`set index ${index} at entry ${i} does not ascend`);
    gaps[i] = i === 0 ? index : index - previous;
    previous = index;
  }
  const { encoding, data } = encodeLane(gaps);
  return { encoding, coding: GAP_CODING, data };
}

/** Decodes a gap-coded set of a grid with `size` nodes or cells into its ascending indexes. Every gap
 *  after the first is at least 1 and every index below `size`. */
export function decodeIndexSet(lane: IndexSet, size: number, path: string): Uint32Array {
  const width = packedWidth(lane, path);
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

/** Bytes per value of the lane's tag; a tag no width has refuses the lane. */
function packedWidth(lane: Lane, path: string): number {
  if (!LANE_ENCODINGS.includes(lane.encoding)) {
    throw new LaneError(path, `encoding ${String(lane.encoding)} is not one of ${LANE_ENCODINGS.join(', ')}`);
  }
  return WIDTH_BYTES[lane.encoding];
}

function where(shape: LaneShape, index: number): string {
  if (shape.kind === 'column') return `[${index}]`;
  return `[${index}] (x ${index % shape.width}, y ${Math.floor(index / shape.width)})`;
}

function packedBytes(values: ArrayLike<number>, width: number): Uint8Array {
  const bytes = new Uint8Array(values.length * width);
  for (let i = 0; i < values.length; i++) {
    const value = values[i] ?? 0;
    // A Uint8Array store keeps the low byte of the shifted value.
    for (let b = 0; b < width; b++) bytes[i * width + b] = value >>> (b * BYTE_BITS);
  }
  return bytes;
}

/** The little-endian value of `width` bytes at `at`. */
function packedValue(bytes: Uint8Array, at: number, width: number): number {
  const low = bytes[at] ?? 0;
  if (width === WIDTH_BYTES.u8) return low;
  const word = low | ((bytes[at + 1] ?? 0) << BYTE_BITS);
  if (width === WIDTH_BYTES.u16) return word;
  const high = (bytes[at + 2] ?? 0) | ((bytes[at + 3] ?? 0) << BYTE_BITS);
  return (word | (high << (2 * BYTE_BITS))) >>> 0;
}

function laneBytes(lane: Lane, path: string): Uint8Array {
  try {
    return base64ToBytes(lane.data);
  } catch {
    throw new LaneError(path, 'data is not base64');
  }
}

/** The decoder also takes unpadded text and skips whitespace. Padded text without whitespace is
 *  exactly four characters per started three bytes and ends in `=` whenever the last group is short;
 *  whitespace could only make up that length where the padding is missing, which the ending catches. */
function assertPadded(lane: Lane, byteCount: number, path: string): void {
  const padded = Math.ceil(byteCount / BASE64_GROUP_BYTES) * BASE64_GROUP_CHARS;
  const short = byteCount % BASE64_GROUP_BYTES !== 0;
  if (lane.data.length !== padded || (short && !lane.data.endsWith('='))) {
    throw new LaneError(path, 'data is not padded base64 without line breaks');
  }
}
