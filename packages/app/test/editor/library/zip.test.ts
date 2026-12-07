import type { AssetId } from '@open-northland/data';
import { EDITOR_FORMAT, type MapModel } from '@open-northland/editor/model';
import { encodePng } from '@open-northland/formats/png';
import {
  assetIdOf,
  EDITOR_DOCUMENT_SUFFIX,
  MAP_DOCUMENT_SUFFIXES,
  type MapFileSuffix,
  MetaDocument,
} from '@open-northland/map-format';
import { MAX_MAP_ZIP_BYTES, mapZip, readMapZip } from '@open-northland/map-import/map-zip';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SUB_MAP } from '../../../../editor/test/fixtures/map.js';
import { CONVERSION_VIEW, plaintextMap } from '../../../../map-import/test/support/maps.js';
import { testOpus } from '../../../../map-import/test/support/opus.js';
import { prepareLocalImport } from '../../../src/content/local-import/convert.js';
import type { LocalMapInput } from '../../../src/content/local-import/input.js';
import { MapStorageFullError } from '../../../src/content/map-source/installed.js';
import { createInstalledMapStore } from '../../../src/content/map-source/store.js';
import { moveToBin } from '../../../src/editor/library/bin.js';
import type { LibraryClient } from '../../../src/editor/library/client.js';
import type { ConvertedFiles, HeldMap, ImportWay } from '../../../src/editor/library/protocol.js';
import type { SaveStore } from '../../../src/editor/save/serve.js';
import { silentOggOpus } from '../../support/ogg-opus.js';
import {
  COPY_ID,
  copiedModel,
  directLink,
  PACK,
  SAVED,
  saverOf,
  storedMap,
  storeRevision,
  watchedStorage,
} from '../save/support.js';
import { contents, libraryClientOver } from './support.js';

