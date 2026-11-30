import { gzipSync } from 'node:zlib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchModelFile } from '../../../src/i18n/translate/model-store.js';

/**
 * The cache is a pure accelerator, so its database is a stand-in here: one that works, one that
 * fails every read and one that fails every write. `fetchModelFile` must answer the verified bytes
 * through all three — a broken store acts as a cache miss or a dropped write, never as a failed
 * translation.
 */

const state = vi.hoisted(() => ({
  /** Which transaction mode throws, mimicking a closed database in private browsing. */
  fails: 'none' as 'none' | 'read' | 'write',
  /** The bytes the store holds; a put writes them, a failed write never does. */
  held: undefined as ArrayBuffer | undefined,
}));

vi.mock('../../../src/view/runtime/save-load/idb.js', () => ({
  openDb: async () => ({
    close: () => undefined,
    transaction: (_store: string, mode: IDBTransactionMode) => {
      if (
        (mode === 'readonly' && state.fails === 'read') ||
        (mode === 'readwrite' && state.fails === 'write')
      ) {
        throw new Error('the database is closed');
      }
      return {
        objectStore: () => ({
          get: () => ({ result: state.held }),
          put: (bytes: ArrayBuffer) => {
            state.held = bytes;
          },
        }),
      };
    },
  }),
  completed: async () => undefined,
}));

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

beforeEach(() => {
  state.fails = 'none';
  state.held = undefined;
});

describe('fetchModelFile over the model cache', () => {
  it('downloads, verifies and caches when the store works and holds nothing yet', async () => {
    const download = vi.fn(async () => new Response(new Blob([gzipSync(new Uint8Array(BYTES))])));
    vi.stubGlobal('fetch', download);
    await expectSameBytes(await fetchModelFile(model));
    expect(download).toHaveBeenCalledOnce();
  });

  it('answers from the cache without a download once the store holds the bytes', async () => {
    state.held = BYTES;
    const download = vi.fn(async () => new Response(new Blob([gzipSync(new Uint8Array(BYTES))])));
    vi.stubGlobal('fetch', download);
    expect(await fetchModelFile(model)).toBe(BYTES);
    expect(download).not.toHaveBeenCalled();
  });

  it('treats a failed read as a miss and answers the download anyway', async () => {
    state.fails = 'read';
    const download = vi.fn(async () => new Response(new Blob([gzipSync(new Uint8Array(BYTES))])));
    vi.stubGlobal('fetch', download);
    await expectSameBytes(await fetchModelFile(model));
    expect(download).toHaveBeenCalledOnce();
  });

  it('treats a failed write as a dropped cache entry and still answers the game', async () => {
    state.fails = 'write';
    const download = vi.fn(async () => new Response(new Blob([gzipSync(new Uint8Array(BYTES))])));
    vi.stubGlobal('fetch', download);
    await expectSameBytes(await fetchModelFile(model));
    expect(state.held).toBeUndefined();
  });
});
