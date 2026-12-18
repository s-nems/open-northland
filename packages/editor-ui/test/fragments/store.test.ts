import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browserFragmentStore, type FragmentEntry } from '../../src/fragments/store.js';

const entry = (id: string, madeAt: number, name = id): FragmentEntry => ({
  id,
  name,
  columns: 9,
  rows: 7,
  madeAt,
  size: 3,
});
const ZIP = Uint8Array.of(1, 2, 3);
const PICTURE = Uint8Array.of(9, 8);

describe('fragments in the browser', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('IDBKeyRange', IDBKeyRange);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists the newest first, reads a fragment back whole and removes it alone', async () => {
    const store = browserFragmentStore();
    expect(await store.put({ entry: entry('island', 10), zip: ZIP, picture: PICTURE })).toBe('stored');
    expect(await store.put({ entry: entry('grove', 20), zip: ZIP, picture: null })).toBe('stored');
    expect((await store.list()).entries.map(({ id }) => id)).toEqual(['grove', 'island']);
    const island = await store.read('island');
    expect(island?.entry).toEqual(entry('island', 10));
    expect([...(island?.zip ?? [])]).toEqual([...ZIP]);
    expect([...((await store.picture('island')) ?? [])]).toEqual([...PICTURE]);
    expect(await store.picture('grove')).toBeNull();
    expect(await store.remove('island')).toBe(true);
    expect(await store.read('island')).toBeNull();
    expect((await store.list()).entries.map(({ id }) => id)).toEqual(['grove']);
  });

  it('puts a fragment in place of the one held under its id, its picture too', async () => {
    const store = browserFragmentStore();
    await store.put({ entry: entry('island', 10), zip: ZIP, picture: PICTURE });
    await store.put({ entry: entry('island', 10, 'Treasure island'), zip: ZIP, picture: null });
    expect((await store.list()).entries.map(({ name }) => name)).toEqual(['Treasure island']);
    expect(await store.picture('island')).toBeNull();
  });

  it('names a record of a newer layout apart from the fragments it reads, its zip still to hand', async () => {
    const store = browserFragmentStore();
    await store.put({ entry: entry('island', 10), zip: ZIP, picture: null });
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('open-northland-fragments');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const txn = db.transaction(['records', 'zips'], 'readwrite');
    txn.objectStore('records').put({ version: 99, entry: { seasons: ['winter'] } }, 'later');
    txn.objectStore('zips').put(PICTURE, 'later');
    await new Promise<void>((resolve) => {
      txn.oncomplete = () => resolve();
    });
    db.close();
    const listed = await store.list();
    expect(listed.entries.map(({ id }) => id)).toEqual(['island']);
    expect(listed.unread).toEqual(['later']);
    expect(await store.read('later')).toBeNull();
    expect([...((await store.zip('later')) ?? [])]).toEqual([...PICTURE]);
  });
});
