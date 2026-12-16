import { readMapFiles } from '@open-northland/content/map/documents';
import {
  loadMapMeta,
  loadMapTexts,
  loadScriptDocument,
  loadTerrainMap,
} from '@open-northland/content/map/loader';
import {
  holdsEditorDocument,
  INSTALLED_MAP_RECORD_VERSION,
  type InstalledMapRecord,
} from '@open-northland/content/map-source/installed';
import { rebuiltListing } from '@open-northland/content/map-source/relist';
import { createMapSourceRegistry } from '@open-northland/content/map-source/sources';
import { browserInstalledMapStorage } from '@open-northland/content/map-source/storage';
import {
  createInstalledMapStore,
  type InstalledMapStore,
  type InstalledMapStoreOptions,
} from '@open-northland/content/map-source/store';
import {
  loadVerifiedMapDocuments,
  rawVerifiedMapDocuments,
  roomCopyRefusal,
  verifyMapDocuments,
} from '@open-northland/content/transfer/documents';
import { openMapModel } from '@open-northland/editor/model';
import {
  documentOfSuffix,
  type FormatStep,
  type LoweringRows,
  MAP_DOCUMENT_SUFFIXES,
  MAP_FORMAT_VERSION,
  type MapFileSuffix,
  mapRulesFingerprint,
  storedMapOf,
  validateMap,
  versionEnvelope,
} from '@open-northland/map-format';
import { readMapZip } from '@open-northland/map-import/map-zip';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storedMapZip } from '../../../../editor-ui/src/library/zip.js';
import { loadMapDocuments } from '../../../../editor-ui/src/save/documents.js';
import { createMapSaver } from '../../../../editor-ui/src/save/saver.js';
import { browserMapVersionStore } from '../../../../editor-ui/src/versions/browser.js';
import { makeVersion } from '../../../../editor-ui/src/versions/make.js';
import type { MapVersionStore } from '../../../../editor-ui/src/versions/store.js';
import { directLink, SAVED, storeRevision } from '../../../../editor-ui/test/save/support.js';
import { COMMITTED_MAP_NAMES, committedMap } from '../../../../map-format/test/support/committed-map.js';
import {
  REHEARSAL_FORMAT,
  REHEARSAL_STEP,
  rehearsalTexts,
} from '../../../../map-format/test/support/rehearsal-format.js';

/**
 * The rehearsal of a map format change, kept for the releases that ship none: the committed map is
 * stored as an older format holds it (`rehearsal-format.ts`), and every path of the app that reads a
 * stored map runs over it with that format's one step. A reader that parses stored documents by
 * itself, or a save that leaves a map in two formats, fails here before a real step exists.
 */
const STEPS: readonly FormatStep[] = [REHEARSAL_STEP];
const NAMES = COMMITTED_MAP_NAMES;
/** No row of content: the map's script does not lower, so it lists as a draft does, without seats. */
const ROWS: LoweringRows = { tribes: [], jobs: [] };
const OLD = { build: 'build-before', irVersion: 1 };
const RUNNING = { build: 'build-now', pack: null, irVersion: 2, formatSteps: STEPS };
const STALE_FINGERPRINT = 'e'.repeat(64);
const SUB_MAP = 's1';
const NEW_TITLE = 'Po zmianie formatu';

const committed = committedMap();
const { mapId } = committed;
const current = validateMap(committed.files, NAMES);
if (current.map === null) throw new Error('the committed map does not read');
const read = current.map;
const fingerprint = mapRulesFingerprint(
  read.main,
  [...read.subMaps].map(([id, scope]) => ({ id, ...scope })),
);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The committed map's files as a store of the older release holds them. */
function olderFiles(): Map<MapFileSuffix, Uint8Array> {
  const documents = [...rehearsalTexts(committed.texts)].map(
    ([suffix, text]) => [suffix, encoder.encode(text)] as const,
  );
  return new Map([...documents, ...committed.assets]);
}

