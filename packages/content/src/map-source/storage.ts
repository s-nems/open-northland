import { isMapFileSuffix, type MapFileSuffix, mapPartHolds } from '@open-northland/map-format';
import type { DesktopMapStore } from '@open-northland/platform/desktop-bridge';
import { completed, openDb } from '@open-northland/platform/idb';
import { localInputFromDesktop, localInputToDesktop } from '../local-import/desktop.js';
import { storedLocalInput } from '../local-import/input.js';
import { localSourceRecord } from '../local-import/source.js';
import {
  type InstallableMap,
  InstalledMapChangedError,
  MapNotTrashedError,
  MapStorageFullError,
  storedRevision,
} from './installed.js';
import type { InstalledMapStorage, KeptFiles, MapWrite, SourceChanges } from './store.js';

const DB_NAME = 'open-northland-installed-maps';
const RECORDS = 'records';
const FILES = 'files';
/** A map's versions, keyed `[mapId, name]`: what a list shows of each, and its zip. Neither a serve
 *  of the map nor the web budget reads them; they leave only with their map. */
export const VERSIONS = 'versions';
export const VERSION_FILES = 'version-files';
/** The schema each store came in with; the database is at the newest. */
const MAP_STORES_SINCE = 1;
const VERSION_STORES_SINCE = 2;
const DB_VERSION = VERSION_STORES_SINCE;

/** The keys of every version of one map. */
export function mapVersionRange(mapId: string): IDBKeyRange {
  // An array sorts after every string, so `[mapId, []]` follows each `[mapId, name]`.
  return IDBKeyRange.bound([mapId], [mapId, []]);
}

const sourceKey = (entryId: string): string => `source:${entryId}`;

const fileKey = (mapId: string, suffix: MapFileSuffix): string => `${mapId}${suffix}`;

/** The keys of every file of one map. */
function mapFileRange(mapId: string): IDBKeyRange {
  const prefix = `${mapId}.`;
  return IDBKeyRange.bound(prefix, `${prefix}\uffff`);
}

/** Runs `run` in one transaction over `stores` of the installed maps' database, and answers what it
 *  returned once the transaction completed; a throw aborts it. */
