import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { completed, inTransaction, openDb } from '../src/idb.js';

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

it('a throw takes back what its transaction already wrote', async () => {
  const open = () => openDb('throw-check', (created) => created.createObjectStore('values'));
  await expect(
    inTransaction(await open(), 'values', 'readwrite', (txn) => {
      txn.objectStore('values').put(1, 'key');
      throw new Error('halfway');
    }),
  ).rejects.toThrow('halfway');
  const held = await inTransaction(await open(), 'values', 'readonly', (txn) =>
    txn.objectStore('values').getAll(),
  );
  expect(held.result).toEqual([]);
});
