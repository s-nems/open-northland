import { mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MapSource } from '@open-northland/content/map-source/index';
import * as sources from '@open-northland/content/map-source/index';
import { MapStorageFullError } from '@open-northland/content/map-source/installed';
import { desktopInstalledMapStorage } from '@open-northland/content/map-source/storage';
import { createInstalledMapStore, type InstalledMapStorage } from '@open-northland/content/map-source/store';
import type { SubMapId } from '@open-northland/data';
import { markKey } from '@open-northland/editor/check';
import { commitDocumentEdit, createHistory } from '@open-northland/editor/history';
import {
  decodedTerrainOf,
  type EditorDocument,
  type MapModel,
  type MapScopeModel,
  movedTerrain,
  openMapModel,
  resizeFrame,
} from '@open-northland/editor/model';
import {
  EDITOR_DOCUMENT_SUFFIX,
  type MapContentNames,
  type MapFileSuffix,
  type MetaDocument,
  mapRulesFingerprint,
  mapStageRefusals,
  storedMapOf,
  subMapDocumentSuffix,
  validateMap,
} from '@open-northland/map-format';
import { readMapZip } from '@open-northland/map-import/map-zip';
import { desktopMapStoreOver } from '@open-northland/platform/desktop-bridge';
import { IDBDatabase, IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShellMapStores } from '../../../desktop/src/maps/combined.js';
import { type MapDisk, nodeMapDisk } from '../../../desktop/src/maps/disk.js';
import { serveMapPort } from '../../../desktop/src/maps/port.js';
import { CONTENT_NAMES, SUB_MAP, subMapDocuments } from '../../../editor/test/fixtures/map.js';
import { PEOPLE_TABLE } from '../../../editor/test/fixtures/people.js';
import type { ZipExport } from '../../src/map-file/refusal.js';
import { copyTitle } from '../../src/save/copy-name.js';
import { openMapForEditing } from '../../src/save/open.js';
import type { SaveStore } from '../../src/save/serve.js';
import { browserMapVersionStore } from '../../src/versions/browser.js';
import { desktopMapVersionStore } from '../../src/versions/desktop.js';
import { libraryClientOver } from '../library/support.js';
import {
  COPY_ID,
  copiedModel,
  directLink,
  MADE,
  PACK,
  SAVED,
  saverOf,
  storedKey,
  storedMap,
  storeRevision,
  watchedStorage,
} from './support.js';

const STROKE = { name: { key: 'heightStroke', params: {} }, stage: 'terrain' } as const;
const SUB_MAP_STEP = { name: { key: 'rules.steps.addSubMap', params: {} }, stage: 'rules' } as const;
const ADDED: SubMapId = 's2';
const OTHER_ID = '1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
/** The elevation node `raise` sets. */
const RAISED_NODE = 4;
const RAISED_HEIGHT = 77;
const UNOPENED = 'The database cannot open';
/** An intended mark whose warning still fires, and one whose warning a fix took away. */
const KEPT = { check: 'rules.unusedGroup', target: { kind: 'map' } } as const;
const STALE = { check: 'rules.unusedGroup', target: { kind: 'id', id: 'gp9' } } as const;

function raise(model: MapModel, height: number) {
  const edit = model.editTerrain(null);
  edit.set('elevation', RAISED_NODE, height);
  return edit.finish(STROKE);
}

/** IndexedDB whose every open throws while `shut`, as a browser that keeps no site data refuses it. */
class ShutIndexedDb extends IDBFactory {
  shut = false;
  override open(name: string, version?: number): IDBOpenDBRequest {
    if (this.shut) throw new DOMException(UNOPENED, 'InvalidStateError');
    return super.open(name, version);
  }
}

const retitle = (model: MapModel, title: string): void =>
  model.setMeta({ ...model.meta, title: { pol: title } }, ['texts']);

/** What a zip of the open map holds: its documents' files, and the map they read as. */
async function unzipped(written: ZipExport) {
  if (written.kind !== 'zip') throw new Error(`no zip was written (${written.kind})`);
  const { zip } = written;
  const read = await readMapZip(zip);
  if (!read.ok) throw new Error(`the zip does not read: ${read.refusal}`);
  const map = validateMap(
    { copy: 'whole', ...storedMapOf(read.texts), assets: read.assets },
    CONTENT_NAMES,
  ).map;
  if (map === null) throw new Error('the zip holds no map');
  const encoder = new TextEncoder();
  const files = new Map<MapFileSuffix, Uint8Array>(
    [...read.texts].map(([suffix, text]) => [suffix, encoder.encode(text)]),
  );
  return { mapId: read.mapId, map, files, assets: read.assets };
}

/** The files of the stored map that are documents. */
const storedDocuments = (files: ReadonlyMap<MapFileSuffix, Uint8Array>) =>
  new Map([...files].filter(([suffix]) => !suffix.startsWith('.asset-')));