export async function inDb<T>(
  stores: string | string[],
  mode: IDBTransactionMode,
  run: (txn: IDBTransaction) => T,
  durability: IDBTransactionDurability = 'default',
): Promise<T> {
  const db = await openDb(
    DB_NAME,
    (created, from) => {
      if (from < MAP_STORES_SINCE) {
        created.createObjectStore(RECORDS);
        created.createObjectStore(FILES);
      }
      if (from < VERSION_STORES_SINCE) {
        created.createObjectStore(VERSIONS);
        created.createObjectStore(VERSION_FILES);
      }
    },
    DB_VERSION,
  );
  try {
    const txn = db.transaction(stores, mode, { durability });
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

async function idbRecords(): Promise<readonly unknown[]> {
  const request = await inDb(RECORDS, 'readonly', (txn) => txn.objectStore(RECORDS).getAll());
  return request.result;
}

/** Drops the named maps; the versions of each that `put` does not store again go with it. */
function dropInTxn(txn: IDBTransaction, drop: readonly string[], put: readonly MapWrite[]): void {
  const stays = new Set(put.map((map) => map.record.mapId));
  for (const mapId of drop) {
    txn.objectStore(RECORDS).delete(mapId);
    txn.objectStore(FILES).delete(mapFileRange(mapId));
    if (stays.has(mapId)) continue;
    txn.objectStore(VERSIONS).delete(mapVersionRange(mapId));
    txn.objectStore(VERSION_FILES).delete(mapVersionRange(mapId));
  }
}

function putInTxn(txn: IDBTransaction, { record, files }: InstallableMap): void {
  for (const [suffix, bytes] of files) txn.objectStore(FILES).put(bytes, fileKey(record.mapId, suffix));
  txn.objectStore(RECORDS).put(record, record.mapId);
}

/** Writes `map` over the stored map, which must be at `keep.revision` and hold every kept file: its
 *  files neither written nor kept go. Reads and writes share the transaction, so no other write lands
 *  between them; `refuse` aborts it instead. */
function replaceInTxn(
  txn: IDBTransaction,
  map: InstallableMap,
  keep: KeptFiles,
  refuse: (reason: unknown) => void,
): void {
  const { mapId } = map.record;
  const stored = txn.objectStore(RECORDS).get(mapId);
  const keys = txn.objectStore(FILES).getAllKeys(mapFileRange(mapId));
  keys.onsuccess = () => {
    try {
      const present = new Set(keys.result);
      if (
        storedRevision(stored.result) !== keep.revision ||
        keep.suffixes.some((suffix) => !present.has(fileKey(mapId, suffix)))
      ) {
        refuse(new InstalledMapChangedError());
        return;
      }
      const listed = new Set([...map.files.keys(), ...keep.suffixes].map((suffix) => fileKey(mapId, suffix)));
      for (const key of present)
        if (typeof key === 'string' && !listed.has(key)) txn.objectStore(FILES).delete(key);
      putInTxn(txn, map);
    } catch (error) {
      refuse(error);
    }
  };
}

const storedBytes = (value: unknown): Uint8Array | null =>
  value instanceof Uint8Array ? value : value instanceof ArrayBuffer ? new Uint8Array(value) : null;

/** Whether a write failed because the browser is out of room. */
export const quotaExceeded = (error: unknown): boolean =>
  error instanceof DOMException && error.name === 'QuotaExceededError';

/** The error a browser out of room reaches the page as, else the failure itself. */
const storageFailure = (error: unknown): unknown =>
  quotaExceeded(error) ? new MapStorageFullError({ cause: error }) : error;

function sourceChanges(txn: IDBTransaction, changes: SourceChanges): void {
  for (const entryId of changes.drop) {
    txn.objectStore(RECORDS).delete(sourceKey(entryId));
    txn.objectStore(FILES).delete(sourceKey(entryId));
  }
  if (changes.put !== undefined) {
    const { record, input } = changes.put;
    txn.objectStore(RECORDS).put(record, sourceKey(record.entryId));
    txn.objectStore(FILES).put(input, sourceKey(record.entryId));
  }
}

/** The web build's storage: records and files in one IndexedDB, committed in one transaction; a map
 *  that leaves takes its versions along. */
export function browserInstalledMapStorage(): InstalledMapStorage {
  return {
    records: idbRecords,
    async readSource(entryId) {
      const requests = await inDb([RECORDS, FILES], 'readonly', (txn) => ({
        record: txn.objectStore(RECORDS).get(sourceKey(entryId)),
        input: txn.objectStore(FILES).get(sourceKey(entryId)),
      }));
      const record = localSourceRecord(requests.record.result);
      const input = storedLocalInput(requests.input.result);
      return record === null || input === null ? null : { record, input };
    },
    async readMap(mapId, part = 'whole') {
      const requests = await inDb([RECORDS, FILES], 'readonly', (txn) => {
        const store = txn.objectStore(FILES);
        const keys = store.getAllKeys(mapFileRange(mapId));
        const values: (readonly [MapFileSuffix, IDBRequest])[] = [];
        keys.onsuccess = () => {
          for (const key of keys.result) {
            const suffix = typeof key === 'string' ? key.slice(mapId.length) : null;
            if (isMapFileSuffix(suffix) && mapPartHolds(part, suffix)) values.push([suffix, store.get(key)]);
          }
        };
        return { record: txn.objectStore(RECORDS).get(mapId), values };
      });
      const files = new Map<MapFileSuffix, Uint8Array>();
      for (const [suffix, request] of requests.values) {
        const bytes = storedBytes(request.result);
        if (bytes !== null) files.set(suffix, bytes);
      }
      return { record: requests.record.result, files };
    },
    async fileSuffixes() {
      const request = await inDb(FILES, 'readonly', (txn) => txn.objectStore(FILES).getAllKeys());
      const present = new Map<string, Set<MapFileSuffix>>();
      for (const key of request.result) {
        if (typeof key !== 'string') continue;
        // A map id holds no dot, so a file's suffix starts at the key's first one.
        const dot = key.indexOf('.');
        const suffix = dot < 0 ? null : key.slice(dot);
        if (!isMapFileSuffix(suffix)) continue;
        const mapId = key.slice(0, dot);
        const held = present.get(mapId) ?? new Set<MapFileSuffix>();
        held.add(suffix);
        present.set(mapId, held);
      }
      return present;
    },
    async readFile(mapId, suffix) {
      const request = await inDb(FILES, 'readonly', (txn) =>
        txn.objectStore(FILES).get(fileKey(mapId, suffix)),
      );
      return storedBytes(request.result);
    },
    async commit(drop, put, sources) {
      let refusal: unknown;
      // A write that keeps a stored map's files is an author's save: it completes only once on the
      // device, so a power cut cannot bring back the map before it.
      const durability = put.some((map) => map.keep !== undefined) ? 'strict' : 'default';
      try {
        await inDb(
          [RECORDS, FILES, VERSIONS, VERSION_FILES],
          'readwrite',
          (txn) => {
            const refuse = (reason: unknown) => {
              refusal ??= reason;
              try {
                txn.abort();
              } catch {
                /* The transaction may already have aborted. */
              }
            };
            dropInTxn(txn, drop, put);
            sourceChanges(txn, sources);
            for (const map of put)
              if (map.keep === undefined) putInTxn(txn, map);
              else replaceInTxn(txn, map, map.keep, refuse);
          },
          durability,
        );
      } catch (error) {
        throw storageFailure(refusal ?? error);
      }
    },
  };
}

/** The shell commits metadata and file generations together, outside browser quota. */
export function desktopInstalledMapStorage(maps: DesktopMapStore): InstalledMapStorage {
  return {
    records: () => maps.list(),
    async readMap(mapId, part = 'whole') {
      const snapshot = await maps.readMap(mapId, part);
      const files = new Map<MapFileSuffix, Uint8Array>();
      for (const [suffix, bytes] of snapshot.files) if (isMapFileSuffix(suffix)) files.set(suffix, bytes);
      return { record: snapshot.record, files };
    },
    async readFile(mapId, suffix) {
      return maps.readFile(mapId, suffix);
    },
    // The shell writes a map's files before the manifest that lists them; telling a file lost since
    // takes reading the disk.
    fileSuffixes: async () => null,
    async readSource(entryId) {
      const source = await maps.readSource(entryId);
      if (source === null) return null;
      const record = localSourceRecord(source.record);
      if (record === null) return null;
      return { record, input: localInputFromDesktop(source.input) };
    },
    async commit(drop, put, sources) {
      const outcome = await maps.commit(
        drop,
        put.map(({ record, files, keep }) => ({
          record,
          files: [...files],
          ...(keep === undefined ? {} : { keep }),
        })),
        {
          drop: sources.drop,
          ...(sources.put === undefined
            ? {}
            : { put: { record: sources.put.record, input: await localInputToDesktop(sources.put.input) } }),
          ...(sources.expected === undefined ? {} : { expected: sources.expected }),
        },
      );
      if (outcome === 'full') throw new MapStorageFullError();
      if (outcome === 'changed') throw new InstalledMapChangedError();
      if (outcome === 'notTrashed') throw new MapNotTrashedError();
    },
  };
}
