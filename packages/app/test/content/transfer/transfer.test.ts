import { gzipSync } from 'node:zlib';
import { bytesToBase64 } from '@open-northland/data';
import { encodeTerrain, MAX_MAP_DOCUMENT_BYTES } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { MapRefusedError } from '../../../src/content/map/refusal-text.js';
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
import {
  documents,
  expected,
  FILES,
  file,
  filesMeta,
  islandHandle as handle,
  MAP,
  ORIGIN as origin,
  PICTURE,
  payload,
  pictureAsset,
  pictureOf,
  RECORDING,
  recordingAsset,
  SCRIPT,
  storedMap,
  wire,
} from '../../support/map-envelope.js';
import { silentOggOpus } from '../../support/ogg-opus.js';
import { decodedTerrain, tinyTerrainDocument } from '../../support/world-maps.js';

const WORDS = {
  strings: stringsDocument('island', { t7: { pol: 'Wyspa' } }),
  briefing: briefingDocument('island', [
    { id: 'pg0', label: 'Strona 0', converted: { pol: [{ kind: 'blank', lines: 1 }] } },
  ]),
  meta: metaDocument('island', { title: { pol: 'Wyspa' } }),
};

describe('verified map documents and bounded transfer', () => {
  it('preserves the exact map/script identity and parsed boot inputs', async () => {
    const source = handle();
    const received = await decodeMapTransfer(await encodeMapTransfer(source, origin), expected());
    expect(received.fingerprint).toBe(source.fingerprint);
    expect(readVerifiedMapDocuments(received)).toEqual(readVerifiedMapDocuments(source));
    expect(() => readVerifiedMapDocuments(received, 'different')).toThrow();
  });
  it("carries the map's strings, briefing and meta outside its fingerprint", async () => {
    await expect(decodeMapTransfer(wire(documents()), expected())).resolves.toMatchObject({
      mapId: 'island',
    });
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
      documents({ subMaps: {} }),
      documents({ map: { width: 1, height: 1, typeIds: [0] } }),
      documents({ script: { players: 'bad' } }),
      documents({ extra: true }),
      documents({ strings: { pol: 'not a table' } }),
      { mapId: 'island', map: MAP, script: SCRIPT },
    ]) {
      await expect(decodeMapTransfer(wire(value), expected())).rejects.toThrow();
    }
    for (const header of [{ version: 6 }, { version: 8 }, { magic: [0x7b, 0x22, 0x76, 0x65] }, { length: 1 }])
      await expect(decodeMapTransfer(wire(documents(), [], header), expected())).rejects.toThrow();
    const plain = bytesToBase64(payload(documents()));
    await expect(decodeMapTransfer(plain, expected())).rejects.toThrow(/not gzip/);
    await expect(decodeMapTransfer('not base64', expected())).rejects.toThrow();
    await expect(decodeMapTransfer(bytesToBase64(new Uint8Array([255])), expected())).rejects.toThrow();
  });
  it("refuses a peer's map that holds a siege, which only this build's own converted maps hold", async () => {
    const siege = {
      stronghold: { seat: 0, houseType: 'keep', at: { hx: 2, hy: 2 }, range: 3 },
      tribe: 'viking',
      jobMix: [{ job: 'soldier', weight: 1 }],
      attacks: {
        launches: [{ landPeople: 4, ships: 0, atSeconds: 600 }],
        repeat: { everySeconds: 900, waves: [{ landPeople: 5, ships: 0 }] },
        endDeadPct: 60,
        endAfterSeconds: 600,
        targets: [{ seat: 1, raider: 2, at: { hx: 4, hy: 4 } }],
      },
      guard: {
        base: 10,
        perSeatStep: 2,
        stepSeconds: 300,
        perSeatMax: 20,
        refill: { everySeconds: 60, basePeople: 2, stepPeople: 1, stepSeconds: 300, maxPeople: 6 },
      },
    };
    const besieged = { ...SCRIPT, modules: { siege } };
    const fingerprint = verifyMapDocuments('island', MAP, besieged).fingerprint;
    await expect(
      decodeMapTransfer(wire(documents({ script: besieged })), { ...expected(), fingerprint }),
    ).rejects.toThrow(MapRefusedError);
  });

  it('bounds bytes before decoding, inflating or reading a large HTTP body', async () => {
    await expect(
      decodeMapTransfer('A'.repeat(Math.ceil(MAX_MAP_TRANSFER_BYTES / 3) * 4 + 4), expected()),
    ).rejects.toThrow(/oversized/);
    const bomb = bytesToBase64(gzipSync(Buffer.alloc(MAX_MAP_DOCUMENT_BYTES * 2)));
    await expect(decodeMapTransfer(bomb, expected())).rejects.toThrow(/inflates past/);
    const longDocuments = wire(documents(), [], { length: 0xffff_ffff });
    await expect(decodeMapTransfer(longDocuments, expected())).rejects.toThrow(/exceed their bound/);
    const fetchImpl: typeof fetch = async () =>
      new Response('{}', { headers: { 'content-length': String(MAX_MAP_DOCUMENT_BYTES + 1) } });
    await expect(loadVerifiedMapDocuments('island', fetchImpl)).rejects.toThrow(/limit/);
  });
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

