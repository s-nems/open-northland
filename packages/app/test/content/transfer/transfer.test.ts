import { gzipSync } from 'node:zlib';
import { bytesToBase64 } from '@open-northland/data';
import {
  ASSET_MAX_BYTES,
  type Asset,
  assetIdOf,
  encodeTerrain,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  MAX_MAP_DOCUMENT_BYTES,
} from '@open-northland/data/map-format';
import { encodePng } from '@open-northland/formats/png';
import { describe, expect, it } from 'vitest';
import { heldMapAssets } from '../../../src/content/transfer/documents.js';
import {
  decodeMapTransfer,
  deliveredMapFiles,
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
import { silentOggOpus } from '../../support/ogg-opus.js';
import { decodedTerrain, tinyTerrainDocument } from '../../support/world-maps.js';

const MAP = tinyTerrainDocument();
const SCRIPT = scriptDocument('island');
const origin = { kind: 'user' } as const;
const handle = () => verifyMapDocuments('island', MAP, SCRIPT);
const expected = () => ({ mapId: 'island', fingerprint: handle().fingerprint, provenance: origin });
const wire = (value: unknown) => bytesToBase64(gzipSync(JSON.stringify(value)));
/** The envelope a room sends for the island map, with `change` applied. */
const envelope = (change: Record<string, unknown> = {}) => ({
  version: 7,
  mapId: 'island',
  map: MAP,
  script: SCRIPT,
  strings: null,
  briefing: null,
  meta: null,
  assets: null,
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
/** The most text a received envelope inflates to, computed by hand: the 64 MiB document cap, 1 KiB of
 *  the envelope's own keys, the 32 MiB base64 of the 24 MiB asset cap, and for each of 512 assets the
 *  40 bytes of `{"id":"<16 hex digits>","data":""},` and one more base64 group. */
const ENVELOPE_INFLATE_BOUND = 100_684_800;
/** Where a gzip member's trailer declares its inflated size (RFC 1952 ISIZE), from its end. */
const GZIP_ISIZE_FROM_END = 4;
/** How far past the bound a lying member inflates, more than the last chunks the trailer check sees. */
const LIE_PAST_BOUND_BYTES = 1024 * 1024;
const LCG_MULTIPLIER = 1_664_525;
const LCG_INCREMENT = 1_013_904_223;
const LCG_HIGH_BITS = 24;
/** `length` bytes of a linear congruential generator from `seed`, which gzip cannot shrink. */
function noise(length: number, seed = 1): Uint8Array {
  const bytes = new Uint8Array(length);
  let state = seed;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, LCG_MULTIPLIER) + LCG_INCREMENT) >>> 0;
    bytes[i] = state >>> LCG_HIGH_BITS;
  }
  return bytes;
}
/** A run of text gzip cannot shrink, so its envelope stays as large as the text. */
function incompressibleText(length: number): string {
  const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  return new TextDecoder().decode(noise(length).map((byte) => LETTERS.charCodeAt(byte % LETTERS.length)));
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
      envelope({ version: 6 }),
      envelope({ version: 8 }),
      envelope({ version: '7' }),
      envelope({ subMaps: {} }),
      envelope({ map: { width: 1, height: 1, typeIds: [0] } }),
      envelope({ script: { players: 'bad' } }),
      envelope({ extra: true }),
      envelope({ strings: { pol: 'not a table' } }),
      { version: 7, mapId: 'island', map: MAP, script: SCRIPT },
      envelope({ assets: undefined }),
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

const PNG = await encodePng({ width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) });
/** The end chunk every PNG closes with, its length, type and checksum. */
const PNG_END_BYTES = 12;
const CHUNK_OVERHEAD = 12;
/** An ancillary, private chunk type, which a decoder skips. */
const PADDING_CHUNK = [0x72, 0x75, 0x4e, 0x64];
/** A 1 x 1 PNG of exactly `length` bytes, distinct for each `seed`: a chunk the picture check walks
 *  past and never decodes pads it before the end chunk, with zeros or, `noisy`, bytes gzip cannot
 *  shrink. */
function pictureOf(length: number, seed = 0, noisy = false): Uint8Array {
  const padding = length - PNG.length - CHUNK_OVERHEAD;
  const bytes = new Uint8Array(length);
  const view = new DataView(bytes.buffer);
  const at = PNG.length - PNG_END_BYTES;
  bytes.set(PNG.subarray(0, at));
  view.setUint32(at, padding);
  bytes.set(PADDING_CHUNK, at + 4);
  if (noisy) bytes.set(noise(padding, seed + 1), at + 8);
  else view.setUint32(at + 8, seed);
  bytes.set(PNG.subarray(at), at + CHUNK_OVERHEAD + padding);
  return bytes;
}
const pictureAsset = (bytes: Uint8Array): Asset => ({
  id: assetIdOf(bytes),
  type: 'image/png',
  bytes: bytes.length,
  width: 1,
  height: 1,
});
const recordingAsset = (bytes: Uint8Array): Asset => ({
  id: assetIdOf(bytes),
  type: 'audio/ogg',
  bytes: bytes.length,
});
const PICTURE = pictureOf(PNG.length + CHUNK_OVERHEAD + 16);
const RECORDING = silentOggOpus(2);
const FILES = [
  { asset: pictureAsset(PICTURE), bytes: PICTURE },
  { asset: recordingAsset(RECORDING), bytes: RECORDING },
];
const filesMeta = (assets: readonly Asset[]) => metaDocument('island', { assets: [...assets] });
/** The envelope entry of `bytes` under `id`, the id their hash gives by default. */
const entry = (bytes: Uint8Array, id = assetIdOf(bytes)) => ({ id, data: bytesToBase64(bytes) });
/** An envelope whose meta document lists `listed` and which carries `entries`. */
const withFiles = (listed: readonly Asset[], entries: unknown) =>
  wire(envelope({ meta: filesMeta(listed), assets: entries }));
