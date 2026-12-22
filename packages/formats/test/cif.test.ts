import { describe, expect, it } from 'vitest';
import { CIF_SLOT_DECODE_UNITS, decodeCifStringArray, encryptMode1 } from '../src/cif.js';
import { decodeCifStringTable } from '../src/ini.js';
import { DecodeLimitError } from '../src/limit.js';
import { StorableId } from '../src/storable.js';
import { buildCifPool } from './fixtures/cif.js';
import { u32Into } from './support/bytes.js';

/**
 * `.cif` container decoder tests. No copyrighted fixtures are committed: we synthesize a
 * CStringArray container in memory with the inverse cipher implemented by the encoder,
 * then assert the decoder recovers it. The structure mirrors the real `housetypes.cif`.
 */

const NUL = 0x00;

/** Encodes lines like the real pool: [levelByte][latin1 text][NUL]. Returns pool + offsets table. */
function buildPool(lines: ReadonlyArray<{ level: number; text: string }>): {
  pool: Uint8Array;
  offsets: Uint8Array;
} {
  const chunks: number[] = [];
  const offsetValues: number[] = [];
  for (const { level, text } of lines) {
    offsetValues.push(chunks.length);
    if (level > 0) chunks.push(level); // level 0 = no control byte; text starts directly (>= 0x20)
    for (const ch of text) chunks.push(ch.charCodeAt(0) & 0xff);
    chunks.push(NUL);
  }
  const offsets = new Uint8Array(offsetValues.length * 4);
  const ov = new DataView(offsets.buffer);
  offsetValues.forEach((v, i) => {
    ov.setUint32(i * 4, v, true);
  });
  return { pool: Uint8Array.from(chunks), offsets };
}

/**
 * Serializes a CStringArray `.cif`, encrypting its offsets and pool for a synthetic round trip. The
 * header's used-bytes figure is the pool length unless `usedBytes` overrides it.
 */
function buildCif(lines: ReadonlyArray<{ level: number; text: string }>, usedBytes?: number): Uint8Array {
  const { pool, offsets } = buildPool(lines);
  const encOffsets = Uint8Array.from(offsets);
  const encPool = Uint8Array.from(pool);
  encryptMode1(encOffsets);
  encryptMode1(encPool);

  const out: number[] = [];
  const pushU32 = u32Into(out);
  const pushCMemory = (data: Uint8Array): void => {
    pushU32(StorableId.CMemory);
    pushU32(0); // version
    pushU32(data.length);
    for (const byte of data) out.push(byte);
  };

  pushU32(StorableId.CStringArray);
  pushU32(0); // version
  pushU32(1); // forceSequentialIds
  pushU32(lines.length); // stringCount
  pushU32(lines.length); // usedIdCount
  pushU32(lines.length); // slotCount
  pushU32(usedBytes ?? pool.length); // stringPoolUsedBytes
  pushCMemory(encOffsets);
  out.push(1); // hasStringPool flag
  pushCMemory(encPool);
  return Uint8Array.from(out);
}

describe('Mode1 cipher', () => {
  it('matches the known keystream start (first byte uses key 0x47)', () => {
    // out0 = (in0 - 1) ^ 0x47  =>  encrypt of 0x00 is ((0x00 ^ 0x47) + 1) = 0x48
    const buf = Uint8Array.from([0x00]);
    encryptMode1(buf);
    expect(buf[0]).toBe(0x48);
  });
});

