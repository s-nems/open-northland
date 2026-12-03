import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstalledMapRecord } from '../../../src/content/map-source/installed.js';
import { createInstalledMapStore, type InstalledMapStore } from '../../../src/content/map-source/store.js';
import { moveToBin, removeForGood, restoreFromBin } from '../../../src/editor/library/bin.js';
import { browserMapVersionStore } from '../../../src/editor/versions/browser.js';
import { makeVersion } from '../../../src/editor/versions/make.js';
import { COPY_ID, copiedModel, directLink, saverOf, storeRevision, watchedStorage } from '../save/support.js';

const NOW = Date.parse('2026-11-27T10:00:00Z');

/** A library holding one saved map, and two windows' views of it. */
async function savedLibrary(): Promise<{
  store: InstalledMapStore;
  other: InstalledMapStore;
  record: InstalledMapRecord;
}> {
  const { storage, open } = watchedStorage();
  await saverOf(copiedModel(), false, () => directLink(open)).save();
  const store = createInstalledMapStore(storage, { budget: null });
  const other = createInstalledMapStore(storage, { budget: null });
  const [record] = await store.list();
  if (record === undefined) throw new Error('the map was not stored');
  return { store, other, record };
}

describe('the bin of the library', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps a removed map with its files, dated, and gives it back whole', async () => {
    const { store, record } = await savedLibrary();
    expect(await moveToBin(store, record, storeRevision(), NOW)).toBe('done');
    const [binned] = await store.list();
    expect(binned).toMatchObject({ mapId: COPY_ID, suffixes: record.suffixes, editor: { binnedAt: NOW } });
    if (binned === undefined) throw new Error('the map left the library');
    expect(await restoreFromBin(store, binned, storeRevision())).toBe('done');
    const [back] = await store.list();
    expect(back).toEqual({ ...record, revision: back?.revision });
  });

  it("keeps a map's versions while it lies in the bin and takes them along when it leaves for good", async () => {
    const { store, record } = await savedLibrary();
    const versions = browserMapVersionStore();
    const files = await store.servedFiles(record);
    const made = await makeVersion(versions, COPY_ID, files, { kind: 'manual' }, NOW);
    expect(made.kind).toBe('made');
    expect(await moveToBin(store, record, storeRevision(), NOW)).toBe('done');
    const [binned] = await store.list();
    if (binned === undefined) throw new Error('the map left the library');
    expect(await restoreFromBin(store, binned, storeRevision())).toBe('done');
    expect(await versions.list(COPY_ID)).toHaveLength(1);
    const [back] = await store.list();
    if (back === undefined) throw new Error('the map left the library');
    expect(await removeForGood(store, [back])).toEqual(['done']);
    expect(await versions.list(COPY_ID)).toEqual([]);
  });

  it('neither moves twice nor brings back a map another window changed since the list showed it', async () => {
    const { store, other, record } = await savedLibrary();
    expect(await moveToBin(other, record, storeRevision(), NOW)).toBe('done');
    // The first window still shows the map as it was: its removal is refused, the map stays binned once.
    expect(await moveToBin(store, record, storeRevision(), NOW + 1)).toBe('changed');
    const [binned] = await store.list();
    expect(binned?.editor?.binnedAt).toBe(NOW);
    if (binned === undefined) throw new Error('the map left the library');
    expect(await removeForGood(other, [binned])).toEqual(['done']);
    // A restore from a list that still shows it brings back nothing.
    expect(await restoreFromBin(store, binned, storeRevision())).toBe('changed');
    expect(await store.list()).toEqual([]);
  });

  it('empties only what the list showed: a map restored elsewhere since stays', async () => {
    const { store, other, record } = await savedLibrary();
    expect(await moveToBin(store, record, storeRevision(), NOW)).toBe('done');
    const [binned] = await store.list();
    if (binned === undefined) throw new Error('the map left the library');
    expect(await restoreFromBin(other, binned, storeRevision())).toBe('done');
    expect(await removeForGood(store, [binned])).toEqual(['changed']);
    expect((await store.list()).map((item) => [item.mapId, item.editor?.binnedAt])).toEqual([
      [COPY_ID, null],
    ]);
  });
});