const IMPORT_COPY_ID = '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d';
const OWN: ImportWay = { kind: 'own', open: null };
const KEEP_BOTH: ImportWay = { kind: 'copy' };
const replaceOver = (held: HeldMap): ImportWay => ({ kind: 'replace', over: held.revision });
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
  it('keeps its id, identity and origin in a library that holds nothing of it', async () => {
    const from = await library();
    const zip = await exported(from.client);
    // The same map gives the same file.
    expect(await exported(from.client)).toEqual(zip);
    const source = await storedMap(from.storage, COPY_ID);
    const into = emptyLibrary();
    const store = createInstalledMapStore(into.storage, { budget: null });
    const imported = await into.client.importZip(new Blob([zip]), OWN, COPY, []);
    const [record] = await store.list();
    expect(imported).toEqual({
      kind: 'imported',
      map: {
        mapId: COPY_ID,
        title: source.meta.title,
        renamed: false,
        replaced: false,
        refused: null,
        players: record?.index.players,
        siegeLeftOut: false,
      },
    });
    const copy = await storedMap(into.storage, COPY_ID);
    expect(copy.meta.identity).toEqual(source.meta.identity);
    expect(copy.meta.origin).toEqual(source.meta.origin);
    expect(contents(copy.files)).toEqual(contents(source.files));
    expect([...copy.files.keys()].some((suffix) => suffix.startsWith(`.sub-${SUB_MAP}`))).toBe(true);
    expect([...copy.files.keys()].filter((suffix) => suffix.startsWith('.asset-'))).toHaveLength(2);
    expect(record).toMatchObject({ source: 'editor', editor: { check: { refused: [] } } });
  });

  it("keeps the file's editor document, and one this build leaves out as the file holds it", async () => {
    const mark = { check: 'rules.unusedGroup', target: { kind: 'map' } } as const;
    const exportedZip = await exported((await library()).client);
    const withEditor = (editor: (stored: object) => object) =>
      edited(exportedZip, (files) => {
        const stored = JSON.parse(new TextDecoder().decode(files.get(EDITOR_DOCUMENT_SUFFIX)));
        files.set(EDITOR_DOCUMENT_SUFFIX, new TextEncoder().encode(JSON.stringify(editor(stored))));
      });
    const marked = emptyLibrary();
    const zip = await withEditor((stored) => ({ ...stored, intended: [mark] }));
    expect(await marked.client.importZip(new Blob([zip]), OWN, COPY, [])).toMatchObject({ kind: 'imported' });
    expect((await storedMap(marked.storage, COPY_ID)).editor).toMatchObject({ intended: [mark] });

    const newer = JSON.stringify({ editorFormat: EDITOR_FORMAT + 1, seasons: ['winter'] });
    const later = emptyLibrary();
    const laterZip = await withEditor(() => JSON.parse(newer));
    expect(await later.client.importZip(new Blob([laterZip]), KEEP_BOTH, COPY, [])).toMatchObject({
      kind: 'imported',
    });
    const kept = (await later.storage.readMap(IMPORT_COPY_ID)).files.get(EDITOR_DOCUMENT_SUFFIX);
    expect(new TextDecoder().decode(kept)).toBe(newer);
  });

  it('kept beside the map it holds, comes in under a new id, without a label, named as a copy', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const { meta } = await storedMap(from.storage, COPY_ID);
    const outcome = await from.client.importZip(new Blob([zip]), KEEP_BOTH, COPY, [meta.title]);
    expect(outcome).toMatchObject({ kind: 'imported', map: { mapId: IMPORT_COPY_ID, renamed: true } });
    const copy = await storedMap(from.storage, IMPORT_COPY_ID);
    expect(Object.values(copy.meta.title)[0]).toMatch(/\(kopia\)$/);
    expect(copy.meta.identity).toEqual({ revision: 1, created: COPY.made, saved: COPY.made });
    expect(copy.meta.origin.copyOf).toEqual({ map: COPY_ID, revision: meta.identity.revision });
    const again = await from.client.importZip(
      new Blob([zip]),
      KEEP_BOTH,
      { ...COPY, id: crypto.randomUUID() },
      [],
    );
    expect(again).toMatchObject({ kind: 'imported', map: { renamed: false } });
    expect(await createInstalledMapStore(from.storage, { budget: null }).list()).toHaveLength(3);
    expect((await storedMap(from.storage, COPY_ID)).files).toEqual(
      (await from.storage.readMap(COPY_ID)).files,
    );
  });

  it('comes in as a copy beside the open map it names that was never saved, whose first save then stores it', async () => {
    const { storage, open } = watchedStorage();
    const model = modelWithFiles();
    const saver = saverOf(model, false, () => directLink(open));
    const written = await saver.exportZip();
    if (written.kind !== 'zip') throw new Error('the copy was not written to a zip');
    const client = libraryClientOver(open);
    expect(
      await client.importZip(new Blob([written.zip]), { kind: 'own', open: COPY_ID }, COPY, []),
    ).toMatchObject({ kind: 'imported', map: { mapId: IMPORT_COPY_ID } });
    expect(await saver.save()).toMatchObject({ saved: true });
    const ids = (await createInstalledMapStore(storage, { budget: null }).list()).map(
      (record) => record.mapId,
    );
    expect(ids.sort()).toEqual([IMPORT_COPY_ID, COPY_ID].sort());
  });

  it('comes in as a copy under a new id when the file claims a catalogue id or a slug', async () => {
    const zip = await exported((await library()).client);
    for (const claimed of ['12-dolina', 'piracka_utopia_1_0']) {
      const renamed = await edited(
        zip,
        (files) => {
          for (const [suffix, bytes] of files) {
            if (suffix.startsWith('.asset-')) continue;
            const text = new TextDecoder().decode(bytes).replaceAll(COPY_ID, claimed);
            files.set(suffix, new TextEncoder().encode(text));
          }
        },
        claimed,
      );
      const into = emptyLibrary();
      expect(await into.client.importZip(new Blob([renamed]), OWN, COPY, [])).toMatchObject({
        kind: 'imported',
        map: { mapId: IMPORT_COPY_ID },
      });
      const stored = await createInstalledMapStore(into.storage, { budget: null }).list();
      expect(stored.map((record) => record.mapId)).toEqual([IMPORT_COPY_ID]);
    }
  });

  it('stores one map when two files of one map are read at once, and asks about it for the other', async () => {
    const zip = await exported((await library()).client);
    const into = emptyLibrary();
    const outcomes = await Promise.all([
      into.client.importZip(new Blob([zip]), OWN, COPY, []),
      libraryClientOver(into.open).importZip(new Blob([zip]), OWN, COPY, []),
    ]);
    expect(outcomes.map((outcome) => outcome.kind).sort()).toEqual(['held', 'imported']);
    expect(outcomes.find((outcome) => outcome.kind === 'held')).toMatchObject({
      held: { mapId: COPY_ID, comparison: { verdict: 'identical' } },
    });
    expect(
      (await createInstalledMapStore(into.storage, { budget: null }).list()).map((record) => record.mapId),
    ).toEqual([COPY_ID]);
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
    const outcome = await into.client.importZip(new Blob([zip]), OWN, COPY, []);
    expect(outcome).toMatchObject({ kind: 'imported', map: { siegeLeftOut: true, refused: null } });
    expect((await storedMap(into.storage, COPY_ID)).map.main.script.modules.siege).toBeUndefined();
  });

  it('comes in as a draft with the reason the game gives, its check stored', async () => {
    const model = modelWithFiles();
    model.setDocument(null, 'script', { ...model.main.script, units: [] }, ['units']);
    const zip = await exported((await library(model)).client);
    const into = emptyLibrary();
    const outcome = await into.client.importZip(new Blob([zip]), OWN, COPY, []);
    expect(outcome).toMatchObject({ kind: 'imported', map: { refused: { stage: 'playable' } } });
    const [record] = await createInstalledMapStore(into.storage, { budget: null }).list();
    expect(record?.editor?.check.refused.map((stage) => stage.stage)).toContain('playable');
  });
});

