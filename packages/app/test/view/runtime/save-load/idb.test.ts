import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { completed, openDb } from '../../../../src/view/runtime/save-load/idb.js';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('a transaction fails with the error of the request that failed it', async () => {
  const db = await openDb('request-error-check', (created) => created.createObjectStore('values'));
  const txn = db.transaction('values', 'readwrite');
  const done = completed(txn);
  txn.objectStore('values').add(1, 'key');
  txn.objectStore('values').add(2, 'key');
  await expect(done).rejects.toMatchObject({ name: 'ConstraintError' });
  db.close();
});
