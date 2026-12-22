import { holdsEditorDocument, InstalledMapChangedError } from '@open-northland/content/map-source/installed';
import { createInstalledMapStore } from '@open-northland/content/map-source/store';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES, SUB_MAP } from '../../../editor/test/fixtures/map.js';
import { loadMapDocuments } from '../../src/save/documents.js';
import type { SaveStore } from '../../src/save/serve.js';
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
import { libraryClientOver, savedWithPicture } from './support.js';

const DUPLICATE_ID = '2c3d4e5f-6071-4b8c-9d0e-1f2a3b4c5d6e';
const DUPLICATE = { id: DUPLICATE_ID, made: SAVED, pack: PACK, title: { pol: 'Dolina (kopia)' } };

describe('a library map opened in the worker', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('arrives as the page reads it, sub-maps and files included, its lanes moved, and none once the map is gone', async () => {
    const { storage, open } = watchedStorage();
    await savedWithPicture(open);
    const store = createInstalledMapStore(storage, { budget: null });
    const [record] = await store.list();
    if (record === undefined) throw new Error('the map was not stored');
    const client = libraryClientOver(open);
    const loaded = await client.load(COPY_ID);
    const onPage = await loadMapDocuments(
      COPY_ID,
      CONTENT_NAMES,
      store.fetchFor(record),
      holdsEditorDocument(record),
    );
    if (loaded.map === null || onPage.map === null) throw new Error('the saved map does not open');
    expect(loaded).toEqual(onPage);
    expect([...loaded.map.subMaps.keys()]).toEqual([SUB_MAP]);
    expect(loaded.assets.size).toBe(1);
    expect(loaded.map.main.terrain.elevation).toBeInstanceOf(Uint8Array);
    await createInstalledMapStore(storage, { budget: null }).remove(COPY_ID);
    expect(await client.load(COPY_ID)).toEqual({ map: null, missing: [] });
  });
});

describe('a copy of a library map', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stores the map as a new one under the copy name, saying which map it copies, and leaves it as it was', async () => {
    const { storage, open } = watchedStorage();
    await saverOf(copiedModel(), false, () => directLink(open)).save();
    const library = createInstalledMapStore(storage, { budget: null });
    const [source] = await library.list();
    if (source === undefined) throw new Error('the map was not stored');
    const before = await storedMap(storage, COPY_ID);
    const copier = libraryClientOver(open);
    expect(await copier.copy(COPY_ID, source.revision, DUPLICATE)).toEqual({
      copied: true,
      mapId: DUPLICATE_ID,
    });
    const copy = await storedMap(storage, DUPLICATE_ID);
    expect(copy.meta.identity).toMatchObject({ revision: 1 });
    expect(copy.meta.title).toEqual({ pol: 'Dolina (kopia)' });
    const copyOf = { map: COPY_ID, revision: before.meta.identity.revision };
    expect(copy.meta.origin).toEqual({ kind: 'editor', copyOf });
    expect(copy.map.main.terrain.header.map).toBe(DUPLICATE_ID);
    const records = await library.list();
    const copied = records.find((record) => record.mapId === DUPLICATE_ID);
    expect(copied).toMatchObject({
      source: 'editor',
      fingerprint: source.fingerprint,
      index: { id: DUPLICATE_ID, name: { pol: 'Dolina (kopia)' }, provenance: { kind: 'user' } },
      editor: { width: source.editor?.width, height: source.editor?.height, copyOf: COPY_ID, binnedAt: null },
    });
    // The copy is checked as its own save is, so the game's lists read it as they read the source.
    expect(copied?.editor?.check).toEqual({ ...source.editor?.check, release: expect.any(String) });
    expect(copied?.size).toBe([...copy.files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0));
    expect((await storedMap(storage, COPY_ID)).files).toEqual(before.files);
  });

  it('keeps every file of the map: its documents, its sub-maps and its pictures', async () => {
    const { storage, open } = watchedStorage();
    await savedWithPicture(open);
    const library = createInstalledMapStore(storage, { budget: null });
    const [source] = await library.list();
    if (source === undefined) throw new Error('the map was not stored');
    expect(await libraryClientOver(open).copy(COPY_ID, source.revision, DUPLICATE)).toMatchObject({
      copied: true,
    });
    const copied = (await library.list()).find((record) => record.mapId === DUPLICATE_ID);
    expect([...(copied?.suffixes ?? [])].sort()).toEqual([...source.suffixes].sort());
    expect(source.suffixes.some((suffix) => suffix.startsWith('.sub-'))).toBe(true);
    expect(source.suffixes.some((suffix) => suffix.startsWith('.asset-'))).toBe(true);
  });

  it('copies nothing of a map changed, removed or moved into the bin since the list showed it', async () => {
    const { storage, open } = watchedStorage();
    await saverOf(copiedModel(), false, () => directLink(open)).save();
    const library = createInstalledMapStore(storage, { budget: null });
    const [source] = await library.list();
    if (source?.editor === undefined) throw new Error('the map was not stored');
    const copier = libraryClientOver(open);
    expect(await copier.copy(COPY_ID, storeRevision(), DUPLICATE)).toEqual({
      copied: false,
      failure: { kind: 'changed' },
    });
    // Written between the list and the read of its documents.
    const racing: SaveStore = {
      ...open(),
      store: { ...library, fetchFor: () => () => Promise.reject(new InstalledMapChangedError()) },
    };
    expect(await libraryClientOver(() => racing).copy(COPY_ID, source.revision, DUPLICATE)).toEqual({
      copied: false,
      failure: { kind: 'changed' },
    });
    const binned = { ...source, revision: storeRevision(), editor: { ...source.editor, binnedAt: 1 } };
    await library.update(binned, new Map(), source.revision);
    expect(await copier.copy(COPY_ID, binned.revision, DUPLICATE)).toEqual({
      copied: false,
      failure: { kind: 'removed' },
    });
    expect((await library.list()).map((record) => record.mapId)).toEqual([COPY_ID]);
  });

  it('copies nothing of a map whose documents do not open, and says so', async () => {
    const { storage, open } = watchedStorage();
    await saverOf(copiedModel(), false, () => directLink(open)).save();
    const library = createInstalledMapStore(storage, { budget: null });
    const [source] = await library.list();
    if (source === undefined) throw new Error('the map was not stored');
    const broken: SaveStore = {
      ...open(),
      store: { ...library, fetchFor: () => async () => new Response('{', { status: 200 }) },
    };
    const copier = libraryClientOver(() => broken);
    expect(await copier.copy(COPY_ID, source.revision, DUPLICATE)).toEqual({
      copied: false,
      failure: { kind: 'unreadable' },
    });
    expect(await library.list()).toHaveLength(1);
  });
});