describe('saving the open map into the web library', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stores a copy as an editor map of its own, then writes only the documents that changed', async () => {
    const { storage, commits, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    expect([saver.status, saver.stored, saver.unsaved, saver.savedAt]).toEqual(['saved', false, false, null]);

    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect([saver.status, saver.stored, saver.savedAt]).toEqual(['saved', true, SAVED.at]);
    const [record] = await createInstalledMapStore(storage, { budget: null }).list();
    expect(record).toMatchObject({
      source: 'editor',
      mapId: COPY_ID,
      entryId: COPY_ID,
      index: { id: COPY_ID, provenance: { kind: 'user' }, name: { pol: 'Dolina' } },
    });
    const first = await storedMap(storage, COPY_ID);
    expect(first.meta.identity).toEqual({ revision: 1, created: MADE, saved: SAVED });
    expect(first.meta.checkedAgainst).toEqual({ pack: PACK });
    expect([...first.files.keys()].sort()).toEqual([...(record?.suffixes ?? [])].sort());
    expect(record?.size).toBe([...first.files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0));

    raise(model, 77);
    retitle(model, 'Wąwóz');
    expect(saver.status).toBe('unsaved');
    await saver.save();
    expect(commits.at(-1)?.sort()).toEqual(['.meta.json', '.terrain.json']);
    // The library dates the map by its last save.
    const [again] = await createInstalledMapStore(storage, { budget: null }).list();
    expect(again?.installedAt).toBeGreaterThan(record?.installedAt ?? Number.POSITIVE_INFINITY);
    const second = await storedMap(storage, COPY_ID);
    expect(second.meta.title).toEqual({ pol: 'Wąwóz' });
    expect(second.meta.identity.revision).toBe(2);
    expect(second.files.get('.script.json')).toEqual(first.files.get('.script.json'));
  });

  it('has each save, the first of a map too, wait until the device holds it', async () => {
    const { open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    const begun = vi.spyOn(IDBDatabase.prototype, 'transaction');
    await saver.save();
    raise(model, RAISED_HEIGHT);
    await saver.save();
    const writes = begun.mock.calls.filter(([, mode]) => mode === 'readwrite');
    expect(writes.map(([, , options]) => options?.durability)).toEqual(['strict', 'strict']);
  });

  it('stores only the intended marks the check keeps, and leaves the open map its marks', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    model.setEditor({ ...model.editor, intended: [KEPT, STALE] }, []);
    const saver = saverOf(model, false, () => directLink(open), {
      keptMarks: (intended) => intended.filter((mark) => markKey(mark) === markKey(KEPT)),
    });
    await saver.save();
    expect([(await storedMap(storage, COPY_ID)).editor?.intended, model.editor.intended]).toEqual([
      [KEPT],
      [KEPT, STALE],
    ]);
  });

  it("writes a mark a save dropped back once its warning fires again, though no edit touched the editor's document", async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    model.setEditor({ ...model.editor, intended: [KEPT, STALE] }, []);
    let firing: EditorDocument['intended'] = [KEPT];
    const saver = saverOf(model, false, () => directLink(open), {
      keptMarks: (intended) =>
        intended.filter((mark) => firing.some((each) => markKey(each) === markKey(mark))),
    });
    await saver.save();
    // The fix of the stale mark's warning undone: it fires again, and an edit elsewhere is saved.
    firing = [KEPT, STALE];
    raise(model, 77);
    await saver.save();
    expect((await storedMap(storage, COPY_ID)).editor?.intended).toEqual([KEPT, STALE]);
  });

  it("replaces at the first save an editor's document the store holds and the open map dropped", async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const first = saverOf(model, false, () => directLink(open));
    await first.save();
    first.dispose();
    // Opened again with the stored document dropped: the open map holds one of its own.
    model.setEditor({ ...model.editor, intended: [KEPT] }, []);
    const saver = saverOf(model, true, () => directLink(open));
    raise(model, RAISED_HEIGHT);
    await saver.save();
    expect((await storedMap(storage, COPY_ID)).editor?.intended).toEqual([KEPT]);
  });

  it('stores a terrain a resize put in place whole, at its new size', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    const { terrain } = model.main;
    const frame = resizeFrame(terrain, { width: 61, height: 60, anchor: 'se' });
    model.replaceTerrain(null, movedTerrain(terrain, frame), STROKE, {
      columns: frame.west,
      rows: frame.north,
    });
    await saver.save();
    const stored = await storedMap(storage, COPY_ID);
    expect([stored.map.main.terrain.width, stored.map.main.terrain.height]).toEqual([61, 60]);
    expect(stored.map.main.terrain.elevation).toEqual(model.main.terrain.lanes.elevation);
  });

  it('saves the edits made during a save after it, and answers a save asked for twice with one', async () => {
    const { storage, commits, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    raise(model, 77);
    const first = saver.save();
    expect(saver.save()).toBe(first);
    retitle(model, 'Wąwóz');
    const second = saver.save();
    expect(second).not.toBe(first);
    expect(saver.save()).toBe(second);

    expect(await first).toMatchObject({ saved: true, mapId: COPY_ID });
    expect([saver.status, saver.unsaved]).toEqual(['saving', true]);
    expect(await second).toMatchObject({ saved: true, mapId: COPY_ID });
    expect([saver.status, saver.unsaved]).toEqual(['saved', false]);
    expect(commits).toHaveLength(3);
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Wąwóz' });
  });

  it('makes a copy asked for during a plain save after it, never answering it with the plain one', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    const plain = saver.save();
    const copy = saver.saveCopy({ id: OTHER_ID, made: SAVED, pack: PACK });
    expect(await plain).toMatchObject({ saved: true, mapId: COPY_ID });
    expect(await copy).toMatchObject({ saved: true, mapId: OTHER_ID });
    expect((await storedMap(storage, OTHER_ID)).meta.header.map).toBe(OTHER_ID);
  });

  /** Copy names against the game's own map, which the copy was made of, and the library's maps. */
  const listedNames = (storage: InstalledMapStorage) => async (title: MetaDocument['title']) =>
    copyTitle(title, [
      { pol: 'Dolina' },
      ...(await createInstalledMapStore(storage, { budget: null }).list()).flatMap(
        (record) => record.index.name ?? [],
      ),
    ]);

  it("names a game map's copy at its first save, and a new map saved from it with the next number", async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open), { copyTitle: listedNames(storage) });
    expect(await saver.save()).toEqual({ saved: true, mapId: COPY_ID, title: { pol: 'Dolina (kopia)' } });
    expect(model.meta.title).toEqual({ pol: 'Dolina (kopia)' });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Dolina (kopia)' });
    retitle(model, 'Dolina (kopia)');
    await saver.save();
    expect(model.meta.title).toEqual({ pol: 'Dolina (kopia)' });

    // „Zapisz jako nową mapę” of the stored map, whose title the library lists.
    expect(await saver.saveCopy({ id: OTHER_ID, made: SAVED, pack: PACK })).toMatchObject({
      title: { pol: 'Dolina (kopia 2)' },
    });
    expect((await storedMap(storage, OTHER_ID)).meta.title).toEqual({ pol: 'Dolina (kopia 2)' });
    expect(model.meta.title).toEqual({ pol: 'Dolina (kopia)' });
  });

  it('keeps the name the author gave a copy before its first save, without a step of its own', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const history = createHistory();
    const saver = saverOf(model, false, () => directLink(open), { history, copyTitle: listedNames(storage) });
    commitDocumentEdit(model, history, {
      stage: 'texts',
      subMap: null,
      step: { key: 'texts.steps.mapName', params: {} },
      swaps: [
        {
          document: 'meta',
          base: model.meta,
          next: { ...model.meta, title: { pol: 'Moja dolina' } },
          parts: ['texts'],
        },
      ],
    });
    expect(await saver.save()).toMatchObject({ saved: true, title: { pol: 'Moja dolina' } });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Moja dolina' });
    history.undo();
    expect([model.meta.title, history.nextUndo]).toEqual([{ pol: 'Dolina' }, null]);
  });

  it('keeps the name the author gives a copy while its first save reads the listed titles', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open), {
      async copyTitle(title) {
        // The author renames the map while the lists are read for the name it was opened with.
        if (title.pol !== 'Moja') retitle(model, 'Moja');
        return title.pol === 'Moja' ? null : { pol: `${title.pol} (kopia)` };
      },
    });
    expect(await saver.save()).toMatchObject({ saved: true, title: { pol: 'Moja' } });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Moja' });
  });

  it('writes nothing and keeps the revision for an edit undone before the save', async () => {
    const { storage, commits, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    raise(model, 77)?.revert();
    expect(saver.unsaved).toBe(true);

    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect(commits).toHaveLength(1);
    expect(saver.status).toBe('saved');
    expect((await storedMap(storage, COPY_ID)).meta.identity.revision).toBe(1);
  });

  it("writes a sub-map's document and a new picture back, and the picture only once", async () => {
    const { storage, commits, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    const scope = model.subMaps.get(SUB_MAP);
    if (scope === undefined) throw new Error('the fixture has a sub-map');
    model.setDocument(SUB_MAP, 'texts', { ...scope.texts, texts: { t1: { pol: 'W jaskini' } } }, ['texts']);
    const id = model.assetFiles.put({ type: 'image/png', bytes: PNG });
    const picture = { id, type: 'image/png', bytes: PNG.byteLength, width: 1, height: 1 } as const;
    model.setMeta({ ...model.meta, assets: [picture] }, ['texts']);
    await saver.save();

    const suffix = `.asset-${id}.png`;
    expect(commits.at(-1)?.sort()).toEqual([suffix, '.meta.json', `.sub-${SUB_MAP}.texts.json`].sort());
    const { files } = await storedMap(storage, COPY_ID);
    expect(files.get(suffix as MapFileSuffix)).toEqual(PNG);
    expect(new TextDecoder().decode(files.get(`.sub-${SUB_MAP}.texts.json`))).toContain('W jaskini');
    retitle(model, 'Wąwóz');
    await saver.save();
    expect(commits.at(-1)).toEqual(['.meta.json']);
  });

  it('stores a sub-map added with its four files and drops the files of one taken off', async () => {
    const { storage, commits, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    const { meta } = model;
    const listed = { ...meta, subMaps: [...meta.subMaps, { id: ADDED, title: { pol: 'Wieża' } }] };
    model.addSubMap(listed, subMapDocuments(ADDED, COPY_ID), SUB_MAP_STEP);
    await saver.save();
    const added = ['.terrain.json', '.script.json', '.texts.json', '.briefing.json'].map(
      (suffix) => `.sub-${ADDED}${suffix}`,
    );
    expect(commits.at(-1)?.sort()).toEqual([...added, '.meta.json'].sort());
    expect([...(await storedMap(storage, COPY_ID)).map.subMaps.keys()]).toEqual([SUB_MAP, ADDED]);

    const taken = model.removeSubMap(
      { ...model.meta, subMaps: listed.subMaps.slice(1) },
      SUB_MAP,
      SUB_MAP_STEP,
    );
    await saver.save();
    const stored = await storedMap(storage, COPY_ID);
    expect([...stored.map.subMaps.keys()]).toEqual([ADDED]);
    expect([...stored.files.keys()].some((suffix) => suffix.startsWith(`.sub-${SUB_MAP}.`))).toBe(false);

    taken.revert();
    await saver.save();
    expect([...(await storedMap(storage, COPY_ID)).map.subMaps.keys()]).toEqual([SUB_MAP, ADDED]);
  });

  it('posts no picture a stored map opened with, which the library holds', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const id = model.assetFiles.put({ type: 'image/png', bytes: PNG });
    const picture = { id, type: 'image/png', bytes: PNG.byteLength, width: 1, height: 1 } as const;
    model.setMeta({ ...model.meta, assets: [picture] }, ['texts']);
    await saverOf(model, false, () => directLink(open)).save();
    const suffix = `.asset-${id}.png` as MapFileSuffix;
    const stored = await storedMap(storage, COPY_ID);
    const bytes = stored.files.get(suffix);
    if (bytes === undefined) throw new Error('the library holds the picture');
    const reopened = openMapModel(stored.map, new Map([[id, { type: 'image/png', bytes }]]));

    const posted: number[] = [];
    const saver = saverOf(reopened, true, () => {
      const link = directLink(open);
      return {
        ...link,
        post(request, transfer) {
          if (request.kind === 'save') posted.push(request.assets.size);
          link.post(request, transfer);
        },
      };
    });
    retitle(reopened, 'Wąwóz');
    expect((await saver.save()).saved).toBe(true);
    expect(posted).toEqual([0]);
    expect((await storedMap(storage, COPY_ID)).files.get(suffix)).toEqual(PNG);
  });

  it('stores a map of the editor past the web budget of downloads, which it neither fills nor empties', async () => {
    const { storage } = watchedStorage();
    const tiny = 100;
    const model = copiedModel();
    const saver = saverOf(model, false, () =>
      directLink(() => ({
        store: createInstalledMapStore(storage, { budget: tiny }),
        fullOf: 'browser',
        versions: browserMapVersionStore(),
      })),
    );
    raise(model, 77);
    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    const [record] = await createInstalledMapStore(storage, { budget: null }).list();
    expect(record?.size).toBeGreaterThan(tiny);
    expect(record?.editor).toMatchObject({
      width: model.main.terrain.width,
      height: model.main.terrain.height,
      copyOf: model.meta.origin.copyOf?.map,
      binnedAt: null,
      check: { refused: [] },
    });
  });

  it('names a browser out of room, keeps the stored map as it was and writes the same changes on the next save', async () => {
    const { storage, commits, refuseOnce, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    const before = await storedMap(storage, COPY_ID);
    raise(model, 77);

    refuseOnce(new MapStorageFullError({ cause: new Error('quota') }));
    expect(await saver.save()).toEqual({
      saved: false,
      failure: { kind: 'full', where: 'browser', needs: expect.any(Number) },
    });
    expect([saver.status, saver.unsaved, saver.failure?.kind, saver.savedAt]).toEqual([
      'failed',
      true,
      'full',
      SAVED.at,
    ]);
    expect((await storedMap(storage, COPY_ID)).files).toEqual(before.files);
    retitle(model, 'Wąwóz');
    expect(saver.status).toBe('failed');

    expect((await saver.save()).saved).toBe(true);
    expect([saver.status, saver.failure]).toEqual(['saved', null]);
    expect(commits.at(-1)?.sort()).toEqual(['.meta.json', '.terrain.json']);
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Wąwóz' });
  });

  it('refuses the first save of a copy whose id another window stored meanwhile, and leaves that map', async () => {
    const { storage, open } = watchedStorage();
    const mine = copiedModel();
    retitle(mine, 'Moja');
    const theirs = saverOf(copiedModel(), false, () => directLink(open));
    expect(await theirs.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    const before = await storedMap(storage, COPY_ID);
    expect(await saverOf(mine, false, () => directLink(open)).save()).toEqual({
      saved: false,
      failure: { kind: 'changed' },
    });
    expect((await storedMap(storage, COPY_ID)).files).toEqual(before.files);
  });

  it('says what else went wrong in the store and stays ready for the next save', async () => {
    const { refuseOnce, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    refuseOnce(new Error('the disk is on fire'));
    expect(await saver.save()).toEqual({
      saved: false,
      failure: { kind: 'failed', message: 'the disk is on fire' },
    });
    expect((await saver.save()).saved).toBe(true);
  });

  it('fails a save while the library cannot open, keeps the map as open, and stores it once the library opens', async () => {
    const indexedDb = new ShutIndexedDb();
    vi.stubGlobal('indexedDB', indexedDb);
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    raise(model, RAISED_HEIGHT);
    indexedDb.shut = true;
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'failed', message: UNOPENED } });
    expect([saver.status, saver.stored, saver.unsaved, saver.savedAt]).toEqual(['failed', false, true, null]);
    const held = await unzipped(await saver.exportZip());
    expect(held.map.main.terrain.elevation[RAISED_NODE]).toBe(RAISED_HEIGHT);

    indexedDb.shut = false;
    expect(await createInstalledMapStore(storage, { budget: null }).list()).toEqual([]);
    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect([saver.status, saver.stored, saver.failure]).toEqual(['saved', true, null]);
    const stored = await storedMap(storage, COPY_ID);
    expect(stored.map.main.terrain.elevation[RAISED_NODE]).toBe(RAISED_HEIGHT);
  });

  it('never writes over a map somebody else saved since, and saves its own as a second map', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    // The same map opened from the library in another window, which saves first.
    const elsewhere = openMapModel((await storedMap(storage, COPY_ID)).map);
    const other = saverOf(elsewhere, true, () => directLink(open));
    retitle(elsewhere, 'Cudza');
    expect((await other.save()).saved).toBe(true);

    retitle(model, 'Moja');
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'changed' } });
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'changed' } });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Cudza' });
    expect(saver.unsaved).toBe(true);

    expect(await saver.saveCopy({ id: OTHER_ID, made: SAVED, pack: PACK })).toMatchObject({
      saved: true,
      mapId: OTHER_ID,
    });
    const copy = await storedMap(storage, OTHER_ID);
    expect(copy.meta).toMatchObject({
      title: { pol: 'Moja' },
      identity: { revision: 1 },
      origin: { kind: 'editor', copyOf: { map: COPY_ID, revision: model.meta.identity.revision } },
    });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Cudza' });
    // The open map is still the one that was refused.
    expect([saver.status, saver.unsaved]).toEqual(['failed', true]);
  });

  it('opens a map holding renamed names with the names they have now, and saves it whole so', async () => {
    const { storage, commits, open } = watchedStorage();
    await saverOf(copiedModel(), false, () => directLink(open)).save();
    // The pack renamed the tribe and the trade, and merged one object into another the map also holds.
    const now = (name: string) => (name === 'viking' ? 'norse' : name === 'carrier' ? 'porter' : name);
    const renamed: MapContentNames = {
      ...CONTENT_NAMES,
      tribes: ['norse'],
      jobs: ['porter'],
      people: {
        ...PEOPLE_TABLE,
        jobs: PEOPLE_TABLE.jobs.map((row) => ({
          ...row,
          job: now(row.job),
          profession: now(row.profession),
        })),
        classes: PEOPLE_TABLE.classes.map((row) => ({ ...row, tribe: now(row.tribe) })),
        peoples: PEOPLE_TABLE.peoples.map(({ tribe, offers }) => ({
          tribe: now(tribe),
          offers: offers.map(now),
        })),
      },
      bodies: ['porter'],
      landscape: ['tree 01', 'wall 01'],
      aliases: {
        tribes: { viking: 'norse' },
        jobs: { carrier: 'porter' },
        landscape: { 'stone 01': 'tree 01' },
      },
    };
    const current = { ...renamed, aliases: {} };
    const texts = async () => {
      const { files } = await storage.readMap(COPY_ID);
      const decoder = new TextDecoder();
      return new Map(
        [...files].flatMap(([suffix, bytes]) =>
          suffix.startsWith('.asset-') ? [] : [[suffix, decoder.decode(bytes)] as const],
        ),
      );
    };
    const opened = validateMap({ copy: 'whole', ...storedMapOf(await texts()), assets: null }, renamed).map;
    if (opened === null) throw new Error('the stored map does not open');
    // The panels look every name up as the pack spells it now, and find it.
    expect(mapStageRefusals(opened, null, current)).toEqual([]);
    expect(opened.main.script.seats.map((seat) => seat.tribe)).toEqual(['norse', 'norse']);
    expect(opened.main.terrain.objects.names).toEqual(['tree 01', 'wall 01']);

    const model = openMapModel(opened);
    const saver = saverOf(model, true, () => directLink(open), { names: renamed });
    retitle(model, 'Fiord');
    expect(await saver.save()).toMatchObject({ saved: true });
    expect(commits.at(-1)).toEqual(expect.arrayContaining(['.script.json', '.terrain.json']));
    const saved = await texts();
    expect(saved.get('.script.json')).not.toContain('"viking"');
    expect(saved.get('.terrain.json')).not.toContain('"stone 01"');
    expect(validateMap({ copy: 'whole', ...storedMapOf(saved), assets: null }, current).ok).toBe(true);
  });

  it('refuses a map opened from the library that was saved elsewhere before its first save here', async () => {
    const { storage, open } = watchedStorage();
    const first = saverOf(copiedModel(), false, () => directLink(open));
    await first.save();
    const stale = openMapModel((await storedMap(storage, COPY_ID)).map);
    const elsewhere = openMapModel((await storedMap(storage, COPY_ID)).map);
    const other = saverOf(elsewhere, true, () => directLink(open));
    retitle(elsewhere, 'Cudza');
    await other.save();

    const saver = saverOf(stale, true, () => directLink(open));
    retitle(stale, 'Moja');
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'changed' } });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Cudza' });
  });

  it('refuses a map opened from the library that was removed since, and saves it as a new one', async () => {
    const { storage, open } = watchedStorage();
    await saverOf(copiedModel(), false, () => directLink(open)).save();
    const stale = openMapModel((await storedMap(storage, COPY_ID)).map);
    const library = createInstalledMapStore(storage, { budget: null });
    await library.remove(COPY_ID);

    const saver = saverOf(stale, true, () => directLink(open));
    retitle(stale, 'Moja');
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'removed' } });
    expect(await library.list()).toEqual([]);
    expect(await saver.saveCopy({ id: OTHER_ID, made: SAVED, pack: PACK })).toMatchObject({
      saved: true,
      mapId: OTHER_ID,
    });
    expect((await library.list()).map((record) => record.mapId)).toEqual([OTHER_ID]);
  });

  it('says the map was removed when it leaves the library between two saves of this window', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    await createInstalledMapStore(storage, { budget: null }).remove(COPY_ID);
    retitle(model, 'Moja');
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'removed' } });
  });

  it('says a map another window moved into the bin is there, writes nothing over it, and saves once it is back', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    const library = createInstalledMapStore(storage, { budget: null });
    const [stored] = await library.list();
    if (stored?.editor === undefined) throw new Error('the copy is not an editor map');
    const binned = { ...stored, revision: storeRevision(), editor: { ...stored.editor, binnedAt: 1 } };
    await library.update(binned, new Map(), stored.revision);
    retitle(model, 'Moja');
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'binned' } });
    expect(await library.list()).toEqual([binned]);
    // Another window takes it out of the bin: the next save goes through, the edit with it.
    const restored = { ...binned, revision: storeRevision(), editor: { ...binned.editor, binnedAt: null } };
    await library.update(restored, new Map(), binned.revision);
    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect([saver.status, saver.failure]).toEqual(['saved', null]);
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Moja' });
  });

  it('takes a map out of the bin with the edits made since when asked, and never on a plain save', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    const library = createInstalledMapStore(storage, { budget: null });
    const [stored] = await library.list();
    if (stored?.editor === undefined) throw new Error('the copy is not an editor map');
    await library.update(
      { ...stored, revision: storeRevision(), editor: { ...stored.editor, binnedAt: 1 } },
      new Map(),
      stored.revision,
    );
    retitle(model, 'Z kosza');
    expect((await saver.save()).saved).toBe(false);
    expect(await saver.restoreAndSave()).toMatchObject({ saved: true, mapId: COPY_ID });
    const [back] = await library.list();
    expect(back?.editor?.binnedAt).toBeNull();
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Z kosza' });
  });

  it('takes a map out of the bin when asked though no edit is left to write', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const history = createHistory();
    const saver = saverOf(model, false, () => directLink(open), { history });
    await saver.save();
    const library = createInstalledMapStore(storage, { budget: null });
    const [stored] = await library.list();
    if (stored?.editor === undefined) throw new Error('the copy is not an editor map');
    await library.update(
      { ...stored, revision: storeRevision(), editor: { ...stored.editor, binnedAt: 1 } },
      new Map(),
      stored.revision,
    );
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'binned' } });
    expect(await saver.restoreAndSave()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect((await library.list())[0]?.editor?.binnedAt).toBeNull();
    // The page knows its own write: the next save goes over it.
    retitle(model, 'Z kosza');
    expect(await saver.save()).toMatchObject({ saved: true });
  });

  it('never calls a map saved that the library lost, though the save has nothing to write', async () => {
    const { storage, open } = watchedStorage();
    const saver = saverOf(copiedModel(), false, () => directLink(open));
    await saver.save();
    await createInstalledMapStore(storage, { budget: null }).remove(COPY_ID);
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'removed' } });
  });

  it('saves a map another window binned, or binned and restored, since this window opened it', async () => {
    const { storage, open } = watchedStorage();
    await saverOf(copiedModel(), false, () => directLink(open)).save();
    const library = createInstalledMapStore(storage, { budget: null });
    const reopen = async (title: string) => {
      const [opened] = await library.list();
      if (opened?.editor === undefined) throw new Error('the copy is not an editor map');
      const model = openMapModel((await storedMap(storage, COPY_ID)).map);
      const saver = saverOf(model, true, () => directLink(open), {
        storeRevision: opened.revision,
        storeKey: await storedKey(storage, COPY_ID),
      });
      const binned = { ...opened, revision: storeRevision(), editor: { ...opened.editor, binnedAt: 1 } };
      await library.update(binned, new Map(), opened.revision);
      retitle(model, title);
      return { saver, binned };
    };
    const { saver: restoring } = await reopen('Z kosza');
    expect(await restoring.restoreAndSave()).toMatchObject({ saved: true, mapId: COPY_ID });
    const { saver, binned } = await reopen('Wróciła');
    const restored = { ...binned, revision: storeRevision(), editor: { ...binned.editor, binnedAt: null } };
    await library.update(restored, new Map(), binned.revision);
    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Wróciła' });
  });

  it('saves a map whose store revision moved without its documents, by the key its real open read', async () => {
    const { storage, open } = watchedStorage();
    await saverOf(copiedModel(), false, () => directLink(open)).save();
    const library = createInstalledMapStore(storage, { budget: null });
    const [record] = await library.list();
    if (record === undefined) throw new Error('the copy is not stored');
    expect(record.suffixes).toEqual(
      expect.arrayContaining([subMapDocumentSuffix(SUB_MAP, 'terrain'), EDITOR_DOCUMENT_SUFFIX]),
    );
    const ref = {
      entryId: record.entryId,
      fingerprint: record.fingerprint,
      irVersion: 0,
      revision: record.revision,
    };
    vi.spyOn(sources, 'findMapSource').mockResolvedValue({
      editor: true,
      entry: {},
      local: ref,
    } as MapSource);
    const worker = libraryClientOver(open);
    const opened = await openMapForEditing(
      COPY_ID,
      CONTENT_NAMES,
      () => null,
      (id) => worker.load(id),
    );
    if (opened.model === null) throw new Error(opened.why);
    expect(opened.model.subMaps.has(SUB_MAP)).toBe(true);
    const saver = saverOf(opened.model, true, () => directLink(open), {
      storeRevision: opened.storeRevision ?? null,
      storeKey: opened.storeKey ?? null,
    });
    // A rename of its folder or a trip into the bin and back gives the record another revision only.
    await library.update({ ...record, revision: storeRevision() }, new Map(), record.revision);
    retitle(opened.model, 'Przeniesiona');
    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Przeniesiona' });
  });

  it('refuses a map somebody else wrote since it went into the bin and back', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    // Another window opens the stored map and saves it.
    const other = openMapModel((await storedMap(storage, COPY_ID)).map);
    const elsewhere = saverOf(other, true, () => directLink(open));
    retitle(other, 'Cudza');
    expect((await elsewhere.save()).saved).toBe(true);
    retitle(model, 'Moja');
    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'changed' } });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Cudza' });
  });

  it('fails the save a dead worker held and saves through a new one, the map as it then stands', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const links: ReturnType<typeof directLink>[] = [];
    const saver = saverOf(model, false, () => {
      const link = directLink(open);
      links.push(link);
      return link;
    });
    await saver.save();
    raise(model, 77);
    links[0]?.hang();
    const lost = saver.save();
    links[0]?.die('out of memory');
    expect(await lost).toEqual({ saved: false, failure: { kind: 'failed', message: 'out of memory' } });
    expect(saver.status).toBe('failed');

    retitle(model, 'Wąwóz');
    expect((await saver.save()).saved).toBe(true);
    expect(links).toHaveLength(2);
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Wąwóz' });
  });

  it('starts another worker when the first could not take the map', async () => {
    const { storage, open } = watchedStorage();
    let refused = false;
    const connect = () => {
      const link = directLink(open);
      if (refused) return link;
      refused = true;
      return {
        ...link,
        post: () => {
          throw new DOMException('Data cannot be cloned, out of memory.', 'DataCloneError');
        },
      };
    };
    const saver = saverOf(copiedModel(), false, connect);
    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Dolina' });
  });

  /** A saver whose workers die on demand: `lose` lets the current one write, drops its answer and
   *  kills it once the store took the write. */
  function dyingSaver(model: MapModel, stored: boolean) {
    const watched = watchedStorage();
    const links: ReturnType<typeof directLink>[] = [];
    const saver = saverOf(model, stored, () => {
      const link = directLink(watched.open);
      links.push(link);
      return link;
    });
    const lose = async (): Promise<void> => {
      const link = links.at(-1);
      const before = watched.commits.length;
      link?.mute();
      const lost = saver.save();
      await vi.waitFor(() => expect(watched.commits).toHaveLength(before + 1));
      link?.die('killed');
      expect((await lost).saved).toBe(false);
    };
    return { ...watched, saver, links, lose };
  }

  it('knows its own write after a worker died before answering it, and saves on over it', async () => {
    const model = copiedModel();
    const { storage, saver, links, lose } = dyingSaver(model, false);
    await saver.save();
    retitle(model, 'Wąwóz');
    await lose();
    expect((await storedMap(storage, COPY_ID)).meta.identity.revision).toBe(2);

    raise(model, 77);
    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect(links).toHaveLength(2);
    const stored = await storedMap(storage, COPY_ID);
    expect([stored.meta.identity.revision, stored.meta.title]).toEqual([3, { pol: 'Wąwóz' }]);
    expect([saver.status, saver.unsaved]).toEqual(['saved', false]);
  });

  it('knows a first save the store took from a worker that died before answering it', async () => {
    const model = copiedModel();
    const { storage, saver, lose } = dyingSaver(model, false);
    await lose();
    expect([saver.stored, saver.status]).toEqual([false, 'failed']);

    retitle(model, 'Wąwóz');
    expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
    expect([saver.stored, saver.status]).toEqual([true, 'saved']);
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Wąwóz' });
  });

  it('still refuses a write by somebody else after a worker died before answering', async () => {
    const model = copiedModel();
    const { storage, open, saver, lose } = dyingSaver(model, false);
    await saver.save();
    retitle(model, 'Wąwóz');
    await lose();
    const elsewhere = openMapModel((await storedMap(storage, COPY_ID)).map);
    const other = saverOf(elsewhere, true, () => directLink(open));
    retitle(elsewhere, 'Cudza');
    expect((await other.save()).saved).toBe(true);

    expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'changed' } });
    expect((await storedMap(storage, COPY_ID)).meta.title).toEqual({ pol: 'Cudza' });
  });

  it('counts typing a field has not committed as unsaved, and tells its listeners both ways', async () => {
    const { open } = watchedStorage();
    const saver = saverOf(copiedModel(), true, () => directLink(open));
    const seen: string[] = [];
    saver.listen(() => seen.push(saver.status));
    saver.setTyping(true);
    expect([saver.status, saver.unsaved]).toEqual(['unsaved', true]);
    saver.setTyping(false);
    expect([saver.status, saver.unsaved, seen]).toEqual(['saved', false, ['unsaved', 'saved']]);
  });

  it("stores with each save what the game's loader makes of the map, which a list reads", async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const history = createHistory();
    const saver = saverOf(model, false, () => directLink(open), { history });
    await saver.save();
    const checkOf = async () =>
      (await createInstalledMapStore(storage, { budget: null }).list())[0]?.editor?.check;
    expect(await checkOf()).toMatchObject({ release: SAVED.release, refused: [] });
    commitDocumentEdit(model, history, {
      stage: 'players',
      subMap: null,
      step: { key: 'players.steps.deleteUnits', params: {} },
      swaps: [
        {
          document: 'script',
          subMap: null,
          base: model.main.script,
          next: { ...model.main.script, units: [] },
          parts: ['units'],
        },
      ],
    });
    await saver.save();
    expect(await checkOf()).toMatchObject({
      refused: [
        { stage: 'playable', refusals: [{ reason: 'playable.personSeatWithoutUnit', params: { seat: 0 } }] },
      ],
    });
  });

  it('lists each save under the rules fingerprint of the map as it then stands', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const history = createHistory();
    const saver = saverOf(model, false, () => directLink(open), { history });
    const listed = async () =>
      (await createInstalledMapStore(storage, { budget: null }).list())[0]?.fingerprint;
    const rulesOf = ({ terrain, script }: MapScopeModel) => ({ terrain: decodedTerrainOf(terrain), script });
    const rules = () =>
      mapRulesFingerprint(
        rulesOf(model.main),
        [...model.subMaps].map(([id, scope]) => ({ id, ...rulesOf(scope) })),
      );
    await saver.save();
    expect(await listed()).toBe(rules());
    commitDocumentEdit(model, history, {
      stage: 'players',
      subMap: null,
      step: { key: 'players.steps.deleteUnits', params: {} },
      swaps: [
        {
          document: 'script',
          subMap: null,
          base: model.main.script,
          next: { ...model.main.script, units: [] },
          parts: ['units'],
        },
      ],
    });
    await saver.save();
    expect(await listed()).toBe(rules());
    // The terrain the save before encoded changed since.
    raise(model, RAISED_HEIGHT);
    await saver.save();
    expect(await listed()).toBe(rules());
  });

  it('names a copy at its first save as a step of the history, which undoes as any edit does', async () => {
    const { open } = watchedStorage();
    const model = copiedModel();
    const history = createHistory();
    const saver = saverOf(model, false, () => directLink(open), {
      history,
      copyTitle: async (title) => ({ pol: `${title.pol} (kopia)` }),
    });
    commitDocumentEdit(model, history, {
      stage: 'texts',
      subMap: null,
      step: { key: 'texts.steps.mapName', params: {} },
      swaps: [
        {
          document: 'meta',
          base: model.meta,
          next: { ...model.meta, title: { pol: 'Wąwóz' } },
          parts: ['texts'],
        },
      ],
    });
    await saver.save();
    expect([model.meta.title, saver.status]).toEqual([{ pol: 'Wąwóz (kopia)' }, 'saved']);

    history.undo();
    await Promise.resolve();
    expect([model.meta.title, saver.status]).toEqual([{ pol: 'Wąwóz' }, 'unsaved']);
    history.redo();
    await Promise.resolve();
    expect([model.meta.title, saver.status]).toEqual([{ pol: 'Wąwóz (kopia)' }, 'saved']);
  });

  it('reads saved after an undo back to the last save, and unsaved after its redo or an undo past it', async () => {
    const { open } = watchedStorage();
    const model = copiedModel();
    const history = createHistory();
    const saver = saverOf(model, false, () => directLink(open), { history });
    const seen: boolean[] = [];
    saver.listen(() => seen.push(saver.unsaved));
    const edit = (height: number): void => {
      const change = raise(model, height);
      if (change !== null) history.record(change);
    };
    edit(77);
    await saver.save();
    edit(78);
    await Promise.resolve();
    expect(saver.status).toBe('unsaved');

    history.undo();
    await Promise.resolve();
    expect([saver.status, saver.unsaved, seen.at(-1)]).toEqual(['saved', false, false]);
    history.redo();
    await Promise.resolve();
    expect([saver.status, seen.at(-1)]).toEqual(['unsaved', true]);
    history.undo();
    history.undo();
    await Promise.resolve();
    expect([saver.status, seen.at(-1)]).toEqual(['unsaved', true]);
  });
});

