import { diag } from '../../diag/index.js';
import { completed, openDb } from '../../view/runtime/save-load/idb.js';
import type { ModelFile } from './model-files.js';
import { translateModelBaseUrl } from './model-url.js';

/**
 * The server's Bergamot gzip files are decoded and verified against their pinned SHA-256, then
 * cached uncompressed in IndexedDB so later games need neither a network request nor another decode.
 */

const DB_NAME = 'open-northland-translate';
const FILES = 'files';

const fileKey = (file: ModelFile): string => `${file.sha256}-${file.name}`;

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
 * whose content hashes to something else never lands in the cache and never reaches the engine. The
 * cache is a pure accelerator: a store that fails to open, read or write — private browsing, quota,
 * a blocked database — acts as a miss or a dropped write, never as a failed translation.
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
    throw new Error(`${file.name}: sha-256 ${sha256.slice(0, 16)}…, expected ${file.sha256.slice(0, 16)}…`);
  }
  try {
    await inDb('readwrite', (txn) => txn.objectStore(FILES).put(bytes, key));
  } catch (error) {
    diag.warn('translate', `caching a model file failed, re-downloading next game: ${String(error)}`);
  }
  return bytes;
}