/** An envelope whose meta document lists `listed` and which carries `files`. */
const withFiles = (listed: Parameters<typeof filesMeta>[0], files: Parameters<typeof payload>[1]) =>
  wire(documents({ meta: filesMeta(listed) }), files);
async function bytesAt(files: ReturnType<typeof deliveredMapFiles>, path: string) {
  const response = await files?.fetch(path);
  return response?.ok === true ? new Uint8Array(await response.arrayBuffer()) : null;
}

describe("a room envelope's asset files", () => {
  const listing = FILES.map((each) => each.asset);
  const entries = FILES.map((each) => file(each.bytes));

  it("carries a stored map's files after its documents and hands the joiner exactly them", async () => {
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

  it('sends the documents alone, and says why, when its store lacks a listed file or holds a damaged one', async () => {
    const [picture, recording] = FILES;
    if (picture === undefined || recording === undefined) throw new Error('fixture');
    const damaged = {
      ...recording,
      bytes: recording.bytes.map((byte, at) => (at === 100 ? byte ^ 1 : byte)),
    };
    for (const stored of [[picture], [picture, damaged]]) {
      const local = await loadVerifiedMapDocuments('island', storedMap(filesMeta(listing), stored));
      if (local === null) throw new Error('no local map');
      const heard: unknown[] = [];
      const blob = await encodeMapTransfer(local, origin, { filesLeftOut: (reason) => heard.push(reason) });
      expect(heard).toEqual([{ kind: 'damaged', problem: 'assets do not match their listing' }]);
      const received = await decodeMapTransfer(blob, expected());
      expect(readVerifiedMapDocuments(received).meta?.assets).toEqual(listing);
      expect(deliveredMapFiles(received)).toBeNull();
    }
    await expect(decodeMapTransfer(withFiles(listing, []), expected())).resolves.toBeTruthy();
  });

  it('refuses a file the meta does not list, a listed one missing, one out of order and one id twice', async () => {
    await expect(decodeMapTransfer(withFiles(listing, entries), expected())).resolves.toBeTruthy();
    const unlisted = file(pictureOf(PICTURE.length, 1));
    await expect(decodeMapTransfer(withFiles(listing, [...entries, unlisted]), expected())).rejects.toThrow(
      /does not list/,
    );
    await expect(decodeMapTransfer(wire(documents(), entries), expected())).rejects.toThrow(/does not list/);
    await expect(decodeMapTransfer(withFiles(listing, entries.slice(0, 1)), expected())).rejects.toThrow(
      /match their listing/,
    );
    await expect(decodeMapTransfer(withFiles(listing, [...entries].reverse()), expected())).rejects.toThrow(
      /order/,
    );
    await expect(
      decodeMapTransfer(withFiles(listing, [...entries, ...entries.slice(0, 1)]), expected()),
    ).rejects.toThrow(/twice/);
  });

  it('refuses a file whose length, hash or type lies, and a picture or recording past its bounds', async () => {
    const [picture, recording] = listing;
    const [pictureEntry, recordingEntry] = entries;
    if (picture === undefined || recording === undefined || pictureEntry === undefined)
      throw new Error('fixture');
    // A header length other than the listed one is refused before its bytes are read, a huge one too.
    for (const length of [PICTURE.length + 1, 0xffff_ffff])
      await expect(
        decodeMapTransfer(withFiles(listing, [{ ...pictureEntry, length }]), expected()),
      ).rejects.toThrow(/listed length/);
    const cut = { ...pictureEntry, bytes: PICTURE.subarray(0, -1), length: PICTURE.length };
    await expect(decodeMapTransfer(withFiles([picture], [cut]), expected())).rejects.toThrow(/runs past/);
    const other = pictureOf(PICTURE.length, 2);
    await expect(
      decodeMapTransfer(withFiles(listing, [file(other, picture.id), ...entries.slice(1)]), expected()),
    ).rejects.toThrow(/match their listing/);
    // An Ogg stream listed as a picture, and a PNG listed as a recording, under the ids their bytes give.
    await expect(
      decodeMapTransfer(withFiles([pictureAsset(RECORDING)], [recordingEntry ?? pictureEntry]), expected()),
    ).rejects.toThrow(/match their listing/);
    await expect(
      decodeMapTransfer(withFiles([recordingAsset(PICTURE)], [pictureEntry]), expected()),
    ).rejects.toThrow(/match their listing/);
    // A header wider than its listing, and a picture cut before its end chunk under its own id.
    const huge = PICTURE.slice();
    new DataView(huge.buffer).setUint32(16, 0x7fffffff);
    await expect(
      decodeMapTransfer(withFiles([pictureAsset(huge)], [file(huge)]), expected()),
    ).rejects.toThrow(/match their listing/);
    const unended = PICTURE.slice(0, -1);
    await expect(
      decodeMapTransfer(withFiles([pictureAsset(unended)], [file(unended)]), expected()),
    ).rejects.toThrow(/whole PNG/);
    for (const lying of [silentOggOpus(2 * 3600, 2), silentOggOpus(2, 2, 2)])
      await expect(
        decodeMapTransfer(withFiles([recordingAsset(lying)], [file(lying)]), expected()),
      ).rejects.toThrow(/bounded Ogg Opus/);
  });

  it('refuses an id outside the format, a file header cut short and bytes after the last file', async () => {
    const [first] = entries;
    if (first === undefined) throw new Error('fixture');
    const ids = [
      first.id.toUpperCase(),
      '../../etc/passwd',
      'g'.repeat(16),
      '\u0000'.repeat(16),
      'é'.repeat(8),
    ];
    for (const id of ids)
      await expect(decodeMapTransfer(withFiles(listing, [{ ...first, id }]), expected())).rejects.toThrow(
        /Invalid map file/,
      );
    const cutHeader = gzipSync(
      payload(documents({ meta: filesMeta(listing) }), [first]).subarray(0, -PICTURE.length - 4),
    );
    await expect(decodeMapTransfer(bytesToBase64(cutHeader), expected())).rejects.toThrow(/Invalid map file/);
    const whole = payload(documents({ meta: filesMeta(listing) }), entries);
    for (const trailing of [3, 25]) {
      const longer = new Uint8Array(whole.length + trailing);
      longer.set(whole);
      await expect(decodeMapTransfer(bytesToBase64(gzipSync(longer)), expected())).rejects.toThrow(
        /Invalid map file/,
      );
    }
  });

  it('refuses documents of no length and a length that splits a character', async () => {
    await expect(decodeMapTransfer(wire(documents(), [], { length: 0 }), expected())).rejects.toThrow(
      SyntaxError,
    );
    const titled = documents({ meta: metaDocument('island', { title: { pol: 'Wyspa ż' } }) });
    const text = new TextEncoder().encode(JSON.stringify(titled));
    const splitAt = text.indexOf(0xc5) + 1;
    // The UTF-8 decoder refuses the cut character before the JSON parser sees the text.
    await expect(decodeMapTransfer(wire(titled, [], { length: splitAt }), expected())).rejects.toThrow(
      TypeError,
    );
  });

  it('compares the room fingerprint before it reads a file', async () => {
    const [first] = entries;
    if (first === undefined) throw new Error('fixture');
    const forged = withFiles(listing, [{ ...first, id: first.id.toUpperCase() }]);
    await expect(decodeMapTransfer(forged, { ...expected(), fingerprint: 'e'.repeat(64) })).rejects.toThrow(
      /fingerprint/,
    );
  });
});