/** `files` saved again by somebody else: the next revision, saved later, its first text reworded,
 *  which changes no rule. */
function savedElsewhere(files: Map<MapFileSuffix, Uint8Array>, revision: number): void {
  const meta = metaOf(files);
  withMeta(files, {
    ...meta,
    identity: { ...meta.identity, revision, saved: { release: '0.9.2', at: '2026-12-02T09:00:00Z' } },
  });
  const texts = JSON.parse(new TextDecoder().decode(files.get(MAP_DOCUMENT_SUFFIXES.texts)));
  texts.texts.t1 = { pol: 'Witaj ponownie' };
  files.set(MAP_DOCUMENT_SUFFIXES.texts, new TextEncoder().encode(JSON.stringify(texts)));
}

/** `files` with the first seat of the main script moved to the other side's colour: other rules. */
function recoloured(files: Map<MapFileSuffix, Uint8Array>): void {
  const script = JSON.parse(new TextDecoder().decode(files.get(MAP_DOCUMENT_SUFFIXES.script)));
  script.seats[0].color = 'green';
  files.set(MAP_DOCUMENT_SUFFIXES.script, new TextEncoder().encode(JSON.stringify(script)));
}

/** The question an import answers instead of storing, which a test expects to come. */
async function heldOf(client: LibraryClient, zip: Uint8Array<ArrayBuffer>): Promise<HeldMap> {
  const outcome = await client.importZip(new Blob([zip]), OWN, COPY, []);
  if (outcome.kind !== 'held') throw new Error(`the import did not ask (${outcome.kind})`);
  return outcome.held;
}

