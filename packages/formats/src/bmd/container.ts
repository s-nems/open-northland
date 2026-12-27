/**
 * `.bmd` "bob" container decoder - CBobManager (storable id 0x3F4).
 *
 * A `.bmd` holds a framed sprite set ("bobs"): GUI windows, settler animation frames, terrain bobs.
 * On disk it is one serialized `CStorable`:
 *
 *   [u32 id=0x3F4][u32 version]                  storable header
 *   [u32 firstBobId]                             id of bob[0]; bob N lives at index (id - firstBobId)
 *   [u32 bobCount]
 *   [u32 packedLineDataUsedBytes]
 *   [u32 lineControlCount]
 *   [u32 generatedNonEmptyLines]                 generator bookkeeping (carried, not interpreted)
 *   [u32 generatedEmptyLines]
 *   [u32 generatedPackedLines]
 *   if bobCount != 0, three CMemory storables follow (each [u32 id=0x3E9][u32 ver][u32 size][bytes]):
 *     (1) bob-data array   = bobCount × 24-byte records {i32 type, i32 x,y,w,h, u32 misc}
 *     (2) packed-line data = the RLE-ish byte stream the per-scanline pixels decode from
 *     (3) line-control     = lineControlCount × u32, indexed by absolute Y; each packs
 *                            [xMin (top 10 bits)][offset into packed-line data (low 22 bits)]
 *
 * The layout was established through byte-level inspection of sprite containers from an owned game
 * copy. It is documented in `docs/formats/GRAPHICS.md` and pinned by synthetic round-trip tests.
 */

import { ByteCursor, viewOf } from '../byte-cursor.js';
import { readCMemory, StorableId } from '../storable.js';

const BMD_ID = StorableId.CBobManager; // 0x3F4
const BOB_RECORD_BYTES = 24; // i32 type + 4×i32 rect + u32 misc

/** Line-control packing: a u32 = [xMin: 10 bits][packed offset: 22 bits]. */
export const PACKED_OFFSET_MASK = 0x003fffff; // low 22 bits = byte offset into packed-line data
export const PACKED_X_SHIFT = 22; // high 10 bits = xMin (first non-transparent column)

/** An empty/absent bob slot with no pixels. */
export const BOB_TYPE_EMPTY = 0;
/** 8-bit bob: each raw-run byte is a palette index. */
export const BOB_TYPE_8BIT = 1;
/** 1-bit mask bob - the shadow silhouettes: a raw run carries no pixel bytes
 *  (the run itself is the coverage); set pixels draw as index 0xFF. */
export const BOB_TYPE_1BIT = 2;
/**
 * Time-mask bob: each raw-run pixel is `[value, timeByte]`. The second byte is a 0–255 visibility
 * threshold used by the progressive building-construction reveal.
 */
export const BOB_TYPE_TIMEMASK = 3;
/**
 * Double-byte bob: each raw-run pixel is `[index, second]`. The second byte reads as per-pixel alpha
 * for the soft decals (measured medians: ferns 172, smoke 77, waves ~35) or as a construction-progress
 * threshold for the `[GfxHouse]` bobs; `decodeBobFrame`'s `secondByte` option picks the reading.
 */
export const BOB_TYPE_DOUBLE8BIT = 4;

/** Coverage of a written pixel of a non-alpha bob type (8-bit / 1-bit mask / TimeMask): fully opaque. */
export const BOB_ALPHA_OPAQUE = 0xff;

/** Index written for a set pixel of a 1-bit mask bob. */
export const BOB_MASK_INDEX = 0xff;

/** An axis-aligned bob rectangle (origin + size), all signed ints (offsets can be negative). */
export interface BobArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** One bob record from the bob-data array (24 bytes on disk). */
export interface BobRecord {
  /** Bob kind (0 = empty/absent slot; nonzero = 1-bit / 8-bit / double-byte variants). Carried raw. */
  readonly type: number;
  /**
   * The bob's draw rectangle: `width`×`height` is the frame size, `x`/`y` the draw offset relative to
   * the entity's anchor (often negative). Not an index into the packed-line data; that is {@link misc}.
   */
  readonly area: BobArea;
  /**
   * The bob's first-line index into the global line-control array (record+0x14): its `height` scanlines
   * are `lineControl[misc .. misc+height)`. That array stacks every bob's scanlines contiguously, so
   * this, not `area.y`, is the base a frame decode walks from.
   */
  readonly misc: number;
}

