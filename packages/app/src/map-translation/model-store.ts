import { completed, openDb } from '@open-northland/platform/idb';
import { diag } from '@open-northland/platform/log';
import { type ModelFile, TRANSLATE_MODELS } from './model-files.js';
import { translateModelBaseUrl } from './model-url.js';

/**
 * The server's Bergamot gzip files are decoded and verified against their pinned SHA-256, then
 * cached uncompressed in IndexedDB so later games need neither a network request nor another decode.
 */

const DB_NAME = 'open-northland-translate';
const FILES = 'files';

const fileKey = (file: ModelFile): string => `${file.sha256}-${file.name}`;

/** The keys of every pinned file: what the cache may hold. */
function pinnedKeys(): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const model of Object.values(TRANSLATE_MODELS)) {
    for (const file of [model.model, model.shortlist, ...model.vocabs]) keys.add(fileKey(file));
  }
  return keys;
}

/** Stores `bytes` and drops what a changed pin left behind, so the cache never outgrows the pins. */
function storeFile(txn: IDBTransaction, key: string, bytes: ArrayBuffer): void {
  const store = txn.objectStore(FILES);
  store.put(bytes, key);
  const stored = store.getAllKeys();
  stored.onsuccess = () => {
    const pinned = pinnedKeys();
    for (const held of stored.result) {
      if (held !== key && !(typeof held === 'string' && pinned.has(held))) store.delete(held);
    }
  };
}

async function inDb<T>(mode: IDBTransactionMode, run: (txn: IDBTransaction) => T): Promise<T> {
  const db = await openDb(DB_NAME, (created) => {
    created.createObjectStore(FILES);
  });
  try {
    const txn = db.transaction(FILES, mode);
    const done = completed(txn);
    try {
      const result = run(txn);
      await done;
      return result;
    } catch (error) {
      try {
        txn.abort();
      } catch {
        /* The transaction may already have aborted. */
      }
      await done.catch(() => undefined);
      throw error;
    }
  } finally {
    db.close();
  }
}

/** The hex SHA-256 of `bytes`, as the pinned snapshot names it. */
async function digest(bytes: ArrayBuffer): Promise<string> {
  const hex = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hex)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const GZIP = 'gzip';

/** Decodes the gzip stream `download` answers, without holding the archive whole while it streams. */
async function decompressed(download: Promise<Response>): Promise<ArrayBuffer> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('this browser cannot decode gzip model files (no DecompressionStream)');
  }
  const response = await download;
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${response.url}`);
  return await new Response(response.body?.pipeThrough(new DecompressionStream(GZIP))).arrayBuffer();
}

/**
 * The verified uncompressed bytes of one pinned file, from the cache or a verified download. A file
 * whose content hashes to something else never lands in the cache and never reaches the engine. A
 * store that fails to open, read or write (private browsing, quota, a blocked database) acts as a
 * miss or a dropped write, never as a failed translation.
 */
export async function fetchModelFile(file: ModelFile): Promise<ArrayBuffer> {
  const key = fileKey(file);
  let cached: ArrayBuffer | undefined;
  try {
    const request = await inDb('readonly', (txn) => txn.objectStore(FILES).get(key));
    cached = request.result as ArrayBuffer | undefined;
  } catch (error) {
    diag.warn('translate', `reading the model cache failed, downloading instead: ${String(error)}`);
    cached = undefined;
  }
  if (cached !== undefined && cached.byteLength === file.bytes) return cached;
  const url = `${translateModelBaseUrl()}/${file.sha256}.gz`;
  const bytes = await decompressed(fetch(url, { credentials: 'omit' }));
  if (bytes.byteLength !== file.bytes) {
    throw new Error(`${file.name}: ${bytes.byteLength} bytes, expected ${file.bytes}`);
  }
  const sha256 = await digest(bytes);
  if (sha256 !== file.sha256) {
    throw new Error(`${file.name}: sha-256 ${sha256}, expected ${file.sha256}`);
  }
  try {
    await inDb('readwrite', (txn) => storeFile(txn, key, bytes));
  } catch (error) {
    diag.warn('translate', `caching a model file failed, re-downloading next game: ${String(error)}`);
  }
  return bytes;
}
