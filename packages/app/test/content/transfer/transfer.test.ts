import { gzipSync } from 'node:zlib';
import { bytesToBase64 } from '@open-northland/data';
import { encodeTerrain, MAX_MAP_DOCUMENT_BYTES } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  decodeMapTransfer,
  encodeMapTransfer,
  loadVerifiedMapDocuments,
  MAX_MAP_TRANSFER_BYTES,
  readVerifiedMapDocuments,
  verifyMapDocuments,
} from '../../../src/content/transfer/index.js';
import {
  briefingDocument,
  metaDocument,
  scriptDocument,
  stringsDocument,
} from '../../support/catalog-maps.js';
import { decodedTerrain, tinyTerrainDocument } from '../../support/world-maps.js';

const MAP = tinyTerrainDocument();
const SCRIPT = scriptDocument('island');
const origin = { kind: 'user' } as const;
const handle = () => verifyMapDocuments('island', MAP, SCRIPT);
const expected = () => ({ mapId: 'island', fingerprint: handle().fingerprint, provenance: origin });
const wire = (value: unknown) => bytesToBase64(gzipSync(JSON.stringify(value)));
/** The envelope a room sends for the island map, with `change` applied. */
const envelope = (change: Record<string, unknown> = {}) => ({
  version: 6,
  mapId: 'island',
  map: MAP,
  script: SCRIPT,
  strings: null,
  briefing: null,
  meta: null,
  ...change,
});
const WORDS = {
  strings: stringsDocument('island', { t7: { pol: 'Wyspa' } }),
  briefing: briefingDocument('island', [
    { id: 'pg0', label: 'Strona 0', converted: { pol: [{ kind: 'blank', lines: 1 }] } },
  ]),
  meta: metaDocument('island', { title: { pol: 'Wyspa' } }),
};
/** The envelope's JSON padded with whitespace between its tokens to `length` bytes. */
function paddedEnvelope(length: number): string {
  const text = JSON.stringify(envelope());
  return `{${' '.repeat(length - text.length)}${text.slice(1)}`;
}
/** The most text a received envelope inflates to, computed by hand: the 64 MiB document cap and 1 KiB
 *  of the envelope's own keys. */
const ENVELOPE_INFLATE_BOUND = 67_109_888;
/** Where a gzip member's trailer declares its inflated size (RFC 1952 ISIZE), from its end. */
const GZIP_ISIZE_FROM_END = 4;
/** How far past the bound a lying member inflates, more than the last chunks the trailer check sees. */
const LIE_PAST_BOUND_BYTES = 1024 * 1024;
/** A run of text gzip cannot shrink, so its envelope stays as large as the text. */
function incompressibleText(length: number): string {
  const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const LCG_MULTIPLIER = 1_664_525;
  const LCG_INCREMENT = 1_013_904_223;
  const LCG_HIGH_BITS = 24;
  const codes = new Uint8Array(length);
  let state = 1;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
    codes[i] = LETTERS.charCodeAt((state >>> LCG_HIGH_BITS) % LETTERS.length);
  }
  return new TextDecoder().decode(codes);
}

