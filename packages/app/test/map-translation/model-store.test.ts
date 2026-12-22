import { gzipSync } from 'node:zlib';
import { IDBDatabase, IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchModelFile } from '../../src/map-translation/model-store.js';

/**
 * The cache is a pure accelerator, so its database works, fails every read or fails every write here.
 * `fetchModelFile` must answer the verified bytes through all three: a broken store acts as a cache
 * miss or a dropped write, never as a failed translation.
 */

/** Makes the database refuse transactions of `mode`, as a closed one does in private browsing. */
function refuse(mode: IDBTransactionMode): void {
  const transaction = IDBDatabase.prototype.transaction;
  vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
    this: IDBDatabase,
    ...args: Parameters<IDBDatabase['transaction']>
  ) {
    if (args[1] === mode) throw new Error('the database is closed');
    return transaction.apply(this, args);
  });
}

const BYTES = new TextEncoder().encode('a pinned model file').buffer;

/** The hex digest the pin holds, computed over the test bytes. */
const hexOf = async (bytes: ArrayBuffer): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');

const model = {
  name: 'model.test.intgemm.alphas.bin',
  url: 'https://models.example.test/model.test.intgemm.alphas.bin.gz',
  bytes: BYTES.byteLength,
  sha256: await hexOf(BYTES),
};

/** The download answers fresh bytes; the content, not the object identity, is what must match. */
const expectSameBytes = async (bytes: ArrayBuffer): Promise<void> => {
  expect(bytes.byteLength).toBe(model.bytes);
  expect(await hexOf(bytes)).toBe(model.sha256);
};

/** Stands the server in and counts its downloads. */
function serve() {
  const download = vi.fn(async () => new Response(new Blob([gzipSync(new Uint8Array(BYTES))])));
  vi.stubGlobal('fetch', download);
  return download;
}

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('fetchModelFile over the model cache', () => {
  it('downloads and verifies a file once, then answers it from the cache', async () => {
    const download = serve();
    await expectSameBytes(await fetchModelFile(model));
    await expectSameBytes(await fetchModelFile(model));
    expect(download).toHaveBeenCalledOnce();
  });

  it.each(['readonly', 'readwrite'] as const)('answers the download when %s fails', async (mode) => {
    refuse(mode);
    const download = serve();
    await expectSameBytes(await fetchModelFile(model));
    expect(download).toHaveBeenCalledOnce();
  });
});
