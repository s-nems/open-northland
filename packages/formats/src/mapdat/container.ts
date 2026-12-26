/**
 * `map.dat` chunk container: the `hoix`-chunk table walk and the raw `lsiz` grid dims. The 0x20-byte
 * chunk header layout and the payload checksum are documented in `docs/formats/MAPDAT.md`.
 *
 * Group chunks (`logi`, `lgmm`, `emmm`) and the `xend`/`tend` terminators carry length 0 and their
 * sub-chunks follow immediately, so one `offset += 0x20 + length` walk visits every chunk.
 */

import { decodeLatin1, viewOf } from '../byte-cursor.js';
import { DecodeLimitError } from '../limit.js';

/** "hoix" little-endian - the chunk marker every header opens with. */
export const HOIX_MARKER = 0x78696f68;
/** Chunk header length: marker, id, version, length, depth, checksum, 2 reserved (8 × u32). */
export const CHUNK_HEADER_SIZE = 0x20;
/** "xend" little-endian (disk bytes "dnex") - a group terminator chunk. */
export const XEND_ID = 0x78656e64;
/** "tend" little-endian (disk bytes "dnet") - the top-level terminator chunk. */
export const TEND_ID = 0x74656e64;

/** One `hoix` chunk: its parsed header and a zero-copy view of its payload. */
export interface MapDatChunk {
  /** Raw u32 id as stored on disk (low->high bytes). */
  readonly id: number;
  /** Human-readable 4-char tag: the id bytes reversed (disk "zisl" => "lsiz"). */
  readonly tag: string;
  readonly version: number;
  /** Payload size in bytes (0 for group/terminator chunks). */
  readonly length: number;
  /** Header +0x10 field, 0 on every chunk of the owned corpus. */
  readonly depth: number;
  /** Payload checksum as stored (algorithm in docs/formats/MAPDAT.md; not validated here). */
  readonly checksum: number;
  /** Absolute byte offset of the payload from the start of the file. */
  readonly payloadOffset: number;
  /** View into the source buffer over `[payloadOffset, payloadOffset + length)` - not a copy. */
  readonly payload: Uint8Array;
}

/** A decoded `map.dat`: the flat chunk table in file order. */
export interface MapDat {
  readonly chunks: readonly MapDatChunk[];
}

/** The `lsiz` grid dimensions (cells = width × height, row-major). */
export interface MapDatSize {
  readonly width: number;
  readonly height: number;
}

/** A raw u32 id (low->high disk bytes) to its reversed 4-char ASCII tag ("zisl" => "lsiz"). */
function idToTag(id: number): string {
  const b0 = id & 0xff;
  const b1 = (id >>> 8) & 0xff;
  const b2 = (id >>> 16) & 0xff;
  const b3 = (id >>> 24) & 0xff;
  return decodeLatin1(Uint8Array.of(b3, b2, b1, b0));
}

/**
 * Decodes a `map.dat` container into its flat chunk table, walking every chunk to EOF including the
 * `xend`/`tend` terminators. Throws on a header whose marker is not `hoix` or a payload that overruns
 * the buffer.
 */
export function decodeMapDat(bytes: Uint8Array): MapDat {
  const view = viewOf(bytes);
  const chunks: MapDatChunk[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    if (offset + CHUNK_HEADER_SIZE > bytes.length) {
      throw new Error(`mapdat: chunk header at offset ${offset} overruns buffer of ${bytes.length} bytes`);
    }
    const marker = view.getUint32(offset, true);
    if (marker !== HOIX_MARKER) {
      throw new Error(`mapdat: expected hoix marker at offset ${offset}, got 0x${marker.toString(16)}`);
    }
    const id = view.getUint32(offset + 0x04, true);
    const version = view.getUint32(offset + 0x08, true);
    const length = view.getUint32(offset + 0x0c, true);
    const depth = view.getUint32(offset + 0x10, true);
    const checksum = view.getUint32(offset + 0x14, true);

    const payloadOffset = offset + CHUNK_HEADER_SIZE;
    if (payloadOffset + length > bytes.length) {
      throw new Error(
        `mapdat: chunk "${idToTag(id)}" payload [${payloadOffset}, ${payloadOffset + length}) overruns buffer of ${bytes.length} bytes`,
      );
    }

    chunks.push({
      id,
      tag: idToTag(id),
      version,
      length,
      depth,
      checksum,
      payloadOffset,
      payload: bytes.subarray(payloadOffset, payloadOffset + length),
    });

    offset = payloadOffset + length;
  }

  return { chunks };
}

/** Returns the first chunk with the given tag (file order), or undefined if absent. */
export function findChunk(map: MapDat, tag: string): MapDatChunk | undefined {
  return map.chunks.find((c) => c.tag === tag);
}

/**
 * Decodes the `lsiz` chunk's raw `[u32 width][u32 height]` grid dimensions, which match the `map.cif`
 * logic-header `mapsize` exactly on the owned maps. Throws when `lsiz` is missing or its payload is
 * not 8 bytes, and a {@link DecodeLimitError} when the grid holds more than `maxCells` cells.
 */
export function decodeMapSize(map: MapDat, maxCells = Number.POSITIVE_INFINITY): MapDatSize {
  const chunk = findChunk(map, 'lsiz');
  if (chunk === undefined) {
    throw new Error('mapdat: no lsiz chunk (cannot determine grid dimensions)');
  }
  if (chunk.length !== 8) {
    throw new Error(`mapdat: lsiz payload is ${chunk.length} bytes, expected 8 (u32 width+height)`);
  }
  const view = viewOf(chunk.payload);
  const width = view.getUint32(0, true);
  const height = view.getUint32(4, true);
  if (width === 0 || height === 0) {
    throw new Error(`mapdat: lsiz dimensions must be positive, got ${width}x${height}`);
  }
  if (width * height > maxCells) {
    throw new DecodeLimitError(`mapdat: lsiz ${width}x${height} is more than ${maxCells} cells`);
  }
  return { width, height };
}