describe('saving the open map into the desktop library', () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'on-editor-save-'));
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  /** The shell's store on channels, as a worker of the page reaches it. */
  function shell(disk: MapDisk = nodeMapDisk) {
    const stores = createShellMapStores(root, (path) => rm(path, { recursive: true }), disk);
    const ports: MessagePort[] = [];
    const connect = () => {
      const { port1, port2 } = new MessageChannel();
      ports.push(port1, port2);
      serveMapPort(
        {
          on: (_event, listener) =>
            port2.addEventListener('message', (event) => listener({ data: event.data })),
          postMessage: (message) => port2.postMessage(message),
          start: () => port2.start(),
        },
        stores,
      );
      return desktopMapStoreOver(port1);
    };
    const storage = (): InstalledMapStorage => desktopInstalledMapStorage(connect());
    return {
      open: (): SaveStore => {
        const over = connect();
        return {
          store: createInstalledMapStore(desktopInstalledMapStorage(over), { budget: null }),
          fullOf: 'disk',
          versions: desktopMapVersionStore(over),
        };
      },
      storage: storage(),
      authors: stores.authors,
      close() {
        for (const port of ports) port.close();
      },
    };
  }

  it('saves through the shell over a port, one document at a time', async () => {
    const desktop = shell();
    try {
      const model = copiedModel();
      const saver = saverOf(model, false, () => directLink(desktop.open));
      expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
      retitle(model, 'Wąwóz');
      raise(model, 77);
      expect((await saver.save()).saved).toBe(true);
      const stored = await storedMap(desktop.storage, COPY_ID);
      expect(stored.meta).toMatchObject({ title: { pol: 'Wąwóz' }, identity: { revision: 2 } });
    } finally {
      desktop.close();
    }
  });

  it('names a full disk and a map the shell holds at another revision, and keeps the stored map', async () => {
    let full = false;
    const disk: MapDisk = {
      ...nodeMapDisk,
      create: (path, data) =>
        full
          ? Promise.reject(Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }))
          : nodeMapDisk.create(path, data),
    };
    const desktop = shell(disk);
    try {
      const model = copiedModel();
      const saver = saverOf(model, false, () => directLink(desktop.open));
      await saver.save();
      retitle(model, 'Wąwóz');
      full = true;
      expect(await saver.save()).toEqual({
        saved: false,
        failure: { kind: 'full', where: 'disk', needs: expect.any(Number) },
      });
      full = false;
      expect((await storedMap(desktop.storage, COPY_ID)).meta.title).toEqual({ pol: 'Dolina' });

      // Another window of the shell saves the map first: the shell's revision check is the guard.
      const elsewhere = openMapModel((await storedMap(desktop.storage, COPY_ID)).map);
      const other = saverOf(elsewhere, true, () => directLink(desktop.open));
      retitle(elsewhere, 'Cudza');
      expect(await other.save()).toMatchObject({ saved: true, mapId: COPY_ID });
      expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'changed' } });
      expect((await storedMap(desktop.storage, COPY_ID)).meta.title).toEqual({ pol: 'Cudza' });
    } finally {
      desktop.close();
    }
  });
  it('refuses every save of a map opened before somebody changed its folder by hand', async () => {
    const desktop = shell();
    try {
      const model = copiedModel();
      await saverOf(model, false, () => directLink(desktop.open)).save();
      const listed = await createInstalledMapStore(desktop.storage, { budget: null }).list();
      const opened = listed.find((record) => record.mapId === COPY_ID);
      const reopened = openMapModel((await storedMap(desktop.storage, COPY_ID)).map);
      const saver = saverOf(reopened, true, () => directLink(desktop.open), {
        storeRevision: String(opened?.revision),
        storeKey: await storedKey(desktop.storage, COPY_ID),
      });
      const [folder] = await readdir(join(root, 'Maps'));
      const meta = join(root, 'Maps', String(folder), `${COPY_ID}.meta.json`);
      const edited = (await readFile(meta, 'utf8')).replace('"Dolina"', '"Dolina ręczna"');
      await writeFile(meta, edited);
      raise(reopened, 77);
      expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'changed' } });
      expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'changed' } });
      expect(await readFile(meta, 'utf8')).toBe(edited);
    } finally {
      desktop.close();
    }
  });

  it('saves at the first save of a map whose folder the author renamed by hand since it opened', async () => {
    const desktop = shell();
    try {
      await saverOf(copiedModel(), false, () => directLink(desktop.open)).save();
      const listed = await createInstalledMapStore(desktop.storage, { budget: null }).list();
      const opened = listed.find((record) => record.mapId === COPY_ID);
      const reopened = openMapModel((await storedMap(desktop.storage, COPY_ID)).map);
      const saver = saverOf(reopened, true, () => directLink(desktop.open), {
        storeRevision: String(opened?.revision),
        storeKey: await storedKey(desktop.storage, COPY_ID),
      });
      const [folder] = await readdir(join(root, 'Maps'));
      await rename(join(root, 'Maps', String(folder)), join(root, 'Maps', 'Moja dolina'));
      await desktop.authors.rescan();
      retitle(reopened, 'Wąwóz');
      expect(await saver.save()).toMatchObject({ saved: true, mapId: COPY_ID });
      expect(await readdir(join(root, 'Maps'))).toEqual(['Moja dolina']);
      expect((await storedMap(desktop.storage, COPY_ID)).meta.title).toEqual({ pol: 'Wąwóz' });
    } finally {
      desktop.close();
    }
  });

  it("refuses to save over a document somebody changed by hand in the map's folder, and leaves it", async () => {
    const desktop = shell();
    try {
      const model = copiedModel();
      const saver = saverOf(model, false, () => directLink(desktop.open));
      await saver.save();
      const [folder] = await readdir(join(root, 'Maps'));
      const meta = join(root, 'Maps', String(folder), `${COPY_ID}.meta.json`);
      const edited = (await readFile(meta, 'utf8')).replace('"Dolina"', '"Dolina ręczna"');
      await writeFile(meta, edited);
      raise(model, 77);
      expect(await saver.save()).toEqual({ saved: false, failure: { kind: 'changed' } });
      expect(await readFile(meta, 'utf8')).toBe(edited);
    } finally {
      desktop.close();
    }
  });
});