describe('decodeCifStringArray', () => {
  it('bounds repeated offset expansion before decoding beyond the text budget', () => {
    const pool = Uint8Array.from([2, ...new TextEncoder().encode('string "aliased"'), 0]);
    const bytes = buildCifPool(pool, new Uint8Array(1024 * 4));
    const oneLineUnits = CIF_SLOT_DECODE_UNITS + pool.length;
    const budget = { remaining: oneLineUnits * 2 };
    expect(() => decodeCifStringArray(bytes, { budget })).toThrow(DecodeLimitError);
    expect(budget.remaining).toBe(0);
    const two = buildCifPool(pool, new Uint8Array(2 * 4));
    expect(decodeCifStringArray(two, { units: oneLineUnits * 2 }).lines).toEqual([
      { level: 2, text: 'string "aliased"' },
      { level: 2, text: 'string "aliased"' },
    ]);
  });

  it('bounds scans inside a long unterminated string and visits to empty slots', () => {
    const budget = { remaining: CIF_SLOT_DECODE_UNITS + 32 };
    const long = buildCifPool(new Uint8Array(1024).fill(65), new Uint8Array(4));
    expect(() => decodeCifStringArray(long, { budget })).toThrow(DecodeLimitError);
    expect(budget.remaining).toBe(0);
    const holes = new Uint8Array(128).fill(0xff);
    const empty = buildCifPool(new Uint8Array([0]), holes);
    expect(() => decodeCifStringArray(empty, { units: 32 * CIF_SLOT_DECODE_UNITS - 1 })).toThrow(
      DecodeLimitError,
    );
    expect(decodeCifStringArray(empty, { units: 32 * CIF_SLOT_DECODE_UNITS }).lines).toEqual([]);
  });

  it('preserves overlapping offsets and unterminated tails within the work budget', () => {
    const slots = new Uint8Array(8);
    new DataView(slots.buffer).setUint32(4, 1, true);
    const bytes = buildCifPool(new TextEncoder().encode('abc'), slots);
    expect(decodeCifStringArray(bytes, { units: 2 * CIF_SLOT_DECODE_UNITS + 5 }).lines).toEqual([
      { level: 0, text: 'abc' },
      { level: 0, text: 'bc' },
    ]);
  });

  it('decodes a synthetic housetypes-shaped container', () => {
    const lines = [
      { level: 1, text: 'logichousetype' },
      { level: 2, text: 'debugname "headquarters"' },
      { level: 2, text: 'logictype 1' },
      { level: 2, text: 'logicstock 16 100 0' },
    ];
    const cif = decodeCifStringArray(buildCif(lines));

    expect(cif.forceSequentialIds).toBe(true);
    expect(cif.stringCount).toBe(4);
    expect(cif.slotCount).toBe(4);
    expect(cif.lines).toEqual(lines);
  });

  it('decodes a level-0 line (text not prefixed by a control byte)', () => {
    const lines = [{ level: 0, text: 'no level byte here' }];
    const cif = decodeCifStringArray(buildCif(lines));
    expect(cif.lines).toEqual(lines);
  });

  it('skips hole slots (INVALID offsets) and preserves canonical id order', () => {
    // Build a pool with two real strings; inject a hole between them via the offsets table.
    const real = [
      { level: 1, text: 'first' },
      { level: 2, text: 'third' },
    ];
    const { pool } = buildPool(real);
    const firstOff = 0;
    const secondOff = pool.indexOf(0) + 1; // byte after the first NUL
    const offsets = new Uint8Array(3 * 4);
    const ov = new DataView(offsets.buffer);
    ov.setUint32(0, firstOff, true);
    ov.setUint32(4, 0xffffffff, true); // hole
    ov.setUint32(8, secondOff, true);

    const encOffsets = Uint8Array.from(offsets);
    const encPool = Uint8Array.from(pool);
    encryptMode1(encOffsets);
    encryptMode1(encPool);

    const out: number[] = [];
    const pushU32 = u32Into(out);
    const pushCMemory = (data: Uint8Array): void => {
      pushU32(StorableId.CMemory);
      pushU32(0);
      pushU32(data.length);
      for (const byte of data) out.push(byte);
    };
    pushU32(StorableId.CStringArray);
    pushU32(0);
    pushU32(1); // forceSequentialIds
    pushU32(2); // stringCount
    pushU32(2); // usedIdCount
    pushU32(3); // slotCount (incl. the hole)
    pushU32(pool.length);
    pushCMemory(encOffsets);
    out.push(1);
    pushCMemory(encPool);

    const cif = decodeCifStringArray(Uint8Array.from(out));
    expect(cif.slotCount).toBe(3);
    expect(cif.lines).toEqual(real); // hole skipped, order preserved
  });

  it('reads strings past a stale used-bytes header up to the end of the pool', () => {
    const lines = [
      { level: 1, text: 'text' },
      { level: 2, text: 'stringn 1 "kept"' },
      { level: 2, text: 'stringn 2 "past the stale header"' },
    ];
    const staleUsedBytes = 'text'.length + 'stringn 1 "kept"'.length + 'stringn 2'.length;
    const cif = decodeCifStringArray(buildCif(lines, staleUsedBytes));
    expect(cif.stringPoolUsedBytes).toBe(staleUsedBytes);
    expect(cif.lines).toEqual(lines);
  });

  it('byte-preserves 0x80–0x9F payload bytes (no windows-1252 remap)', () => {
    // 0x9C is ś and 0xBF is ż in CP1250; 0x9C sits in the 0x80–0x9F range that the WHATWG
    // `TextDecoder('latin1')` alias (= windows-1252) remaps to U+0153 'œ'. The `.cif` seam must keep
    // the raw byte so the IR-layer CP1250 re-decode can recover the real letter.
    const cif = decodeCifStringArray(buildCif([{ level: 0, text: 'Najwy\xbfsze Do\x9cwiadczenie' }]));
    const text = cif.lines[0]?.text ?? '';
    expect(text.charCodeAt(text.indexOf('Do') + 2)).toBe(0x9c); // raw ś byte, not U+0153
  });

  it('throws a cif-prefixed error on a truncated header (not a raw RangeError)', () => {
    expect(() => decodeCifStringArray(new Uint8Array(0))).toThrow(/cif: read of 4 bytes overruns/);
    expect(() => decodeCifStringArray(new Uint8Array(6))).toThrow(/cif: read of 4 bytes overruns/);
  });
});

describe('decodeCifStringTable', () => {
  it('decodes a Russian table with the explicitly selected CP1251 codepage', () => {
    const cif = buildCif([
      { level: 1, text: 'text' },
      { level: 2, text: 'stringn 7 "\xcf\xf0\xe8\xe2\xe5\xf2"' },
    ]);
    expect(decodeCifStringTable(cif, 'windows-1251')[7]).toBe('Привет');
  });

  it('decodes CP1250 display letters through the full seam (ś, not S - the reported bug)', () => {
    // The real ingameguihumanwindow.cif string 130. 0xBF is ż and 0x9C is ś in CP1250; the earlier
    // windows-1252 latin1 alias mangled ś (0x9C → U+0153 → &0xff → 0x53 'S'), so this string shipped
    // as "Najwyższe DoSwiadczenie". Guards the byte-preserving `.cif` seam end to end.
    const cif = buildCif([
      { level: 1, text: 'text' },
      { level: 2, text: 'stringn 130 "Najwy\xbfsze Do\x9cwiadczenie"' },
    ]);
    expect(decodeCifStringTable(cif)[130]).toBe('Najwyższe Doświadczenie');
  });
});
