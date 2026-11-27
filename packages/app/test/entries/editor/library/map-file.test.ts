import {
  type AssetId,
  assetIdOf,
  MAP_DOCUMENT_SUFFIXES,
  type MapFileSuffix,
  MetaDocument,
} from '@open-northland/data/map-format';
import type { MapModel } from '@open-northland/editor/model';
import { encodePng } from '@open-northland/formats/png';
import { MAX_MAP_ZIP_BYTES, mapZip, readMapZip } from '@open-northland/map-import/map-zip';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { MapStorageFullError } from '../../../../src/content/map-source/installed.js';
import { createInstalledMapStore } from '../../../../src/content/map-source/store.js';
import type { LibraryClient } from '../../../../src/entries/editor/library/client.js';
import { silentOggOpus } from '../../../support/ogg-opus.js';
import {
  COPY_ID,
  copiedModel,
  directLink,
  PACK,
  saverOf,
  storedMap,
  watchedStorage,
} from '../save/support.js';
import { libraryClientOver } from './support.js';

const IMPORT_COPY_ID = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d';
/** The identity a copy takes, made later than the fixture's save. */
const COPY = { id: IMPORT_COPY_ID, made: { release: '0.9.2', at: '2026-11-28T08:00:00Z' }, pack: PACK };
const PICTURE = await encodePng({ width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) });
const RECORDING = silentOggOpus(1);
/** Where a PNG's header names its width, then its height: after the signature and the chunk's length
 *  and type. */
const PNG_WIDTH_AT = 16;
const UNBOUNDED_SIDE = 0x10000;
const LIBRARY_DATABASE = 'open-northland-installed-maps';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('IDBKeyRange', IDBKeyRange);
});
afterEach(() => vi.unstubAllGlobals());

/** The fixture copy with a picture and a recording among its files, its sub-map included. */
function modelWithFiles(): MapModel {
  const model = copiedModel();
  const picture = model.assetFiles.put({ type: 'image/png', bytes: PICTURE });
  const recording = model.assetFiles.put({ type: 'audio/ogg', bytes: RECORDING });
  model.setMeta(
    {
      ...model.meta,
      assets: [
        { id: picture, type: 'image/png', bytes: PICTURE.byteLength, width: 1, height: 1 },
        { id: recording, type: 'audio/ogg', bytes: RECORDING.byteLength },
      ],
    },
    ['texts'],
  );
  return model;
}

/** A library of its own, the fixture map with its files saved into it, and its worker. */
async function library(model: MapModel = modelWithFiles()) {
  const watched = watchedStorage();
  await saverOf(model, false, () => directLink(watched.open)).save();
  return { ...watched, client: libraryClientOver(watched.open) };
}

/** A library holding nothing, and its worker. */
function emptyLibrary() {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const watched = watchedStorage();
  return { ...watched, client: libraryClientOver(watched.open) };
}

async function exported(client: LibraryClient, mapId: string = COPY_ID): Promise<Uint8Array<ArrayBuffer>> {
  const zip = await client.exportZip(mapId);
  if (zip === null) throw new Error('the map was not exported');
  return zip;
}

/** The files of `zip` with `edit` applied, packed again. */
async function edited(
  zip: Uint8Array,
  edit: (files: Map<MapFileSuffix, Uint8Array>) => void,
  mapId?: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const read = await readMapZip(zip);
  if (!read.ok) throw new Error(read.refusal);
  const files = new Map<MapFileSuffix, Uint8Array>(
    [...read.texts].map(([suffix, text]) => [suffix, new TextEncoder().encode(text)]),
  );
  for (const [id, file] of read.assets)
    files.set(`.asset-${id}${file.type === 'image/png' ? '.png' : '.ogg'}` as MapFileSuffix, file.bytes);
  edit(files);
  return mapZip(mapId ?? read.mapId, files);
}

