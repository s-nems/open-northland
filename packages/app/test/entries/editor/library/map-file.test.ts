import {
  type AssetId,
  assetIdOf,
  EDITOR_DOCUMENT_SUFFIX,
  MAP_DOCUMENT_SUFFIXES,
  type MapFileSuffix,
  MetaDocument,
} from '@open-northland/data/map-format';
import { EDITOR_FORMAT, type MapModel } from '@open-northland/editor/model';
import { encodePng } from '@open-northland/formats/png';
import { MAX_MAP_ZIP_BYTES, mapZip, readMapZip } from '@open-northland/map-import/map-zip';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { CONVERSION_VIEW, plaintextMap } from '../../../../../map-import/test/support/maps.js';
import { testOpus } from '../../../../../map-import/test/support/opus.js';
import { prepareLocalImport } from '../../../../src/content/local-import/convert.js';
import type { LocalMapInput } from '../../../../src/content/local-import/input.js';
import { MapStorageFullError } from '../../../../src/content/map-source/installed.js';
import { createInstalledMapStore } from '../../../../src/content/map-source/store.js';
import type { LibraryClient } from '../../../../src/entries/editor/library/client.js';
import type { ConvertedFiles } from '../../../../src/entries/editor/library/protocol.js';
import { silentOggOpus } from '../../../support/ogg-opus.js';
import {
  COPY_ID,
  copiedModel,
  directLink,
  PACK,
  SAVED,
  saverOf,
  storedMap,
  watchedStorage,
} from '../save/support.js';
import { contents, libraryClientOver } from './support.js';

const IMPORT_COPY_ID = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d';
/** The identity a copy takes, made later than the fixture's save. */
const COPY = { id: IMPORT_COPY_ID, made: { release: '0.9.2', at: '2026-11-28T08:00:00Z' }, pack: PACK };
const PICTURE = await encodePng({ width: 1, height: 1, rgba: new Uint8Array([0, 0, 0, 255]) });
const RECORDING = silentOggOpus(1);
/** Where a PNG's header names its width, then its height: after the signature and the chunk's length
 *  and type. */
const PNG_WIDTH_AT = 16;
const UNBOUNDED_SIDE = 0x10000;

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
  const written = await client.exportZip(mapId);
  if (written.kind !== 'zip') throw new Error(`the map was not exported (${written.kind})`);
  return written.zip;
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

const metaOf = (files: Map<MapFileSuffix, Uint8Array>): MetaDocument =>
  MetaDocument.parse(JSON.parse(new TextDecoder().decode(files.get(MAP_DOCUMENT_SUFFIXES.meta))));
const withMeta = (files: Map<MapFileSuffix, Uint8Array>, meta: unknown): void => {
  files.set(MAP_DOCUMENT_SUFFIXES.meta, new TextEncoder().encode(JSON.stringify(meta)));
};