describe('the open map written to a zip', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('holds the stored map byte for byte once a save stored every change, and writes nothing', async () => {
    const { storage, commits, open } = watchedStorage();
    const model = copiedModel();
    const picture = model.assetFiles.put({ type: 'image/png', bytes: PNG });
    model.setMeta(
      {
        ...model.meta,
        assets: [{ id: picture, type: 'image/png', bytes: PNG.byteLength, width: 1, height: 1 }],
      },
      ['texts'],
    );
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    const written = commits.length;
    const zipped = await unzipped(await saver.exportZip());
    const stored = (await storedMap(storage, COPY_ID)).files;
    expect(zipped.mapId).toBe(COPY_ID);
    expect(zipped.files).toEqual(storedDocuments(stored));
    expect(zipped.assets.get(picture)?.bytes).toEqual(stored.get(`.asset-${picture}.png`));
    expect(commits).toHaveLength(written);
  });

  it("holds the editor's document of a map opened from the library, as the store holds it", async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const first = saverOf(model, false, () => directLink(open));
    await first.save();
    first.dispose();
    // Opened again from the library: the export reads the store before any save.
    const zipped = await unzipped(await saverOf(model, true, () => directLink(open)).exportZip());
    expect(zipped.files).toEqual(storedDocuments((await storedMap(storage, COPY_ID)).files));
    expect(zipped.files.has('.editor.json')).toBe(true);
  });

  it('holds the map as it is open while a change is unsaved, and leaves the store as it was', async () => {
    const { storage, commits, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    const before = await storedMap(storage, COPY_ID);
    raise(model, 77);
    const zipped = await unzipped(await saver.exportZip());
    expect(zipped.map.main.terrain.elevation[4]).toBe(77);
    expect(zipped.map.meta.identity).toEqual({ ...before.meta.identity, revision: 2, saved: SAVED });
    expect((await storedMap(storage, COPY_ID)).files).toEqual(before.files);
    expect(saver.unsaved).toBe(true);
    // The save stores what the zip held.
    const written = commits.length;
    await saver.save();
    expect(commits).toHaveLength(written + 1);
    expect(storedDocuments((await storedMap(storage, COPY_ID)).files)).toEqual(zipped.files);
  });

  it('gives a later save of other documents a revision past the one a file carried away', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    raise(model, 77);
    const first = await unzipped(await saver.exportZip());
    raise(model, 78);
    const second = await unzipped(await saver.exportZip());
    expect([first.map.meta.identity.revision, second.map.meta.identity.revision]).toEqual([2, 3]);
    raise(model, 79);
    expect(await saver.save()).toMatchObject({ saved: true });
    expect((await storedMap(storage, COPY_ID)).meta.identity.revision).toBe(4);
  });

  it('stores the documents a file carried away at its revision, though the save is stamped later', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const stamps = [SAVED, { release: SAVED.release, at: '2026-11-25T18:00:00Z' }];
    let next = 0;
    const saver = saverOf(model, false, () => directLink(open), { stamp: () => stamps[next] ?? SAVED });
    await saver.save();
    raise(model, 77);
    const zipped = await unzipped(await saver.exportZip());
    next = 1;
    await saver.save();
    const stored = await storedMap(storage, COPY_ID);
    expect(stored.meta.identity).toEqual({ ...zipped.map.meta.identity, saved: stamps[1] });
  });

  it('packs a sub-map added since the save with its four documents, and none of one taken off', async () => {
    const { storage, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    await saver.save();
    const before = await storedMap(storage, COPY_ID);
    const { meta } = model;
    const listed = { ...meta, subMaps: [...meta.subMaps, { id: ADDED, title: { pol: 'Wieża' } }] };
    model.addSubMap(listed, subMapDocuments(ADDED, COPY_ID), SUB_MAP_STEP);
    model.removeSubMap({ ...model.meta, subMaps: listed.subMaps.slice(1) }, SUB_MAP, SUB_MAP_STEP);
    const zipped = await unzipped(await saver.exportZip());
    expect([...zipped.map.subMaps.keys()]).toEqual([ADDED]);
    const subMapFiles = [...zipped.files.keys()].filter((suffix) => suffix.startsWith('.sub-')).sort();
    expect(subMapFiles).toEqual(
      ['.briefing.json', '.script.json', '.terrain.json', '.texts.json'].map(
        (suffix) => `.sub-${ADDED}${suffix}`,
      ),
    );
    expect((await storedMap(storage, COPY_ID)).files).toEqual(before.files);
  });

  it('writes no zip of a map that lists a picture the editor holds no file of, and names where it shows', async () => {
    const { open } = watchedStorage();
    const model = copiedModel();
    const absent = 'abcdef0123456789';
    model.setMeta(
      {
        ...model.meta,
        picture: absent,
        assets: [{ id: absent, type: 'image/png', bytes: PNG.byteLength, width: 1, height: 1 }],
      },
      ['texts'],
    );
    expect(await saverOf(model, false, () => directLink(open)).exportZip()).toEqual({
      kind: 'missing',
      file: { type: 'image/png', use: { kind: 'mapPicture' } },
    });
  });

  it('holds a copy the library has nothing of, and the map as open after the store refused its save', async () => {
    const { storage, refuseOnce, open } = watchedStorage();
    const model = copiedModel();
    const saver = saverOf(model, false, () => directLink(open));
    expect((await unzipped(await saver.exportZip())).map.meta.header.map).toBe(COPY_ID);
    expect(await createInstalledMapStore(storage, { budget: null }).list()).toEqual([]);
    await saver.save();
    raise(model, 66);
    refuseOnce(new MapStorageFullError());
    expect((await saver.save()).saved).toBe(false);
    expect((await unzipped(await saver.exportZip())).map.main.terrain.elevation[4]).toBe(66);
  });
});