describe('verified map documents and bounded transfer', () => {
  it('preserves the exact map/script identity and parsed boot inputs', async () => {
    const source = handle();
    const received = await decodeMapTransfer(await encodeMapTransfer(source, origin), expected());
    expect(received.fingerprint).toBe(source.fingerprint);
    expect(readVerifiedMapDocuments(received)).toEqual(readVerifiedMapDocuments(source));
    expect(() => readVerifiedMapDocuments(received, 'different')).toThrow();
  });
  it("carries the map's strings, briefing and meta outside its fingerprint", async () => {
    await expect(decodeMapTransfer(wire(envelope()), expected())).resolves.toMatchObject({ mapId: 'island' });
    const source = verifyMapDocuments('island', MAP, SCRIPT, WORDS);
    expect(source.fingerprint).toBe(handle().fingerprint);
    const received = await decodeMapTransfer(await encodeMapTransfer(source, origin), expected());
    expect(readVerifiedMapDocuments(received)).toMatchObject(WORDS);
    expect(readVerifiedMapDocuments(handle())).toMatchObject({ strings: null, briefing: null, meta: null });
  });
  it('joins a room on a map with a sub-map by the copies the room holds, whatever their sub-maps hold', async () => {
    const listed = metaDocument('island', { subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] });
    /** A whole stored copy of the island: its documents and those of its one sub-map. */
    const copy = (cave: unknown) => {
      const files: Record<string, unknown> = {
        '/maps/island.json': MAP,
        '/maps/island.script.json': SCRIPT,
        '/maps/island.meta.json': listed,
        '/maps/island.sub-s1.json': cave,
        '/maps/island.sub-s1.script.json': scriptDocument('island'),
      };
      return async (path: string) =>
        Object.hasOwn(files, path)
          ? new Response(JSON.stringify(files[path]))
          : new Response('', { status: 404 });
    };
    const host = await loadVerifiedMapDocuments('island', copy(tinyTerrainDocument()));
    const member = await loadVerifiedMapDocuments('island', copy(tinyTerrainDocument(1)));
    if (host === null || member === null) throw new Error('no local map');
    expect(member.fingerprint).toBe(host.fingerprint);
    const expectedRoom = { mapId: 'island', fingerprint: host.fingerprint, provenance: origin };
    const sent = await decodeMapTransfer(await encodeMapTransfer(host, origin), expectedRoom);
    expect(sent.fingerprint).toBe(host.fingerprint);
    expect(readVerifiedMapDocuments(sent).meta?.subMaps).toEqual(listed.subMaps);
  });
  it('names a map with sub-maps by their order, which numbers its sub-map starts', () => {
    const listing = (ids: readonly ('s1' | 's2')[]) =>
      verifyMapDocuments('island', MAP, SCRIPT, {
        ...WORDS,
        meta: metaDocument('island', { subMaps: ids.map((id) => ({ id, title: { pol: id } })) }),
      }).fingerprint;
    expect(listing(['s1', 's2'])).not.toBe(handle().fingerprint);
    expect(listing(['s2', 's1'])).not.toBe(listing(['s1', 's2']));
  });
  it('owns both source and returned values; forged handles cannot reach boot', () => {
    const map = structuredClone(MAP);
    const source = verifyMapDocuments('island', map, null);
    map.elevation.data = 'AQ==';
    const first = readVerifiedMapDocuments(source);
    expect(() => {
      first.map.elevation.data = 'Ag==';
    }).toThrow(TypeError);
    expect(readVerifiedMapDocuments(source).map.elevation).toEqual(MAP.elevation);
    expect(readVerifiedMapDocuments(source).script).toBeNull();
    expect(() => readVerifiedMapDocuments({ ...source })).toThrow('Unverified');
  });
  it('travels as a gzip stream far smaller than the documents it carries', async () => {
    const map = JSON.parse(JSON.stringify(encodeTerrain(decodedTerrain(100, 100))));
    const source = verifyMapDocuments('island', map, null);
    const blob = await encodeMapTransfer(source, origin);
    const compressed = Uint8Array.from(atob(blob), (char) => char.charCodeAt(0));
    expect([compressed[0], compressed[1]]).toEqual([0x1f, 0x8b]);
    expect(blob.length * 10).toBeLessThan(JSON.stringify(map).length);
  });
  it('rejects an unknown origin, a wrong room, corruption, malformed scripts, and extra envelope keys', async () => {
    const blob = await encodeMapTransfer(handle(), origin);
    await expect(encodeMapTransfer(handle(), { kind: 'unknown' })).rejects.toThrow();
    await expect(
      decodeMapTransfer(blob, { ...expected(), provenance: { kind: 'unknown' } }),
    ).rejects.toThrow();
    await expect(decodeMapTransfer(blob, { ...expected(), mapId: 'other' })).rejects.toThrow();
    await expect(decodeMapTransfer(blob, { ...expected(), fingerprint: 'wrong' })).rejects.toThrow();
    await expect(decodeMapTransfer(blob, { ...expected(), fingerprint: 'e'.repeat(64) })).rejects.toThrow(
      /fingerprint/,
    );
    for (const value of [
      null,
      envelope({ version: 4 }),
      envelope({ version: 7 }),
      envelope({ version: '6' }),
      envelope({ subMaps: {} }),
      envelope({ map: { width: 1, height: 1, typeIds: [0] } }),
      envelope({ script: { players: 'bad' } }),
      envelope({ extra: true }),
      envelope({ strings: { pol: 'not a table' } }),
      { version: 6, mapId: 'island', map: MAP, script: SCRIPT },
    ]) {
      await expect(decodeMapTransfer(wire(value), expected())).rejects.toThrow();
    }
    const plain = bytesToBase64(new TextEncoder().encode(JSON.stringify(envelope())));
    await expect(decodeMapTransfer(plain, expected())).rejects.toThrow(/not gzip/);
    await expect(decodeMapTransfer('not base64', expected())).rejects.toThrow();
    await expect(decodeMapTransfer(bytesToBase64(new Uint8Array([255])), expected())).rejects.toThrow();
  });
  it('bounds bytes before decoding, inflating or reading a large HTTP body', async () => {
    await expect(
      decodeMapTransfer('A'.repeat(Math.ceil(MAX_MAP_TRANSFER_BYTES / 3) * 4 + 4), expected()),
    ).rejects.toThrow(/oversized/);
    const bomb = bytesToBase64(gzipSync(Buffer.alloc(MAX_MAP_DOCUMENT_BYTES * 2)));
    await expect(decodeMapTransfer(bomb, expected())).rejects.toThrow(/inflates past/);
    const fetchImpl: typeof fetch = async () =>
      new Response('{}', { headers: { 'content-length': String(MAX_MAP_DOCUMENT_BYTES + 1) } });
    await expect(loadVerifiedMapDocuments('island', fetchImpl)).rejects.toThrow(/limit/);
  });
  it('inflates an envelope up to its bound and never a byte past it, whatever its trailer declares', async () => {
    const atBound = bytesToBase64(gzipSync(paddedEnvelope(ENVELOPE_INFLATE_BOUND)));
    await expect(decodeMapTransfer(atBound, expected())).resolves.toMatchObject({ mapId: 'island' });
    const past = bytesToBase64(gzipSync(paddedEnvelope(ENVELOPE_INFLATE_BOUND + 1)));
    await expect(decodeMapTransfer(past, expected())).rejects.toThrow(/inflates past/);
    const lying = gzipSync(Buffer.alloc(ENVELOPE_INFLATE_BOUND + LIE_PAST_BOUND_BYTES));
    const trailer = new DataView(lying.buffer, lying.byteOffset, lying.byteLength);
    trailer.setUint32(lying.byteLength - GZIP_ISIZE_FROM_END, 1, true);
    await expect(decodeMapTransfer(bytesToBase64(lying), expected())).rejects.toThrow(/inflates past/);
  });
  it('can retain a large local document while refusing its relay envelope', async () => {
    const script = scriptDocument('island', {
      unparsed: [
        {
          section: 'playermisc',
          key: 'text',
          values: [incompressibleText(MAX_MAP_TRANSFER_BYTES + MAX_MAP_TRANSFER_BYTES / 2)],
        },
      ],
    });
    const source = verifyMapDocuments('island', MAP, script);
    expect(source.fingerprint).toMatch(/^[a-f0-9]{64}$/);
    await expect(encodeMapTransfer(source, origin)).rejects.toThrow(/envelope exceeds/);
  }, 30_000);
  it('only 404 means missing; HTTP failures and malformed present data fail closed', async () => {
    expect(
      await loadVerifiedMapDocuments('island', async () => new Response('', { status: 404 })),
    ).toBeNull();
    await expect(
      loadVerifiedMapDocuments('island', async () => new Response('', { status: 500 })),
    ).rejects.toThrow();
    await expect(loadVerifiedMapDocuments('island', async () => new Response('{broken'))).rejects.toThrow();
  });
  it('plays a local text document that is not this map`s as its schema reads it as absent', async () => {
    const files: Record<string, unknown> = {
      '/maps/island.json': MAP,
      '/maps/island.script.json': SCRIPT,
      '/maps/island.strings.json': { pol: 'not a table' },
      '/maps/island.briefing.json': briefingDocument('other_island'),
      '/maps/island.meta.json': WORDS.meta,
    };
    const local = await loadVerifiedMapDocuments('island', async (path) =>
      Object.hasOwn(files, String(path))
        ? new Response(JSON.stringify(files[String(path)]))
        : new Response('', { status: 404 }),
    );
    if (local === null) throw new Error('no local map');
    expect(readVerifiedMapDocuments(local)).toMatchObject({
      strings: null,
      briefing: null,
      meta: WORDS.meta,
    });
  });
});
