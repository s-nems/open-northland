import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONTENT_NAMES } from '../../../../../editor/test/fixtures/map.js';
import { LOWERING } from '../../../../../editor/test/io/support.js';
import { createInstalledMapStore } from '../../../../src/content/map-source/store.js';
import { createMapCopier, type LibraryLink } from '../../../../src/entries/editor/library/copier.js';
import type { LibraryResponse } from '../../../../src/entries/editor/library/protocol.js';
import { type LibraryPort, serveLibrary } from '../../../../src/entries/editor/library/serve.js';
import type { SaveStore } from '../../../../src/entries/editor/save/serve.js';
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

const DUPLICATE_ID = '2c3d4e5f-6071-4b8c-9d0e-1f2a3b4c5d6e';
const DUPLICATE = { id: DUPLICATE_ID, made: SAVED, pack: PACK, title: { pol: 'Dolina (kopia)' } };

/** A link that runs the library worker's server in this thread, every message cloned as a post
 *  clones it. */
function libraryLink(open: () => SaveStore): LibraryLink {
  let receive: (response: LibraryResponse) => void = () => undefined;
  const port: LibraryPort = {
    postMessage: (message) => queueMicrotask(() => receive(structuredClone(message))),
    onmessage: null,
  };
  serveLibrary(port, { open, now: () => Date.parse(SAVED.at) });
  return {
    post: (request, transfer = []) => port.onmessage?.({ data: structuredClone(request, { transfer }) }),
    listen(onResponse) {
      receive = onResponse;
    },
    close: () => undefined,
  };
}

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
    const copier = createMapCopier({
      connect: () => libraryLink(open),
      content: LOWERING,
      names: CONTENT_NAMES,
      desktopPort: () => null,
      revision: storeRevision,
    });
    expect(await copier.copy(COPY_ID, source.revision, DUPLICATE)).toEqual({
      copied: true,
      mapId: DUPLICATE_ID,
    });
    const copy = await storedMap(storage, DUPLICATE_ID);
    expect(copy.meta.identity).toMatchObject({ id: DUPLICATE_ID, revision: 1 });
    expect(copy.meta.title).toEqual({ pol: 'Dolina (kopia)' });
    expect(copy.meta.origin).toEqual({ kind: 'editor', copyOf: COPY_ID });
    expect(copy.map.main.terrain.header.map).toBe(DUPLICATE_ID);
    const records = await library.list();
    const copied = records.find((record) => record.mapId === DUPLICATE_ID);
    expect(copied).toMatchObject({
      source: 'editor',
      fingerprint: source.fingerprint,
      index: { id: DUPLICATE_ID, name: { pol: 'Dolina (kopia)' }, provenance: { kind: 'user' } },
      editor: { width: source.editor?.width, height: source.editor?.height, copyOf: COPY_ID, binnedAt: null },
    });
    expect(copied?.size).toBe([...copy.files.values()].reduce((sum, bytes) => sum + bytes.byteLength, 0));
    expect((await storedMap(storage, COPY_ID)).files).toEqual(before.files);
  });

  it('copies nothing of a map changed, removed or moved into the bin since the list showed it', async () => {
    const { storage, open } = watchedStorage();
    await saverOf(copiedModel(), false, () => directLink(open)).save();
    const library = createInstalledMapStore(storage, { budget: null });
    const [source] = await library.list();
    if (source?.editor === undefined) throw new Error('the map was not stored');
    const copier = createMapCopier({
      connect: () => libraryLink(open),
      content: LOWERING,
      names: CONTENT_NAMES,
      desktopPort: () => null,
      revision: storeRevision,
    });
    expect(await copier.copy(COPY_ID, storeRevision(), DUPLICATE)).toEqual({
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
    const copier = createMapCopier({
      connect: () => libraryLink(() => broken),
      content: LOWERING,
      names: CONTENT_NAMES,
      desktopPort: () => null,
      revision: storeRevision,
    });
    expect(await copier.copy(COPY_ID, source.revision, DUPLICATE)).toEqual({
      copied: false,
      failure: { kind: 'unreadable' },
    });
    expect(await library.list()).toHaveLength(1);
  });
});