/** Puts `record` into the web library's records as another build may have written it. */
const rawRecord = (record: { readonly mapId: string; readonly version: number }) =>
  new Promise<void>((resolve, reject) => {
    const opening = indexedDB.open(LIBRARY_DATABASE);
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => {
      const db = opening.result;
      const txn = db.transaction('records', 'readwrite');
      txn.objectStore('records').put(record, record.mapId);
      txn.oncomplete = () => {
        db.close();
        resolve();
      };
      txn.onerror = () => reject(txn.error);
    };
  });

const metaOf = (files: Map<MapFileSuffix, Uint8Array>): MetaDocument =>
  MetaDocument.parse(JSON.parse(new TextDecoder().decode(files.get(MAP_DOCUMENT_SUFFIXES.meta))));
const withMeta = (files: Map<MapFileSuffix, Uint8Array>, meta: unknown): void => {
  files.set(MAP_DOCUMENT_SUFFIXES.meta, new TextEncoder().encode(JSON.stringify(meta)));
};

describe('a library map written to a zip and read into another library', () => {
  it('comes back under its own id with every document and file byte for byte', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const source = await from.storage.readMap(COPY_ID);
    const { title } = (await storedMap(from.storage, COPY_ID)).meta;
    const into = emptyLibrary();
    const store = createInstalledMapStore(into.storage, { budget: null });
    expect(await store.list()).toEqual([]);
    expect(await into.client.importZip(new Blob([zip]), COPY, [])).toEqual({
      imported: true,
      map: { mapId: COPY_ID, title, copied: false, refused: null },
    });
    const copy = await into.storage.readMap(COPY_ID);
    expect(copy.files).toEqual(source.files);
    expect([...copy.files.keys()].some((suffix) => suffix.startsWith(`.sub-${SUB_MAP}`))).toBe(true);
    expect([...copy.files.keys()].filter((suffix) => suffix.startsWith('.asset-'))).toHaveLength(2);
    expect((await store.list())[0]).toMatchObject({
      mapId: COPY_ID,
      source: 'editor',
      editor: { check: { refused: [] } },
    });
    // The same map gives the same file.
    expect(await exported(into.client)).toEqual(zip);
  });

  it('comes in as a copy named as a copy is when the library holds its id, in the bin or not', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const { meta } = await storedMap(from.storage, COPY_ID);
    const outcome = await from.client.importZip(new Blob([zip]), COPY, [meta.title]);
    expect(outcome).toMatchObject({ imported: true, map: { mapId: IMPORT_COPY_ID, copied: true } });
    const copy = await storedMap(from.storage, IMPORT_COPY_ID);
    const original = await storedMap(from.storage, COPY_ID);
    expect(Object.values(copy.meta.title)[0]).toMatch(/\(kopia\)$/);
    expect(copy.meta.origin).toEqual({ kind: 'editor', copyOf: COPY_ID });
    expect({ ...copy.map.main.terrain, header: null }).toEqual({
      ...original.map.main.terrain,
      header: null,
    });
    expect({ ...copy.map.main.script, header: null }).toEqual({ ...original.map.main.script, header: null });
    expect([...copy.files.keys()].sort()).toEqual([...original.files.keys()].sort());
    // A second read of the same file makes a second copy, never a replacement.
    const again = await from.client.importZip(new Blob([zip]), { ...COPY, id: crypto.randomUUID() }, []);
    expect(again).toMatchObject({ imported: true, map: { copied: true } });
    expect(await createInstalledMapStore(from.storage, { budget: null }).list()).toHaveLength(3);
  });

  it('comes in as a copy when the library holds a record of its id it cannot read', async () => {
    const zip = await exported((await library()).client);
    const into = emptyLibrary();
    // The store makes its database first, as any read of it does.
    expect(await createInstalledMapStore(into.storage, { budget: null }).list()).toEqual([]);
    await rawRecord({ mapId: COPY_ID, version: Number.MAX_SAFE_INTEGER });
    expect(await into.client.importZip(new Blob([zip]), COPY, [])).toMatchObject({
      imported: true,
      map: { mapId: IMPORT_COPY_ID, copied: true },
    });
  });

  it('comes in as a copy when its id is no editor map’s or the map is a converted original', async () => {
    const zip = await exported((await library()).client);
    const into = emptyLibrary();
    const slug = 'dolina';
    const renamed = await edited(
      zip,
      (files) => {
        for (const [suffix, bytes] of files) {
          if (suffix.startsWith('.asset-')) continue;
          const document = JSON.parse(new TextDecoder().decode(bytes));
          const named = { ...document, header: { ...document.header, map: slug } };
          if (suffix === MAP_DOCUMENT_SUFFIXES.meta) named.identity = { ...document.identity, id: slug };
          files.set(suffix, new TextEncoder().encode(JSON.stringify(named)));
        }
      },
      slug,
    );
    expect(await into.client.importZip(new Blob([renamed]), COPY, [])).toMatchObject({
      imported: true,
      map: { mapId: IMPORT_COPY_ID, copied: true },
    });
    const original = await edited(zip, (files) => {
      const meta = metaOf(files);
      const { created: _created, saved: _saved, ...identity } = meta.identity;
      const { checkedAgainst: _checked, ...rest } = meta;
      withMeta(files, { ...rest, identity, origin: { kind: 'original', folder: 'maps/dolina' } });
    });
    expect(await into.client.importZip(new Blob([original]), COPY, [])).toMatchObject({
      imported: true,
      map: { mapId: IMPORT_COPY_ID, copied: true },
    });
  });

  it('comes in as a draft with the reason the game gives, its check stored', async () => {
    const model = modelWithFiles();
    model.setDocument(null, 'script', { ...model.main.script, units: [] }, ['units']);
    const zip = await exported((await library(model)).client);
    const into = emptyLibrary();
    const outcome = await into.client.importZip(new Blob([zip]), COPY, []);
    expect(outcome).toMatchObject({ imported: true, map: { refused: { stage: 'playable' } } });
    const [record] = await createInstalledMapStore(into.storage, { budget: null }).list();
    expect(record?.editor?.check.refused.map((stage) => stage.stage)).toContain('playable');
  });
});

