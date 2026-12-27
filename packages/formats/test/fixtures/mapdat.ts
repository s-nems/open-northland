import {
  CHUNK_HEADER_SIZE,
  HOIX_MARKER,
  MAP_LAYER_CODEC_X6,
  MAP_LAYER_CODEC_X8,
  type MapDatSize,
} from '../../src/mapdat/index.js';
import { ByteWriter, le32 } from '../support/bytes.js';

/** The raw u32 id of a 4-char tag ("lsiz"), whose disk bytes are the tag reversed. */
export function tagToId(tag: string): number {
  return new DataView(Uint8Array.from(tag, (c) => c.charCodeAt(0)).buffer).getUint32(0);
}

/** One chunk to serialize; a header field left out is 0, and the checksum is never computed. */
export interface MapDatChunkInput {
  readonly tag: string;
  readonly version?: number;
  readonly depth?: number;
  readonly checksum?: number;
  readonly payload?: Uint8Array;
}

/** Inverse of `decodeMapDat`: each chunk's header and payload, one after the other. */
export function encodeMapDat(chunks: readonly MapDatChunkInput[]): Uint8Array {
  const out = new ByteWriter();
  for (const { tag, version = 0, depth = 0, checksum = 0, payload = new Uint8Array(0) } of chunks) {
    const header = [HOIX_MARKER, tagToId(tag), version, payload.length, depth, checksum];
    for (const field of header) out.u32(field);
    out.bytes(new Uint8Array(CHUNK_HEADER_SIZE - header.length * 4)); // reserved
    out.bytes(payload);
  }
  return out.result();
}

/** An `lsiz` payload: `[u32 width][u32 height]`. */
export function encodeMapSize(size: MapDatSize): Uint8Array {
  return Uint8Array.from([...le32(size.width), ...le32(size.height)]);
}

/** The constant sub-format byte at inner offset +0x0C, 0x72 on every real layer. */
export const MAP_LAYER_SUBFORMAT = 0x72;
const RLE_RUN = 0x80;
const RLE_MAX_COUNT = 0x7f;

/**
 * The `pck` control stream of `cells`: a run for two or more equal elements, a literal for the rest, both
 * capped at 127. The original generator's own boundaries are not reproduced.
 */
function packRle(cells: Uint8Array | Uint16Array): number[] {
  const element = (value: number): number[] =>
    cells.BYTES_PER_ELEMENT === 1 ? [value] : [value & 0xff, value >>> 8];
  const stream: number[] = [];
  let literal: number[] = [];
  const flush = (): void => {
    if (literal.length > 0) stream.push(literal.length, ...literal.flatMap(element));
    literal = [];
  };
  for (let i = 0; i < cells.length; ) {
    const value = cells[i] ?? 0;
    let run = 1;
    while (run < RLE_MAX_COUNT && cells[i + run] === value) run++;
    if (run > 1) {
      flush();
      stream.push(RLE_RUN | run, ...element(value));
    } else {
      literal.push(value);
      if (literal.length === RLE_MAX_COUNT) flush();
    }
    i += run;
  }
  flush();
  return stream;
}

/** A layer payload: the 21-byte inner header, then the control stream. */
function packLayer(cells: Uint8Array | Uint16Array, codec: string, version: number): Uint8Array {
  const stream = packRle(cells);
  const innerSize = le32(16 + stream.length);
  const ascii = (text: string): number[] => [...text].map((c) => c.charCodeAt(0));
  return Uint8Array.from([
    version,
    ...innerSize,
    ...ascii('kcp'),
    ...ascii(codec),
    MAP_LAYER_SUBFORMAT,
    ...le32(cells.byteLength),
    ...innerSize,
    ...stream,
  ]);
}

/** Inverse of `unpackMapLayer`. */
export function packMapLayer(cells: Uint8Array, version = 1): Uint8Array {
  return packLayer(cells, MAP_LAYER_CODEC_X8, version);
}

/** Inverse of `unpackX6elLayer`. */
export function packX6elLayer(cells: Uint16Array, version = 1): Uint8Array {
  return packLayer(cells, MAP_LAYER_CODEC_X6, version);
}

/** Encodes a name-dictionary payload: `[u32 count]` then per entry `[u8 len][bytes][0x00]`. */
export function encodeStringList(names: readonly string[]): Uint8Array {
  const bytes: number[] = [...le32(names.length)];
  for (const n of names) {
    bytes.push(n.length);
    for (let i = 0; i < n.length; i++) bytes.push(n.charCodeAt(i) & 0xff);
    bytes.push(0);
  }
  return Uint8Array.from(bytes);
}

/**
 * Builds a synthetic `map.dat`: an `lsiz` dims chunk + an `lmlt` landscape-object layer (a row-major
 * `2W × 2H` half-cell grid, RLE-packed). `halfCells` is the raw lane
 * (4 values per cell as a 2×2 block spanning two lane rows). No copyrighted bytes - the encoder
 * round-trips the decoder under test.
 */
export function buildMapDat(width: number, height: number, halfCells: number[]): Uint8Array {
  return encodeMapDat([
    { tag: 'lsiz', version: 1, payload: encodeMapSize({ width, height }) },
    { tag: 'lmlt', version: 1, payload: packMapLayer(Uint8Array.from(halfCells)) },
  ]);
}
