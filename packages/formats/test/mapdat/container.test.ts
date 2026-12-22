import { describe, expect, it } from 'vitest';
import { DecodeLimitError } from '../../src/limit.js';
import { decodeMapDat, decodeMapSize, HOIX_MARKER } from '../../src/mapdat/index.js';
import { encodeMapDat, encodeMapSize, tagToId } from '../fixtures/mapdat.js';
import { le32 } from '../support/bytes.js';

describe('decodeMapDat', () => {
  it('round-trips a flat chunk table (tags, versions, depths, payloads)', () => {
    const lmhe = Uint8Array.of(0x70, 0x63, 0x6b); // arbitrary "pck"-ish packed bytes
    const bytes = encodeMapDat([
      { tag: 'logi', version: 0, depth: 0 }, // group bracket, length 0
      { tag: 'lgmm', version: 0, depth: 0 },
      { tag: 'lsiz', version: 1, payload: encodeMapSize({ width: 128, height: 218 }) },
      { tag: 'lmhe', version: 1, payload: lmhe },
      { tag: 'xend', version: 0 },
      { tag: 'emmm', version: 0 },
      { tag: 'xend', version: 0 },
      { tag: 'tend', version: 0 },
    ]);

    const map = decodeMapDat(bytes);
    expect(map.chunks.map((c) => c.tag)).toEqual([
      'logi',
      'lgmm',
      'lsiz',
      'lmhe',
      'xend',
      'emmm',
      'xend',
      'tend',
    ]);
    // Group/terminator chunks carry a zero-length payload.
    expect(map.chunks[0]?.length).toBe(0);
    expect(map.chunks[0]?.payload.length).toBe(0);
    // The raw payload view is recovered exactly.
    expect(map.chunks[3]?.tag).toBe('lmhe');
    expect(map.chunks[3]?.version).toBe(1);
    expect(map.chunks[3]?.payload).toEqual(lmhe);
    // Walked the whole file: no trailing bytes consumed past the last chunk.
    const last = map.chunks[map.chunks.length - 1];
    expect((last?.payloadOffset ?? 0) + (last?.length ?? 0)).toBe(bytes.length);
  });

  it('throws on a non-hoix marker', () => {
    // A header whose marker is wrong (0xDEADBEEF) instead of "hoix".
    const bad = Uint8Array.from([
      ...le32(0xdeadbeef),
      ...le32(tagToId('lsiz')),
      ...le32(1),
      ...le32(0),
      ...le32(0),
      ...le32(0),
      ...le32(0),
      ...le32(0),
    ]);
    expect(() => decodeMapDat(bad)).toThrow(/hoix marker/);
  });

  it('throws on a payload length that overruns the buffer', () => {
    // Claim a 100-byte payload but provide none.
    const bad = Uint8Array.from([
      ...le32(HOIX_MARKER),
      ...le32(tagToId('lmhe')),
      ...le32(1),
      ...le32(100), // length
      ...le32(0),
      ...le32(0),
      ...le32(0),
      ...le32(0),
    ]);
    expect(() => decodeMapDat(bad)).toThrow(/overruns buffer/);
  });
});

describe('decodeMapSize', () => {
  it.each([
    { width: 0, height: 0xffffffff },
    { width: 0xffffffff, height: 0 },
    { width: 0, height: 0 },
  ])('rejects empty dimensions before a zero cell count can bypass the limit: %j', (size) => {
    const map = decodeMapDat(encodeMapDat([{ tag: 'lsiz', payload: encodeMapSize(size) }]));
    expect(() => decodeMapSize(map, 1)).toThrow(/dimensions must be positive/);
  });

  it('reads lsiz [u32 width][u32 height]', () => {
    const map = decodeMapDat(
      encodeMapDat([{ tag: 'lsiz', version: 1, payload: encodeMapSize({ width: 142, height: 146 }) }]),
    );
    expect(decodeMapSize(map)).toEqual({ width: 142, height: 146 });
  });

  it('throws a DecodeLimitError when the grid holds more than maxCells cells', () => {
    const map = decodeMapDat(
      encodeMapDat([{ tag: 'lsiz', version: 1, payload: encodeMapSize({ width: 0xffff, height: 0xffff }) }]),
    );
    expect(() => decodeMapSize(map, 1024 * 1024)).toThrow(DecodeLimitError);
    expect(decodeMapSize(map, 0xffff * 0xffff)).toEqual({ width: 0xffff, height: 0xffff });
  });

  it('throws when lsiz payload is not 8 bytes', () => {
    const map = decodeMapDat(encodeMapDat([{ tag: 'lsiz', version: 1, payload: Uint8Array.of(1, 2, 3) }]));
    expect(() => decodeMapSize(map)).toThrow(/expected 8/);
  });
});