describe('a file of a map the library holds', () => {
  it('stores nothing and says how it stands to the held map, with both sides told', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const commits = from.commits.length;
    const [record] = await createInstalledMapStore(from.storage, { budget: null }).list();
    expect(await heldOf(from.client, zip)).toEqual({
      mapId: COPY_ID,
      title: (await storedMap(from.storage, COPY_ID)).meta.title,
      revision: record?.revision,
      comparison: {
        verdict: 'identical',
        rulesDiffer: false,
        incoming: { revision: 1, version: null, savedAt: SAVED.at, author: null },
        held: { revision: 1, version: null, savedAt: SAVED.at, author: null },
      },
      replaceable: true,
      binned: false,
    });
    expect(await heldOf(from.client, await edited(zip, (files) => savedElsewhere(files, 2)))).toMatchObject({
      comparison: { verdict: 'newer', rulesDiffer: false, incoming: { revision: 2 } },
    });
    expect(await heldOf(from.client, await edited(zip, recoloured))).toMatchObject({
      comparison: { verdict: 'diverged', rulesDiffer: true },
    });
    expect(from.commits).toHaveLength(commits);
  });

  it('replaced, takes the file under the same id after keeping the held map, its versions kept', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const versions = from.open().versions;
    await versions.put(COPY_ID, { kind: 'manual' }, zip, Date.parse(SAVED.at));
    const newer = await edited(zip, (files) => savedElsewhere(files, 2));
    const held = await heldOf(from.client, newer);
    const outcome = await from.client.importZip(new Blob([newer]), replaceOver(held), COPY, []);
    expect(outcome).toMatchObject({ kind: 'imported', map: { mapId: COPY_ID, replaced: true } });
    const stored = await storedMap(from.storage, COPY_ID);
    expect(stored.meta.identity).toMatchObject({ revision: 2, saved: { at: '2026-12-02T09:00:00Z' } });
    expect(stored.map.main.texts.texts.t1).toEqual({ pol: 'Witaj ponownie' });
    const kept = await versions.list(COPY_ID);
    expect(kept.map((version) => (version.kind === 'auto' ? version.reason : version.kind)).sort()).toEqual([
      'beforeImport',
      'manual',
    ]);
    expect(kept.find((version) => version.kind === 'auto')).toMatchObject({ revision: 1 });
    expect(await createInstalledMapStore(from.storage, { budget: null }).list()).toHaveLength(1);
  });

  it('replaced by a lower revision, keeps that revision, and later saves go on from it', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const model = modelWithFiles();
    const saver = saverOf(model, true, () => directLink(from.open));
    model.setMeta({ ...model.meta, title: { pol: 'Dolina dalej' } }, ['texts']);
    await saver.save();
    model.setMeta({ ...model.meta, title: { pol: 'Dolina jeszcze dalej' } }, ['texts']);
    await saver.save();
    expect((await storedMap(from.storage, COPY_ID)).meta.identity.revision).toBe(3);
    const held = await heldOf(from.client, zip);
    expect(held.comparison).toMatchObject({
      verdict: 'older',
      incoming: { revision: 1 },
      held: { revision: 3 },
    });
    expect(await from.client.importZip(new Blob([zip]), replaceOver(held), COPY, [])).toMatchObject({
      kind: 'imported',
    });
    expect((await storedMap(from.storage, COPY_ID)).meta.identity.revision).toBe(1);
    // An editor that held the map at revision 3 is told it changed instead of writing over it.
    model.setMeta({ ...model.meta, title: { pol: 'Spóźniona zmiana' } }, ['texts']);
    expect(await saver.save()).toMatchObject({ saved: false, failure: { kind: 'changed' } });
    const reopened = modelWithFiles();
    const fresh = saverOf(reopened, true, () => directLink(from.open));
    reopened.setMeta({ ...reopened.meta, title: { pol: 'Od nowa' } }, ['texts']);
    expect(await fresh.save()).toMatchObject({ saved: true });
    expect((await storedMap(from.storage, COPY_ID)).meta.identity.revision).toBe(2);
  });

  it('refuses a replace and changes nothing when the held map cannot be kept first', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const newer = await edited(zip, (files) => savedElsewhere(files, 2));
    const refusing = (): SaveStore => {
      const save = from.open();
      return { ...save, versions: { ...save.versions, put: async () => ({ kind: 'full' }) } };
    };
    const client = libraryClientOver(refusing);
    const held = await heldOf(client, newer);
    const files = (await from.storage.readMap(COPY_ID)).files;
    expect(await client.importZip(new Blob([newer]), replaceOver(held), COPY, [])).toEqual({
      kind: 'refused',
      failure: { kind: 'notKept', put: { kind: 'full' } },
    });
    expect((await from.storage.readMap(COPY_ID)).files).toEqual(files);
  });

  it('refuses a replace over a map saved since the question', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const newer = await edited(zip, (files) => savedElsewhere(files, 2));
    const held = await heldOf(from.client, newer);
    const model = modelWithFiles();
    const saver = saverOf(model, true, () => directLink(from.open));
    model.setMeta({ ...model.meta, title: { pol: 'W międzyczasie' } }, ['texts']);
    expect(await saver.save()).toMatchObject({ saved: true });
    expect(await from.client.importZip(new Blob([newer]), replaceOver(held), COPY, [])).toEqual({
      kind: 'refused',
      failure: { kind: 'changed' },
    });
    expect((await storedMap(from.storage, COPY_ID)).meta.title).toEqual({ pol: 'W międzyczasie' });
  });

  it('in the bin, is told so and replaced out of it', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const store = createInstalledMapStore(from.storage, { budget: null });
    const [record] = await store.list();
    if (record === undefined) throw new Error('the library holds the map');
    expect(await moveToBin(store, record, storeRevision(), Date.parse(SAVED.at))).toBe('done');
    const held = await heldOf(from.client, zip);
    expect(held).toMatchObject({ binned: true, comparison: { verdict: 'identical' } });
    await from.client.importZip(new Blob([zip]), replaceOver(held), COPY, []);
    expect((await store.list())[0]?.editor?.binnedAt).toBeNull();
  });

  it('when it is no map of the editor, offers no replace', async () => {
    const from = await library();
    const zip = await exported(from.client);
    const store = createInstalledMapStore(from.storage, { budget: null });
    const [record] = await store.list();
    if (record === undefined) throw new Error('the library holds the map');
    const { editor: _editor, ...rest } = record;
    const { files } = await from.storage.readMap(COPY_ID);
    const downloaded = {
      ...rest,
      source: 'original' as const,
      revision: storeRevision(),
      index: { ...rest.index, provenance: { kind: 'catalog' as const, folder: COPY_ID } },
    };
    await store.install(COPY_ID, [{ record: downloaded, files }]);
    expect(await heldOf(from.client, zip)).toMatchObject({ replaceable: false });
    expect(await from.client.importZip(new Blob([zip]), KEEP_BOTH, COPY, [])).toMatchObject({
      kind: 'imported',
      map: { mapId: IMPORT_COPY_ID },
    });
  });
});

describe('a file the library does not take', () => {
  /** Reads `file` into an empty library: the failure, and whether the library still holds nothing. */
  async function refused(file: Blob) {
    const into = emptyLibrary();
    const outcome = await into.client.importZip(file, OWN, COPY, []);
    const stored = await createInstalledMapStore(into.storage, { budget: null }).inventory();
    return { failure: outcome.kind === 'refused' ? outcome.failure : null, empty: stored.maps.length === 0 };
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
    expect(await into.client.importZip(new Blob([zip]), OWN, COPY, [])).toMatchObject({
      kind: 'refused',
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
