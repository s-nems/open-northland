import { StorableId } from '../../src/storable.js';

/** Inverse of `decryptMode1`: `out = (in ^ key) + 1`, in place. */
export function encryptMode1(buf: Uint8Array): void {
  let even = 0x47;
  let step = 0x7e;
  buf.forEach((byte, i) => {
    const key = i % 2 === 0 ? even : (step + even) & 0xff;
    buf[i] = ((byte ^ key) + 1) & 0xff;
    if (i % 2 === 0) return;
    even = (2 * step + even + 0x21) & 0xff;
    step = (step + 0x42) & 0xff;
  });
}

/**
 * Serializes level-tagged lines into a `CStringArray` byte stream using the decoder's inverse cipher,
 * so the map/gui stages can be exercised end-to-end without committing a copyrighted fixture.
 */
export const buildStringCif = (lines: readonly { level: number; text: string }[]): Uint8Array => {
  const chunks: number[] = [];
  const offsetValues: number[] = [];
  for (const { level, text } of lines) {
    offsetValues.push(chunks.length);
    if (level > 0) chunks.push(level);
    for (const ch of text) chunks.push(ch.charCodeAt(0) & 0xff);
    chunks.push(0);
  }
  const pool = Uint8Array.from(chunks);
  const offsets = new Uint8Array(offsetValues.length * 4);
  const ov = new DataView(offsets.buffer);
  offsetValues.forEach((v, i) => {
    ov.setUint32(i * 4, v, true);
  });
  return buildCifPool(pool, offsets);
};

/** Raw slots allow synthetic aliases, overlaps and holes independently of string storage. */
export function buildCifPool(rawPool: Uint8Array, rawOffsets: Uint8Array): Uint8Array {
  const pool = rawPool.slice();
  const offsets = rawOffsets.slice();
  encryptMode1(offsets);
  encryptMode1(pool);

  const out: number[] = [];
  const pushU32 = (v: number): void =>
    void out.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  const pushCMemory = (data: Uint8Array): void => {
    pushU32(StorableId.CMemory);
    pushU32(0);
    pushU32(data.length);
    for (const b of data) out.push(b);
  };
  pushU32(StorableId.CStringArray);
  pushU32(0);
  pushU32(1); // forceSequentialIds
  pushU32(offsets.length / 4); // stringCount
  pushU32(offsets.length / 4); // usedIdCount
  pushU32(offsets.length / 4); // slotCount
  pushU32(pool.length); // stringPoolUsedBytes
  pushCMemory(offsets);
  out.push(1); // hasStringPool
  pushCMemory(pool);
  return Uint8Array.from(out);
}

/** A minimal campaign-map logic header: mapsize/mapguid + maptype/mapname metadata. */
export const sampleMapLines = (): { level: number; text: string }[] => [
  { level: 1, text: 'logiccontrol' },
  { level: 2, text: 'mapsize 142 146' },
  { level: 2, text: 'mapguid 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16' },
  { level: 1, text: 'logiccontrolend' },
  { level: 1, text: 'misc_maptype' },
  { level: 2, text: 'maptype 1' },
  { level: 2, text: 'mapcampaignid 100 2' },
];
