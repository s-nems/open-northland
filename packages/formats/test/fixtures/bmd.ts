import { type Bmd, BOB_TYPE_8BIT, PACKED_X_SHIFT } from '../../src/bmd/index.js';
import { StorableId } from '../../src/storable.js';
import { ByteWriter } from '../support/bytes.js';

/** Writes one CMemory storable: `[u32 id=0x3E9][u32 ver=0][u32 size][size bytes]`. */
function writeCMemory(w: ByteWriter, body: Uint8Array): void {
  w.u32(StorableId.CMemory);
  w.u32(0);
  w.u32(body.length);
  w.bytes(body);
}

/**
 * Inverse of `decodeBmd` in the original's own save layout: no raw block follows a set without bobs, and
 * the used-bytes field equals the packed lines' length, as in a freshly saved file.
 */
export function encodeBmd(bmd: Bmd): Uint8Array {
  const w = new ByteWriter();
  w.u32(StorableId.CBobManager);
  w.u32(bmd.version);
  w.u32(bmd.firstBobId);
  w.u32(bmd.bobCount);
  w.u32(bmd.packedLineData.length);
  w.u32(bmd.lineControl.length);
  w.u32(bmd.generatedNonEmptyLines);
  w.u32(bmd.generatedEmptyLines);
  w.u32(bmd.generatedPackedLines);
  if (bmd.bobCount === 0) return w.result();

  const records = new ByteWriter();
  for (const { type, area, misc } of bmd.bobs) {
    for (const field of [type, area.x, area.y, area.width, area.height, misc]) records.u32(field);
  }
  writeCMemory(w, records.result());
  writeCMemory(w, bmd.packedLineData);
  const lines = new ByteWriter();
  for (const word of bmd.lineControl) lines.u32(word);
  writeCMemory(w, lines.result());
  return w.result();
}

/** A packed line-control word: first non-transparent column (`xMin`) in the high bits, byte `offset` in the low. */
export const packLineControl = (xMin: number, offset: number): number =>
  ((xMin << PACKED_X_SHIFT) | offset) >>> 0;

/** One 8-bit bob (id firstBobId=10), a 2×1 raw run of indices [4,8], serialized as a real `.bmd`. */
export const sampleBmdBytes = (): Uint8Array => {
  const bmd: Bmd = {
    version: 0,
    firstBobId: 10,
    bobCount: 1,
    generatedNonEmptyLines: 0,
    generatedEmptyLines: 0,
    generatedPackedLines: 0,
    bobs: [{ type: BOB_TYPE_8BIT, area: { x: 0, y: 0, width: 2, height: 1 }, misc: 0 }],
    packedLineData: Uint8Array.from([0x02, 4, 8, 0x00]),
    lineControl: Uint32Array.from([packLineControl(0, 0)]),
  };
  return encodeBmd(bmd);
};

/** A tiny valid glyph/bob container (2 8-bit bobs with pixels), as a decoded `Bmd`. */
export const sampleGlyphBmd = (): Bmd => ({
  version: 0,
  firstBobId: 0,
  bobCount: 2,
  generatedNonEmptyLines: 0,
  generatedEmptyLines: 0,
  generatedPackedLines: 0,
  bobs: [
    { type: BOB_TYPE_8BIT, area: { x: 0, y: 0, width: 2, height: 1 }, misc: 0 },
    { type: BOB_TYPE_8BIT, area: { x: 0, y: 0, width: 1, height: 1 }, misc: 1 },
  ],
  packedLineData: Uint8Array.from([0x02, 4, 8, 0x00, 0x01, 5, 0x00]),
  lineControl: Uint32Array.from([packLineControl(0, 0), packLineControl(0, 4)]),
});