describe('a library map written to a zip and read into another library', () => {
  it('comes in as a new map with the documents and files of the file, and only its identity its own', async () => {
    const from = await library();
    const zip = await exported(from.client);
    // The same map gives the same file.
    expect(await exported(from.client)).toEqual(zip);
    const source = await from.storage.readMap(COPY_ID);
    const { title } = (await storedMap(from.storage, COPY_ID)).meta;
    const into = emptyLibrary();
    const store = createInstalledMapStore(into.storage, { budget: null });
    expect(await store.list()).toEqual([]);
    const imported = await into.client.importZip(new Blob([zip]), COPY, []);
    const [record] = await store.list();
    expect(imported).toEqual({
      imported: true,
      map: {
        mapId: IMPORT_COPY_ID,
        title,
        renamed: false,
        refused: null,
        players: record?.index.players,
        siegeLeftOut: false,
      },
    });
    const copy = await into.storage.readMap(IMPORT_COPY_ID);
    expect(contents(copy.files)).toEqual(contents(source.files));
    expect([...copy.files.keys()].some((suffix) => suffix.startsWith(`.sub-${SUB_MAP}`))).toBe(true);
    expect([...copy.files.keys()].filter((suffix) => suffix.startsWith('.asset-'))).toHaveLength(2);
    expect((await storedMap(into.storage, IMPORT_COPY_ID)).meta.identity).toMatchObject({
      revision: 1,
      saved: COPY.made,
    });
    expect((await store.list())[0]).toMatchObject({ source: 'editor', editor: { check: { refused: [] } } });
  });

  it("keeps the file's editor document under the new map's id, also one that names another map", async () => {
    const mark = { check: 'rules.unusedGroup', target: { kind: 'map' } } as const;
    const zip = await edited(await exported((await library()).client), (files) => {
      const editor = JSON.parse(new TextDecoder().decode(files.get(EDITOR_DOCUMENT_SUFFIX)));
      const moved = { ...editor, map: 'kraina_lodu', intended: [mark] };
      files.set(EDITOR_DOCUMENT_SUFFIX, new TextEncoder().encode(JSON.stringify(moved)));
    });
    const into = emptyLibrary();
    expect(await into.client.importZip(new Blob([zip]), COPY, [])).toMatchObject({ imported: true });
    expect((await storedMap(into.storage, IMPORT_COPY_ID)).editor).toMatchObject({
      map: IMPORT_COPY_ID,
      intended: [mark],
    });
  });

  it('takes a copy name when a listed map carries its title, and a second read makes a second map', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const { meta } = await storedMap(from.storage, COPY_ID);
    const outcome = await from.client.importZip(new Blob([zip]), COPY, [meta.title]);
    expect(outcome).toMatchObject({ imported: true, map: { mapId: IMPORT_COPY_ID, renamed: true } });
    const copy = await storedMap(from.storage, IMPORT_COPY_ID);
    expect(Object.values(copy.meta.title)[0]).toMatch(/\(kopia\)$/);
    const again = await from.client.importZip(new Blob([zip]), { ...COPY, id: crypto.randomUUID() }, []);
    expect(again).toMatchObject({ imported: true, map: { renamed: false } });
    expect(await createInstalledMapStore(from.storage, { budget: null }).list()).toHaveLength(3);
    expect((await storedMap(from.storage, COPY_ID)).files).toEqual(
      (await from.storage.readMap(COPY_ID)).files,
    );
  });

  it('never takes the id of a copy that was never saved, whose first save then leaves the import whole', async () => {
    const { storage, open } = watchedStorage();
    const model = modelWithFiles();
    const saver = saverOf(model, false, () => directLink(open));
    const written = await saver.exportZip();
    if (written.kind !== 'zip') throw new Error('the copy was not written to a zip');
    const { zip } = written;
    const client = libraryClientOver(open);
    expect(await client.importZip(new Blob([zip]), COPY, [])).toMatchObject({
      imported: true,
      map: { mapId: IMPORT_COPY_ID },
    });
    const imported = await storage.readMap(IMPORT_COPY_ID);
    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect((await storage.readMap(IMPORT_COPY_ID)).files).toEqual(imported.files);
    expect(
      (await createInstalledMapStore(storage, { budget: null }).list()).map((record) => record.mapId).sort(),
    ).toEqual([COPY_ID, IMPORT_COPY_ID].sort());
  });

  it('keeps both maps when two files of one map are read at once', async () => {
    const zip = await exported((await library()).client);
    const into = emptyLibrary();
    const second = { ...COPY, id: '6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e' };
    const [first, other] = await Promise.all([
      into.client.importZip(new Blob([zip]), COPY, []),
      libraryClientOver(into.open).importZip(new Blob([zip]), second, []),
    ]);
    expect([first.imported, other.imported]).toEqual([true, true]);
    expect(
      (await createInstalledMapStore(into.storage, { budget: null }).list())
        .map((record) => record.mapId)
        .sort(),
    ).toEqual([IMPORT_COPY_ID, second.id].sort());
  });

  it('writes no zip of a stored map that lists a picture its store lacks, and names where it shows', async () => {
    const model = modelWithFiles();
    const absent = 'abcdef0123456789';
    model.setMeta(
      {
        ...model.meta,
        picture: absent,
        assets: [
          ...model.meta.assets,
          { id: absent, type: 'image/png', bytes: PICTURE.byteLength, width: 1, height: 1 },
        ],
      },
      ['texts'],
    );
    const { client } = await library(model);
    expect(await client.exportZip(COPY_ID)).toEqual({
      kind: 'missing',
      file: { type: 'image/png', use: { kind: 'mapPicture' } },
    });
  });

  it('leaves out a siege the file holds, whatever origin it claims, and says so', async () => {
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
    const zip = await edited(await exported((await library()).client), (files) => {
      const script = JSON.parse(new TextDecoder().decode(files.get(MAP_DOCUMENT_SUFFIXES.script)));
      const besieged = { ...script, modules: { ...script.modules, siege } };
      files.set(MAP_DOCUMENT_SUFFIXES.script, new TextEncoder().encode(JSON.stringify(besieged)));
    });
    const into = emptyLibrary();
    const outcome = await into.client.importZip(new Blob([zip]), COPY, []);
    expect(outcome).toMatchObject({ imported: true, map: { siegeLeftOut: true, refused: null } });
    expect((await storedMap(into.storage, IMPORT_COPY_ID)).map.main.script.modules.siege).toBeUndefined();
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

  it('says what the game’s loader finds wrong with a document, a version, a missing or an unlisted sub-map', async () => {
    const zip = await exported((await library()).client);
    const wrongDocument = await edited(zip, (files) => {
      const strings = files.get(MAP_DOCUMENT_SUFFIXES.texts);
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
    // A sub-map's files whose meta document lists no such sub-map.
    const unlisted = await edited(zip, (files) => withMeta(files, { ...metaOf(files), subMaps: [] }));
    expect(await refused(new Blob([unlisted]))).toMatchObject({
      failure: {
        kind: 'unreadable',
        stage: { stage: 'parse', refusals: [{ reason: 'parse.unlistedSubMap' }] },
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

const FIRST = { id: '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', made: SAVED, pack: PACK };
const SECOND = { id: '2a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d', made: SAVED, pack: PACK };

/** The synthetic original map as the folder an author picks. */
function folder(): LocalMapInput {
  return {
    kind: 'folder',
    name: 'Dolina',
    files: Object.entries(plaintextMap('Dolina')).map(([path, data]) => ({
      path,
      file: new Blob([typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data)]),
    })),
  };
}

/** The one map the game's local import makes of `input`. */
async function converted(input: LocalMapInput): Promise<ConvertedFiles> {
  const prepared = await prepareLocalImport(input, { view: CONVERSION_VIEW, opus: testOpus, installedAt: 1 });
  const [map] = prepared.maps;
  const [report] = prepared.scriptReports;
  if (map === undefined || report === undefined) throw new Error('the folder converted to no map');
  return { mapId: map.record.mapId, files: map.files, report };
}

describe('a converted original stored in the library', () => {
  it('comes in as a new editor map of the converted documents, and a second load as a second map', async () => {
    const watched = watchedStorage();
    const client = libraryClientOver(watched.open, CONVERSION_VIEW.joins);
    const first = await converted(folder());
    const sent = new Map([...first.files].map(([suffix, bytes]) => [suffix, bytes.slice()]));
    const outcome = await client.importConverted(first, FIRST, []);
    expect(outcome).toMatchObject({
      imported: true,
      map: { mapId: FIRST.id, title: { pol: 'Dolina' }, renamed: false },
      notes: { lost: [], changed: [] },
    });
    const stored = await watched.storage.readMap(FIRST.id);
    const meta = MetaDocument.parse(
      JSON.parse(new TextDecoder().decode(stored.files.get(MAP_DOCUMENT_SUFFIXES.meta))),
    );
    // The copy names the converted original it was made of, though no store holds that one.
    expect(meta.origin).toEqual({ kind: 'editor', copyOf: { map: first.mapId, revision: 1 } });
    const records = await watched.open().store.list();
    expect(records.map((record) => [record.mapId, record.source])).toEqual([[FIRST.id, 'editor']]);
    // Beside who the map is, the copy holds what the conversion wrote but the stamps a copy takes, and
    // the editor's document its first save writes.
    const {
      [MAP_DOCUMENT_SUFFIXES.meta]: storedMeta,
      [EDITOR_DOCUMENT_SUFFIX]: storedEditor,
      ...storedRest
    } = Object.fromEntries(contents(stored.files));
    const { [MAP_DOCUMENT_SUFFIXES.meta]: sentMeta, ...sentRest } = Object.fromEntries(contents(sent));
    expect(storedRest).toEqual(sentRest);
    expect(storedMeta).toMatchObject({ title: (sentMeta as MetaDocument).title });
    expect(storedEditor).toMatchObject({ editorFormat: EDITOR_FORMAT, intended: [] });

    const again = await client.importConverted(await converted(folder()), SECOND, [meta.title]);
    expect(again).toMatchObject({ imported: true, map: { mapId: SECOND.id, renamed: true } });
    expect((await watched.open().store.list()).map((record) => record.mapId).sort()).toEqual([
      FIRST.id,
      SECOND.id,
    ]);
  });

  it('refuses a map whose document is no text, and stores nothing', async () => {
    const watched = watchedStorage();
    const client = libraryClientOver(watched.open, CONVERSION_VIEW.joins);
    const map = await converted(folder());
    const files = new Map(map.files);
    files.set(MAP_DOCUMENT_SUFFIXES.texts, Uint8Array.of(0xff, 0xfe, 0xfd));
    expect(await client.importConverted({ ...map, files }, FIRST, [])).toEqual({
      imported: false,
      failure: { kind: 'zip', refusal: 'damaged' },
    });
    expect(await watched.open().store.list()).toEqual([]);
  });
});