/** The record the older release left: its row in a shape this build does not read, its fingerprint
 *  of the older documents, its check by another build. */
function olderRecord(files: ReadonlyMap<MapFileSuffix, Uint8Array>, mapFormat: number): InstalledMapRecord {
  const record: InstalledMapRecord = {
    version: INSTALLED_MAP_RECORD_VERSION,
    source: 'editor',
    revision: storeRevision(),
    mapId,
    entryId: mapId,
    fingerprint: STALE_FINGERPRINT,
    irVersion: OLD.irVersion,
    mapFormat,
    languages: ['pol'],
    index: { id: mapId, fingerprint: STALE_FINGERPRINT, minimap: false },
    installedAt: 1,
    size: [...files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0),
    suffixes: [...files.keys()],
    editor: {
      width: read.main.terrain.width,
      height: read.main.terrain.height,
      copyOf: null,
      binnedAt: null,
      check: { pack: null, release: '0.8.0', build: OLD.build, format: 1, refused: [] },
    },
  };
  // Stored as it is: the storage takes what a build wrote, whatever this one reads of it.
  return {
    ...record,
    index: { id: mapId, caption: 'a row of another layout' },
  } as unknown as InstalledMapRecord;
}

/** Keeps a map as stored before a write migrates it, as the editor's workers do. */
const keptAsVersion =
  (versions: MapVersionStore) =>
  async (id: string, files: ReadonlyMap<MapFileSuffix, Uint8Array>): Promise<boolean> =>
    (await makeVersion(versions, id, files, { kind: 'auto', reason: 'beforeMigration' }, 1)).kind === 'made';

/** A store of this build over the browser's storage, lifting by `steps`, keeping a map before a
 *  migration as `keep` does. */
function storeOf(
  steps: readonly FormatStep[] = STEPS,
  keep: InstalledMapStoreOptions['keepBeforeMigration'] = keptAsVersion(browserMapVersionStore()),
): InstalledMapStore {
  return createInstalledMapStore(browserInstalledMapStorage(), {
    budget: null,
    formatSteps: steps,
    ...(keep === undefined ? {} : { keepBeforeMigration: keep }),
    relist: {
      running: RUNNING,
      rebuilt: (record, fetchFile) =>
        rebuiltListing(record, fetchFile, { ...RUNNING, names: NAMES, rows: ROWS, formatSteps: steps }),
    },
  });
}

async function storeOlderMap(mapFormat: number = REHEARSAL_FORMAT): Promise<void> {
  const files = olderFiles();
  await browserInstalledMapStorage().commit([], [{ record: olderRecord(files, mapFormat), files }], {
    drop: [],
  });
}

/** The formats the stored documents of the map name, each once. */
async function storedFormats(): Promise<number[]> {
  const { files } = await browserInstalledMapStorage().readMap(mapId);
  const formats = [...files].flatMap(([suffix, bytes]) =>
    documentOfSuffix(suffix) === null ? [] : [versionEnvelope(decoder.decode(bytes))?.format],
  );
  return [...new Set(formats)].map((format) => format ?? Number.NaN);
}

async function listed(store: InstalledMapStore): Promise<InstalledMapRecord> {
  const record = (await store.list()).find((item) => item.mapId === mapId);
  if (record === undefined) throw new Error('the store does not list the map');
  return record;
}