describe('a file the library does not take', () => {
  /** Reads `file` into an empty library: the failure, and whether the library still holds nothing. */
  async function refused(file: Blob) {
    const into = emptyLibrary();
    const outcome = await into.client.importZip(file, COPY, []);
    const stored = await createInstalledMapStore(into.storage, { budget: null }).inventory();
    return { failure: outcome.imported ? null : outcome.failure, empty: stored.maps.length === 0 };
  }

  it('says what is wrong with the zip and stores nothing', async () => {
    expect(await refused(new Blob([PICTURE.slice()]))).toEqual({
      failure: { kind: 'zip', refusal: 'noMap' },
      empty: true,
    });
  });

  it('says what the game’s loader finds wrong with a document, a version or a missing sub-map', async () => {
    const zip = await exported((await library()).client);
    const wrongDocument = await edited(zip, (files) => {
      const strings = files.get(MAP_DOCUMENT_SUFFIXES.strings);
      if (strings !== undefined) files.set(MAP_DOCUMENT_SUFFIXES.meta, strings);
    });
    expect(await refused(new Blob([wrongDocument]))).toMatchObject({
      failure: { kind: 'unreadable', stage: { stage: 'parse' } },
      empty: true,
    });
    const newer = await edited(zip, (files) => {
      for (const [suffix, bytes] of files) {
        if (suffix.startsWith('.asset-')) continue;
        const document = JSON.parse(new TextDecoder().decode(bytes));
        files.set(
          suffix,
          new TextEncoder().encode(
            JSON.stringify({ ...document, header: { ...document.header, format: 2 } }),
          ),
        );
      }
    });
    expect(await refused(new Blob([newer]))).toMatchObject({
      failure: { kind: 'unreadable', stage: { stage: 'version', refusals: [{ reason: 'version.newer' }] } },
    });
    const older = await edited(zip, (files) => {
      const meta = JSON.parse(new TextDecoder().decode(files.get(MAP_DOCUMENT_SUFFIXES.meta)));
      withMeta(files, { ...meta, header: { ...meta.header, format: 0 } });
    });
    expect(await refused(new Blob([older]))).toMatchObject({ failure: { kind: 'unreadable' }, empty: true });
    const missingSubMap = await edited(zip, (files) => {
      files.delete(`.sub-${SUB_MAP}.script.json` as MapFileSuffix);
    });
    expect(await refused(new Blob([missingSubMap]))).toMatchObject({
      failure: {
        kind: 'unreadable',
        stage: { stage: 'parse', refusals: [{ reason: 'parse.missingDocument' }] },
      },
      empty: true,
    });
  });

  it('refuses a zip whose names give another map than its documents', async () => {
    const zip = await exported((await library()).client);
    const misnamed = await edited(zip, () => undefined, IMPORT_COPY_ID);
    expect(await refused(new Blob([misnamed]))).toEqual({
      failure: { kind: 'zip', refusal: 'damaged' },
      empty: true,
    });
  });

  it('refuses a picture or recording it lists that is missing, of another type or not the file listed', async () => {
    const zip = await exported((await library()).client);
    const recordingId = assetIdOf(RECORDING);
    const missing = await edited(zip, (files) => {
      files.delete(`.asset-${recordingId}.ogg` as MapFileSuffix);
    });
    expect(await refused(new Blob([missing]))).toEqual({ failure: { kind: 'assets' }, empty: true });
    const otherType = await edited(zip, (files) => {
      const bytes = files.get(`.asset-${recordingId}.ogg` as MapFileSuffix);
      files.delete(`.asset-${recordingId}.ogg` as MapFileSuffix);
      if (bytes !== undefined) files.set(`.asset-${recordingId}.png` as MapFileSuffix, bytes);
    });
    expect(await refused(new Blob([otherType]))).toEqual({ failure: { kind: 'assets' }, empty: true });
    const swapped = await edited(zip, (files) => {
      files.set(`.asset-${recordingId}.ogg` as MapFileSuffix, silentOggOpus(2));
    });
    expect(await refused(new Blob([swapped]))).toEqual({ failure: { kind: 'assets' }, empty: true });
    // A header naming more pixels than a picture is ever decoded at.
    const unbounded = new Uint8Array(PICTURE);
    const header = new DataView(unbounded.buffer);
    header.setUint32(PNG_WIDTH_AT, UNBOUNDED_SIDE);
    header.setUint32(PNG_WIDTH_AT + 4, UNBOUNDED_SIDE);
    const pictureId: AssetId = assetIdOf(unbounded);
    const lying = await edited(zip, (files) => {
      const meta = metaOf(files);
      files.set(`.asset-${pictureId}.png` as MapFileSuffix, unbounded);
      withMeta(files, {
        ...meta,
        assets: [
          ...meta.assets,
          { id: pictureId, type: 'image/png', bytes: unbounded.byteLength, width: 1, height: 1 },
        ],
      });
    });
    expect(await refused(new Blob([lying]))).toEqual({ failure: { kind: 'assets' }, empty: true });
  });

  it('refuses a file larger than a map’s zip without reading it', async () => {
    const read = vi.spyOn(Blob.prototype, 'arrayBuffer');
    expect(await refused(new Blob([new Uint8Array(MAX_MAP_ZIP_BYTES + 1)]))).toEqual({
      failure: { kind: 'zip', refusal: 'tooLarge' },
      empty: true,
    });
    expect(read).not.toHaveBeenCalled();
    read.mockRestore();
  });

  it('says the store had no room and keeps the library as it was', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const into = emptyLibrary();
    into.refuseOnce(new MapStorageFullError());
    expect(await into.client.importZip(new Blob([zip]), COPY, [])).toMatchObject({
      imported: false,
      failure: { kind: 'full', where: 'browser' },
    });
    expect(await createInstalledMapStore(into.storage, { budget: null }).list()).toHaveLength(0);
  });
});