/** A map store serving the island's documents with `meta` and the `files` its meta lists. */
function storedMap(
  meta: unknown,
  files: readonly { asset: Asset; bytes: Uint8Array }[],
  script: unknown = SCRIPT,
): typeof fetch {
  const served = new Map<string, Uint8Array>([
    ['/maps/island.json', new TextEncoder().encode(JSON.stringify(MAP))],
    ['/maps/island.script.json', new TextEncoder().encode(JSON.stringify(script))],
    ['/maps/island.meta.json', new TextEncoder().encode(JSON.stringify(meta))],
  ]);
  for (const { asset, bytes } of files)
    served.set(`/maps/island.asset-${asset.id}.${asset.type === 'image/png' ? 'png' : 'ogg'}`, bytes);
  return async (path) => {
    const bytes = served.get(String(path));
    return bytes === undefined ? new Response(null, { status: 404 }) : new Response(new Uint8Array(bytes));
  };
}
async function bytesAt(files: ReturnType<typeof deliveredMapFiles>, path: string) {
  const response = await files?.fetch(path);
  return response?.ok === true ? new Uint8Array(await response.arrayBuffer()) : null;
}

describe("a room envelope's asset files", () => {
  const listing = FILES.map((file) => file.asset);
  const entries = FILES.map((file) => entry(file.bytes));

  it("carries a stored map's files and hands the joiner exactly them", async () => {
    const local = await loadVerifiedMapDocuments('island', storedMap(filesMeta(listing), FILES));
    if (local === null) throw new Error('no local map');
    expect(deliveredMapFiles(local)).toBeNull();
    const received = await decodeMapTransfer(await encodeMapTransfer(local, origin), expected());
    const files = deliveredMapFiles(received);
    const [picture, recording] = listing;
    expect(await bytesAt(files, `/maps/island.asset-${picture?.id}.png`)).toEqual(PICTURE);
    expect(await bytesAt(files, `/maps/island.asset-${recording?.id}.ogg`)).toEqual(RECORDING);
    expect(await bytesAt(files, `/maps/island.asset-${recording?.id}.png`)).toBeNull();
    expect([...((await heldMapAssets(received))?.keys() ?? [])]).toEqual(listing.map((asset) => asset.id));
  });

  it('sends the documents alone when the store lacks a listed file, and the joiner holds none', async () => {
    const [picture] = FILES;
    if (picture === undefined) throw new Error('fixture');
    const local = await loadVerifiedMapDocuments('island', storedMap(filesMeta(listing), [picture]));
    if (local === null) throw new Error('no local map');
    const received = await decodeMapTransfer(await encodeMapTransfer(local, origin), expected());
    expect(readVerifiedMapDocuments(received).meta?.assets).toEqual(listing);
    expect(deliveredMapFiles(received)).toBeNull();
    await expect(decodeMapTransfer(withFiles(listing, null), expected())).resolves.toBeTruthy();
  });

  it('sends the documents alone when they and the files pass the relay limit together', async () => {
    const MIB = 1024 * 1024;
    const pictureBytes = ASSET_MAX_BYTES['image/png'];
    const pictures = Array.from({ length: MAX_MAP_ASSET_BYTES / pictureBytes }, (_, at) =>
      pictureOf(pictureBytes, at, true),
    );
    const files = pictures.map((bytes) => ({ asset: pictureAsset(bytes), bytes }));
    // Words gzip keeps at about three quarters of their length: the documents fit alone, not with the files.
    const words = { section: 'playermisc', key: 'text', values: [incompressibleText(12 * MIB)] };
    const script = scriptDocument('island', { unparsed: [words] });
    const meta = filesMeta(files.map((file) => file.asset));
    const local = await loadVerifiedMapDocuments('island', storedMap(meta, files, script));
    if (local === null) throw new Error('no local map');
    const blob = await encodeMapTransfer(local, origin);
    const received = await decodeMapTransfer(blob, { ...expected(), fingerprint: local.fingerprint });
    expect(readVerifiedMapDocuments(received).meta?.assets).toHaveLength(pictures.length);
    expect(deliveredMapFiles(received)).toBeNull();
  }, 30_000);

  it('refuses a file the meta does not list, a listed one missing, and one id twice', async () => {
    await expect(decodeMapTransfer(withFiles(listing, entries), expected())).resolves.toBeTruthy();
    const unlisted = entry(pictureOf(PICTURE.length, 1));
    await expect(decodeMapTransfer(withFiles(listing, [...entries, unlisted]), expected())).rejects.toThrow(
      /does not list/,
    );
    await expect(decodeMapTransfer(wire(envelope({ assets: entries })), expected())).rejects.toThrow(
      /does not list/,
    );
    await expect(decodeMapTransfer(withFiles(listing, entries.slice(1)), expected())).rejects.toThrow(
      /match their listing/,
    );
    await expect(
      decodeMapTransfer(withFiles(listing, [...entries, ...entries.slice(0, 1)]), expected()),
    ).rejects.toThrow(/twice/);
  });

  it('refuses a file whose length, hash or type lies, and a picture or recording past its bounds', async () => {
    const [picture, recording] = listing;
    if (picture === undefined || recording === undefined) throw new Error('fixture');
    const longer = { ...picture, bytes: picture.bytes + 1 };
    await expect(decodeMapTransfer(withFiles([longer, recording], entries), expected())).rejects.toThrow(
      /match their listing/,
    );
    const other = pictureOf(PICTURE.length, 2);
    await expect(
      decodeMapTransfer(withFiles(listing, [entry(other, picture.id), ...entries.slice(1)]), expected()),
    ).rejects.toThrow(/match their listing/);
    // An Ogg stream listed as a picture, and a PNG listed as a recording, under the ids their bytes give.
    const [pictureEntry, recordingEntry] = entries;
    await expect(
      decodeMapTransfer(withFiles([pictureAsset(RECORDING)], [recordingEntry]), expected()),
    ).rejects.toThrow(/match their listing/);
    await expect(
      decodeMapTransfer(withFiles([recordingAsset(PICTURE)], [pictureEntry]), expected()),
    ).rejects.toThrow(/match their listing/);
    const huge = PICTURE.slice();
    new DataView(huge.buffer).setUint32(16, 0x7fffffff);
    await expect(
      decodeMapTransfer(withFiles([pictureAsset(huge)], [entry(huge)]), expected()),
    ).rejects.toThrow(/bounded PNG/);
    for (const lying of [silentOggOpus(2 * 3600, 2), silentOggOpus(2, 2, 2)])
      await expect(
        decodeMapTransfer(withFiles([recordingAsset(lying)], [entry(lying)]), expected()),
      ).rejects.toThrow(/bounded Ogg Opus/);
  });

  it('refuses an id outside the format, a key it does not know and a text that is no base64', async () => {
    const [first] = entries;
    if (first === undefined) throw new Error('fixture');
    for (const bad of [
      { ...first, id: first.id.toUpperCase() },
      { ...first, id: '../../etc' },
      { ...first, type: 'image/png' },
      { id: first.id },
      { ...first, data: `${first.data.slice(0, -4)}!!!!` },
      [first.id, first.data],
    ])
      await expect(decodeMapTransfer(withFiles(listing, [bad]), expected())).rejects.toThrow(
        /Invalid map file/,
      );
    await expect(decodeMapTransfer(withFiles(listing, {}), expected())).rejects.toThrow(
      /Invalid map envelope files/,
    );
  });

  it("holds the files to the format's caps before decoding any of them", async () => {
    // As many files as a map may list, holding together exactly the bytes a map's files may hold.
    const count = MAX_MAP_ASSETS;
    const share = Math.floor(MAX_MAP_ASSET_BYTES / count);
    const sizes = Array.from({ length: count }, (_, at) =>
      at === 0 ? MAX_MAP_ASSET_BYTES - share * (count - 1) : share,
    );
    const pictures = sizes.map((size, at) => pictureOf(size, at));
    const atCaps = pictures.map(pictureAsset);
    const atCapEntries = pictures.map((bytes) => entry(bytes));
    const received = await decodeMapTransfer(withFiles(atCaps, atCapEntries), expected());
    expect((await heldMapAssets(received))?.size).toBe(count);

    const extra = entry(pictureOf(PICTURE.length, count));
    await expect(decodeMapTransfer(withFiles(atCaps, [...atCapEntries, extra]), expected())).rejects.toThrow(
      /Invalid map envelope files/,
    );
    const oneByteMore = entry(pictureOf((sizes[0] ?? 0) + 1, count));
    await expect(
      decodeMapTransfer(withFiles(atCaps, [oneByteMore, ...atCapEntries.slice(1)]), expected()),
    ).rejects.toThrow(/exceed their size limit/);
    const largest = pictureOf(ASSET_MAX_BYTES['image/png']);
    await expect(
      decodeMapTransfer(withFiles([pictureAsset(largest)], [entry(largest)]), expected()),
    ).resolves.toBeTruthy();
    const past = pictureOf(ASSET_MAX_BYTES['image/png'] + 1);
    await expect(decodeMapTransfer(withFiles([], [entry(past)]), expected())).rejects.toThrow(
      /Invalid map file/,
    );
  }, 30_000);
});