describe('a map stored in an older format', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lists, plays, travels to a room, opens, saves whole and exports as the map it is in this format', async () => {
    await storeOlderMap();
    const store = storeOf();

    // The list shows the map at once, by what its record holds; its row and fingerprint are made
    // again from the lifted documents for whoever waits for them, and kept.
    expect(await listed(store)).toMatchObject({ fingerprint: STALE_FINGERPRINT, index: { id: mapId } });
    const record = await store.fresh(mapId);
    if (record === null) throw new Error('the store does not list the map');
    expect(record).toMatchObject({
      fingerprint,
      irVersion: RUNNING.irVersion,
      mapFormat: REHEARSAL_FORMAT,
      index: { id: mapId, fingerprint, name: read.meta.title, provenance: { kind: 'user' } },
      editor: { check: { build: RUNNING.build, format: MAP_FORMAT_VERSION, refused: [] } },
    });
    expect(await listed(createInstalledMapStore(browserInstalledMapStorage(), { budget: null }))).toEqual(
      record,
    );
    expect(await listed(store)).toEqual(record);
    const registry = createMapSourceRegistry({
      shipped: async () => [],
      store: () => store,
      running: RUNNING,
    });
    const served = await registry.served(mapId);
    expect(served.rules).toBe(fingerprint);
    expect((await registry.find(mapId))?.stale).toBe(false);
    const fetchFile = served.fetch;

    // A start: the whole map with its sub-maps, then one sub-map's documents on their own.
    const { files, absent } = await readMapFiles(mapId, fetchFile, served.editorDocument);
    expect(absent).toEqual([]);
    expect(validateMap(files, NAMES)).toEqual(current);
    expect(await loadScriptDocument(mapId, fetchFile, SUB_MAP)).toEqual(read.subMaps.get(SUB_MAP)?.script);
    expect(await loadMapTexts(mapId, fetchFile, SUB_MAP)).toEqual(read.subMaps.get(SUB_MAP)?.texts);
    expect(await loadMapMeta(mapId, fetchFile)).toEqual(read.meta);
    expect(await loadTerrainMap(mapId, fetchFile, SUB_MAP)).toEqual(read.subMaps.get(SUB_MAP)?.terrain);

    // A room: the host's copy, and the documents a joining player is sent.
    const host = await loadVerifiedMapDocuments(mapId, fetchFile);
    if (host === null) throw new Error('the host reads no map');
    expect(roomCopyRefusal(host, NAMES)).toBeNull();
    const sent = rawVerifiedMapDocuments(host);
    for (const document of Object.values(sent))
      expect(versionEnvelope(JSON.stringify(document))?.format).toBe(MAP_FORMAT_VERSION);
    const joined = verifyMapDocuments(mapId, sent.map, sent.script, sent);
    expect(joined.fingerprint).toBe(host.fingerprint);
    expect(roomCopyRefusal(joined, NAMES)).toBeNull();

    // An export from the library, before any save: the map in this format.
    const early = await storedMapZip(store, record, NAMES);
    if (!(early instanceof Uint8Array)) throw new Error('the library wrote no zip');
    const earlyZip = await readMapZip(early);
    if (!earlyZip.ok) throw new Error(`the zip does not read: ${earlyZip.refusal}`);
    expect(
      validateMap({ copy: 'whole', ...storedMapOf(earlyZip.texts), assets: earlyZip.assets }, NAMES),
    ).toEqual(validateMap({ ...committed.files }, NAMES));

    // The editor: open, edit, save. The save writes every document, and the store keeps the older ones.
    const opened = await loadMapDocuments(mapId, NAMES, fetchFile, served.editorDocument);
    if (opened.map === null) throw new Error('the editor opens no map');
    expect(opened.map).toEqual(read);
    expect(opened.assets.size).toBe(read.meta.assets.length);
    const model = openMapModel(opened.map, opened.assets);
    const saver = createMapSaver({
      model,
      stored: true,
      content: ROWS,
      names: NAMES,
      connect: () => directLink(() => ({ store, fullOf: 'browser', versions: browserMapVersionStore() })),
      desktopPort: () => null,
      stamp: () => SAVED,
      revision: storeRevision,
      copyTitle: async () => null,
    });
    expect(await storedFormats()).toEqual([REHEARSAL_FORMAT]);
    model.setMeta({ ...model.meta, title: { pol: NEW_TITLE } }, ['texts']);
    expect(await saver.save()).toMatchObject({ saved: true, mapId });
    expect(await storedFormats()).toEqual([MAP_FORMAT_VERSION]);
    // The map as the older release stored it is kept, unlifted, as a version.
    const versions = browserMapVersionStore();
    const kept = (await versions.list(mapId)).find(
      (version) => version.kind === 'auto' && version.reason === 'beforeMigration',
    );
    expect(kept?.mapFormat).toBe(REHEARSAL_FORMAT);
    const keptZip = await readMapZip((await versions.read(mapId, kept?.name ?? '')) ?? new Uint8Array());
    expect(keptZip.ok && new Map(keptZip.texts)).toEqual(rehearsalTexts(committed.texts));
    const saved = await listed(store);
    expect(saved).toMatchObject({
      mapFormat: MAP_FORMAT_VERSION,
      fingerprint,
      index: { name: { pol: NEW_TITLE } },
    });
    expect(saved.suffixes).toContain(MAP_DOCUMENT_SUFFIXES.briefing);

    // A second save writes what changed; the map stays in one format.
    model.setMeta({ ...model.meta, title: { pol: `${NEW_TITLE} II` } }, ['texts']);
    expect(await saver.save()).toMatchObject({ saved: true });
    expect(await storedFormats()).toEqual([MAP_FORMAT_VERSION]);

    // Reopened by a build without the step, and exported from the open editor.
    const plain = createInstalledMapStore(browserInstalledMapStorage(), { budget: null });
    const stored = await listed(plain);
    const reopened = await loadMapDocuments(
      mapId,
      NAMES,
      plain.fetchFor(stored),
      holdsEditorDocument(stored),
    );
    expect(reopened.map?.meta.title).toEqual({ pol: `${NEW_TITLE} II` });
    expect(reopened.map?.subMaps).toEqual(read.subMaps);
    const written = await saver.exportZip();
    if (written.kind !== 'zip') throw new Error(`the editor wrote no zip (${written.kind})`);
    const zip = await readMapZip(written.zip);
    if (!zip.ok) throw new Error(`the zip does not read: ${zip.refusal}`);
    expect(
      validateMap({ copy: 'whole', ...storedMapOf(zip.texts), assets: zip.assets }, NAMES).map?.meta.title,
    ).toEqual({ pol: `${NEW_TITLE} II` });
  });

  it('stays as it is stored, and readable, when a save cannot keep it before moving it', async () => {
    await storeOlderMap();
    const store = storeOf(STEPS, async () => false);
    const record = await store.fresh(mapId);
    if (record === null) throw new Error('the store does not list the map');
    const opened = await loadMapDocuments(mapId, NAMES, store.fetchFor(record), holdsEditorDocument(record));
    if (opened.map === null) throw new Error('the editor opens no map');
    const model = openMapModel(opened.map, opened.assets);
    const saver = createMapSaver({
      model,
      stored: true,
      content: ROWS,
      names: NAMES,
      connect: () => directLink(() => ({ store, fullOf: 'browser', versions: browserMapVersionStore() })),
      desktopPort: () => null,
      stamp: () => SAVED,
      revision: storeRevision,
      copyTitle: async () => null,
    });
    model.setMeta({ ...model.meta, title: { pol: NEW_TITLE } }, ['texts']);
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'migrationNotKept' } });
    expect(await storedFormats()).toEqual([REHEARSAL_FORMAT]);
    const after = await listed(store);
    const { files } = await readMapFiles(mapId, store.fetchFor(after), holdsEditorDocument(after));
    expect(validateMap(files, NAMES, STEPS)).toEqual(current);
  });

  it('stays stored, listed and exportable as it is when its step throws', async () => {
    await storeOlderMap();
    const failing: FormatStep = {
      from: REHEARSAL_FORMAT,
      lift: () => {
        throw new TypeError('rules.map is not a function');
      },
    };
    const store = storeOf([failing]);
    const record = await listed(store);
    expect(record.fingerprint).toBe(STALE_FINGERPRINT);
    const { files } = await readMapFiles(mapId, store.fetchFor(record), holdsEditorDocument(record));
    expect(validateMap(files, NAMES, [failing])).toMatchObject({
      ok: false,
      stage: 'version',
      refusals: [{ reason: 'version.unliftable', params: { format: REHEARSAL_FORMAT } }],
    });
    const zip = await storedMapZip(store, record, NAMES);
    if (!(zip instanceof Uint8Array)) throw new Error('the library wrote no zip');
    const unzipped = await readMapZip(zip);
    expect(unzipped.ok && new Map(unzipped.texts)).toEqual(rehearsalTexts(committed.texts));
  });

  /** The committed map as a later format might hold it: every header in that format, and its
   *  documents changed by `reshape`, which a store of this build must keep whatever they are. */
  const NEWER = MAP_FORMAT_VERSION + 1;
  const RULES: MapFileSuffix = '.rules.json';
  const newerTexts = (reshape: (texts: Map<MapFileSuffix, string>) => void): Map<MapFileSuffix, string> => {
    const texts = new Map<MapFileSuffix, string>();
    for (const [suffix, text] of committed.texts) {
      const document = JSON.parse(text) as { header: object };
      texts.set(
        suffix,
        JSON.stringify({ ...document, header: { ...document.header, format: NEWER }, added: 1 }),
      );
    }
    reshape(texts);
    return texts;
  };

  it.each([
    ['in the documents of this format', () => undefined],
    [
      'with a document this format does not have',
      (texts: Map<MapFileSuffix, string>) => texts.set(RULES, '{"rules":[]}'),
    ],
    [
      'with a document under another name',
      (texts: Map<MapFileSuffix, string>) => {
        texts.set(RULES, texts.get(MAP_DOCUMENT_SUFFIXES.script) ?? '');
        texts.delete(MAP_DOCUMENT_SUFFIXES.script);
        texts.set('.sub-s1.rules.json', '{}');
      },
    ],
  ])(
    'made by a newer release %s is listed as that, kept whole and written as it is stored',
    async (_name, reshape) => {
      const texts = newerTexts(reshape);
      const files = new Map(committed.assets);
      for (const [suffix, text] of texts) files.set(suffix, encoder.encode(text));
      await browserInstalledMapStorage().commit([], [{ record: olderRecord(files, NEWER), files }], {
        drop: [],
      });
      const store = storeOf();
      const { maps, unreadable } = await store.inventory();
      expect(unreadable).toEqual([]);
      const [record] = maps;
      if (record === undefined) throw new Error('the store does not list the map');
      expect([...record.suffixes].sort()).toEqual([...files.keys()].sort());
      const registry = createMapSourceRegistry({
        shipped: async () => [],
        store: () => store,
        running: RUNNING,
      });
      expect((await registry.find(mapId))?.refused).toEqual({ kind: 'newer', release: '0.8.0' });
      expect(
        validateMap(
          (await readMapFiles(mapId, store.fetchFor(record), holdsEditorDocument(record))).files,
          NAMES,
        ),
      ).toMatchObject({
        stage: 'version',
        refusals: [{ reason: 'version.newer', params: { format: NEWER } }],
      });
      const served = await store.servedFiles(record);
      for (const [suffix, text] of texts) expect(decoder.decode(served.get(suffix)), suffix).toBe(text);
      const zip = await storedMapZip(store, record, NAMES);
      if (!(zip instanceof Uint8Array)) throw new Error('the library wrote no zip');
      // The zip is read by its entries: this build's reader of a map's zip passes a later format's
      // documents over, and the file must hold them all the same.
      const names = Object.keys(unzipSync(zip)).sort();
      expect(names).toEqual([...files.keys()].map((suffix) => `${mapId}${suffix}`).sort());
    },
  );
});