/** A decoded `.bmd` (CBobManager) container: header fields + typed records + the two raw blocks. */
export interface Bmd {
  /** Storable version word from the header (carried, not interpreted). */
  readonly version: number;
  /** Id of `bobs[0]`; bob with id `n` is `bobs[n - firstBobId]`. */
  readonly firstBobId: number;
  /** Number of bob records (and the length of {@link bobs}). */
  readonly bobCount: number;
  /** Generator bookkeeping counters (record+0x18..0x20), carried for faithful round-trips. */
  readonly generatedNonEmptyLines: number;
  readonly generatedEmptyLines: number;
  readonly generatedPackedLines: number;
  /** The bob records, in index order. Empty when `bobCount === 0`. */
  readonly bobs: readonly BobRecord[];
  /** Raw packed-line byte stream (logical length = the header's `packedLineDataUsedBytes`). */
  readonly packedLineData: Uint8Array;
  /** Line-control words, indexed by absolute Y; see {@link PACKED_OFFSET_MASK} / {@link PACKED_X_SHIFT}. */
  readonly lineControl: Uint32Array;
}

/**
 * Decodes a `.bmd` (CBobManager) container into its header, typed bob records, and the two raw blocks.
 * Throws a `bmd:`-prefixed error on a wrong root id or a structurally short buffer.
 */
export function decodeBmd(bytes: Uint8Array): Bmd {
  const r = new ByteCursor(bytes, 'bmd');

  const id = r.u32();
  const version = r.u32();
  if (id !== BMD_ID) {
    throw new Error(`bmd: root is not a CBobManager (0x3F4); got 0x${id.toString(16)}`);
  }

  const firstBobId = r.u32();
  const bobCount = r.u32();
  const packedLineDataUsedBytes = r.u32();
  const lineControlCount = r.u32();
  const generatedNonEmptyLines = r.u32();
  const generatedEmptyLines = r.u32();
  const generatedPackedLines = r.u32();

  if (bobCount === 0) {
    return {
      version,
      firstBobId,
      bobCount,
      generatedNonEmptyLines,
      generatedEmptyLines,
      generatedPackedLines,
      bobs: [],
      packedLineData: new Uint8Array(0),
      lineControl: new Uint32Array(0),
    };
  }

  // (1) bob-data CMemory: bobCount × 24-byte records.
  const bobMem = readCMemory(r);
  const needed = bobCount * BOB_RECORD_BYTES;
  if (bobMem.length < needed) {
    throw new Error(`bmd: bob-data block is ${bobMem.length} bytes, need ${needed} for ${bobCount} records`);
  }
  const bobView = viewOf(bobMem);
  const bobs: BobRecord[] = [];
  for (let i = 0; i < bobCount; i++) {
    const base = i * BOB_RECORD_BYTES;
    bobs.push({
      type: bobView.getInt32(base + 0, true),
      area: {
        x: bobView.getInt32(base + 4, true),
        y: bobView.getInt32(base + 8, true),
        width: bobView.getInt32(base + 12, true),
        height: bobView.getInt32(base + 16, true),
      },
      misc: bobView.getUint32(base + 20, true),
    });
  }

  // (2) packed-line CMemory: a raw byte stream. The header's used-bytes is the logical length; the
  // CMemory may be allocated larger, so clamp to the smaller of the logical and allocated sizes.
  const packedMemRaw = readCMemory(r);
  const packedLen = Math.min(packedMemRaw.length, packedLineDataUsedBytes);
  const packedLineData = packedMemRaw.subarray(0, packedLen);

  // (3) line-control CMemory: lineControlCount × u32 (little-endian).
  const lineMem = readCMemory(r);
  const lineNeeded = lineControlCount * 4;
  if (lineMem.length < lineNeeded) {
    throw new Error(
      `bmd: line-control block is ${lineMem.length} bytes, need ${lineNeeded} for ${lineControlCount} entries`,
    );
  }
  const lineView = viewOf(lineMem);
  const lineControl = new Uint32Array(lineControlCount);
  for (let i = 0; i < lineControlCount; i++) {
    lineControl[i] = lineView.getUint32(i * 4, true);
  }

  return {
    version,
    firstBobId,
    bobCount,
    generatedNonEmptyLines,
    generatedEmptyLines,
    generatedPackedLines,
    bobs,
    packedLineData: Uint8Array.from(packedLineData),
    lineControl,
  };
}
