import { completed, openDb } from '../../view/runtime/save-load/idb.js';
import { type DeliverableMapOrigin, isDeliverableMapOrigin, MAX_MAP_TRANSFER_TEXT_LENGTH } from './codec.js';
import { isMapId } from './documents.js';
import { MAP_ENVELOPE_VERSION } from './envelope.js';

/** The newest verified maps the cache keeps. Each is the transfer text it arrived as, at most
 *  `MAX_MAP_TRANSFER_TEXT_LENGTH`, so the count alone bounds the cache, at about 171 MiB. */
export const MAX_CACHED_MAPS = 4;
export interface CachedMapMeta {
  readonly key: string;
  readonly mapId: string;
  readonly fingerprint: string;
  readonly origin: DeliverableMapOrigin;
  /** The envelope version of the text; an entry of another one is deleted when first met. */
  readonly envelope: typeof MAP_ENVELOPE_VERSION;
  readonly storedAt: number;
  readonly size: number;
}
export interface MapCacheStorage {
  list(): Promise<unknown[]>;
  read(key: string): Promise<unknown>;
  write(meta: CachedMapMeta, bytes: string): Promise<void>;
  delete(key: string): Promise<void>;
}
export function cacheMeta(raw: unknown): CachedMapMeta | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.mapId !== 'string' ||
    !isMapId(r.mapId) ||
    typeof r.fingerprint !== 'string' ||
    !/^[a-f0-9]{64}$/.test(r.fingerprint) ||
    !isDeliverableMapOrigin(r.origin) ||
    r.key !== `${r.mapId}:${r.fingerprint}:${r.origin}` ||
    r.envelope !== MAP_ENVELOPE_VERSION ||
    typeof r.size !== 'number' ||
    !Number.isSafeInteger(r.size) ||
    r.size < 1 ||
    r.size > MAX_MAP_TRANSFER_TEXT_LENGTH ||
    typeof r.storedAt !== 'number' ||
    !Number.isSafeInteger(r.storedAt) ||
    r.storedAt < 0
  )
    return null;
  return {
    key: `${r.mapId}:${r.fingerprint}:${r.origin}`,
    mapId: r.mapId,
    fingerprint: r.fingerprint,
    origin: r.origin,
    envelope: MAP_ENVELOPE_VERSION,
    storedAt: r.storedAt,
    size: r.size,
  };
}
/** The keys of the newest `MAX_CACHED_MAPS` entries. */
export function retainedCacheKeys(entries: readonly CachedMapMeta[]): ReadonlySet<string> {
  const ordered = [...entries].sort(
    (a, b) => b.storedAt - a.storedAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
  return new Set(ordered.slice(0, MAX_CACHED_MAPS).map((entry) => entry.key));
}
const META = 'meta';
const BYTES = 'bytes';
const open = () =>
  openDb('open-northland-verified-maps', (db) => {
    db.createObjectStore(META);
    db.createObjectStore(BYTES);
  });
export function browserMapCacheStorage(): MapCacheStorage {
  return {
    async list() {
      const db = await open();
      try {
        const txn = db.transaction(META, 'readonly');
        const req = txn.objectStore(META).getAll();
        await completed(txn);
        return req.result;
      } finally {
        db.close();
      }
    },
    async read(key) {
      const db = await open();
      try {
        const txn = db.transaction(BYTES, 'readonly');
        const req = txn.objectStore(BYTES).get(key);
        await completed(txn);
        return req.result;
      } finally {
        db.close();
      }
    },
    async delete(key) {
      const db = await open();
      try {
        const txn = db.transaction([META, BYTES], 'readwrite');
        txn.objectStore(META).delete(key);
        txn.objectStore(BYTES).delete(key);
        await completed(txn);
      } finally {
        db.close();
      }
    },
    async write(meta, bytes) {
      const db = await open();
      try {
        const txn = db.transaction([META, BYTES], 'readwrite');
        const metadata = txn.objectStore(META);
        const payloads = txn.objectStore(BYTES);
        const keys = metadata.getAllKeys();
        const records = metadata.getAll();
        records.onsuccess = () => {
          const entries = records.result
            .map(cacheMeta)
            .filter((entry): entry is CachedMapMeta => entry !== null && entry.key !== meta.key);
          const keep = retainedCacheKeys([...entries, meta]);
          for (const key of keys.result)
            if (typeof key !== 'string' || !keep.has(key)) {
              metadata.delete(key);
              payloads.delete(key);
            }
          if (keep.has(meta.key)) {
            metadata.put(meta, meta.key);
            payloads.put(bytes, meta.key);
          }
        };
        await completed(txn);
      } finally {
        db.close();
      }
    },
  };
}
