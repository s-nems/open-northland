import { quotaExceeded } from '@open-northland/content/map-source/storage';
import type { MapContentNames } from '@open-northland/map-format';
import { completed, openDb } from '@open-northland/platform/idb';

/** What a list shows of a saved fragment, without its files. */
export interface FragmentEntry {
  /** A lowercase UUID v4, the id of the map that carries the fragment unless another fragment held it. */
  readonly id: string;
  readonly name: string;
  /** Its size in cells. */
  readonly columns: number;
  readonly rows: number;
  /** Ms since the epoch. */
  readonly madeAt: number;
  /** The bytes of its zip. */
  readonly size: number;
}

/** A fragment as it is stored: its entry, the zip of the map that carries it, and its picture as a
 *  PNG, null where none was drawn. */
export interface StoredFragment {
  readonly entry: FragmentEntry;
  readonly zip: Uint8Array;
  readonly picture: Uint8Array | null;
}

/** What the store holds: the fragments this build reads, the newest made first, and the ids of those
 *  it does not, which stay stored and can still be written to a file. */
export interface FragmentList {
  readonly entries: readonly FragmentEntry[];
  readonly unread: readonly string[];
}

/** How a write ended: stored, refused for want of room, or failed otherwise. */
export type FragmentPut = 'stored' | 'full' | 'failed';

/**
 * The author's saved fragments, shared by every map the editor opens on this device. They are the
 * author's own files: a record this build does not read stays stored with its files.
 */
export interface FragmentStore {
  list(): Promise<FragmentList>;
  /** Stores `fragment` under its id, in place of one held there. Never rejects. */
  put(fragment: StoredFragment): Promise<FragmentPut>;
  /** The whole of fragment `id`, null for an id the store holds nothing readable under. */
  read(id: string): Promise<StoredFragment | null>;
  /** The zip stored under `id`, also of a fragment whose record this build does not read. */
  zip(id: string): Promise<Uint8Array | null>;
  /** The picture of fragment `id` alone, which a list shows without reading a zip. */
  picture(id: string): Promise<Uint8Array | null>;
  remove(id: string): Promise<boolean>;
}

/** The fragments a session works with, and the names of the running content one is read against. */
export interface SavedFragments {
  readonly store: FragmentStore;
  readonly names: MapContentNames;
}

const DB_NAME = 'open-northland-fragments';
const RECORDS = 'records';
const ZIPS = 'zips';
const PICTURES = 'pictures';
const STORES = [RECORDS, ZIPS, PICTURES];

/** The layout of a stored record. A reader lists this one and an older one lifted through
 *  `FRAGMENT_RECORD_STEPS`; a record of another stays stored, unlisted. */
const FRAGMENT_RECORD_VERSION = 1;

/** One step: a stored record's entry of layout `from`, as JSON, in the layout of `from + 1`. */
interface FragmentRecordStep {
  readonly from: number;
  readonly lift: (entry: Readonly<Record<string, unknown>>) => Record<string, unknown>;
}

/** The step from each older layout, oldest first: a bump of `FRAGMENT_RECORD_VERSION` adds the one
 *  from the layout before, so no author's fragment is lost to it. */
const FRAGMENT_RECORD_STEPS: readonly FragmentRecordStep[] = [];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** The entry a stored record holds, lifted from an older layout; null for a record of a layout this
 *  build does not read, or one not well formed. */
function storedEntry(raw: unknown): FragmentEntry | null {
  if (!isRecord(raw) || !isCount(raw.version) || raw.version > FRAGMENT_RECORD_VERSION) return null;
  let entry: unknown = raw.entry;
  for (let from = raw.version; from < FRAGMENT_RECORD_VERSION; from++) {
    const step = FRAGMENT_RECORD_STEPS.find((each) => each.from === from);
    if (step === undefined || !isRecord(entry)) return null;
    entry = step.lift(entry);
  }
  if (!isRecord(entry)) return null;
  const { id, name, columns, rows, madeAt, size } = entry;
  if (typeof id !== 'string' || typeof name !== 'string') return null;
  if (!isCount(columns) || !isCount(rows) || !isCount(madeAt) || !isCount(size)) return null;
  return { id, name, columns, rows, madeAt, size };
}

const bytesOf = (value: unknown): Uint8Array | null =>
  value instanceof Uint8Array ? value : value instanceof ArrayBuffer ? new Uint8Array(value) : null;

/** A view keeps only its own bytes: a clone of it would carry its whole buffer. */
const ownBytes = (bytes: Uint8Array): Uint8Array =>
  bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();

/** The newest made first; a tie by id, so the order never depends on how the store listed them. */
const newestFirst = (a: FragmentEntry, b: FragmentEntry): number =>
  b.madeAt - a.madeAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Runs `run` in one transaction over the fragments' database and answers what it returned once the
 *  transaction completed. */
async function inFragments<T>(mode: IDBTransactionMode, run: (txn: IDBTransaction) => T): Promise<T> {
  const db = await openDb(DB_NAME, (created) => {
    for (const store of STORES) created.createObjectStore(store);
  });
  try {
    // A fragment is the author's copy to use again: a write completes only once on the device.
    const txn = db.transaction(STORES, mode, { durability: mode === 'readwrite' ? 'strict' : 'default' });
    const done = completed(txn);
    const result = run(txn);
    await done;
    return result;
  } finally {
    db.close();
  }
}

/** The fragments in the page's IndexedDB: a record of what a list shows, the zip and the picture
 *  apart, so a list reads neither. */
export function browserFragmentStore(): FragmentStore {
  return {
    async list() {
      const [records, keys] = await inFragments('readonly', (txn) => [
        txn.objectStore(RECORDS).getAll(),
        txn.objectStore(RECORDS).getAllKeys(),
      ]);
      const entries: FragmentEntry[] = [];
      const unread: string[] = [];
      for (const [at, raw] of records.result.entries()) {
        const entry = storedEntry(raw);
        const key = keys.result[at];
        if (entry !== null) entries.push(entry);
        else if (typeof key === 'string') unread.push(key);
      }
      return { entries: entries.sort(newestFirst), unread };
    },
    async put({ entry, zip, picture }) {
      try {
        await inFragments('readwrite', (txn) => {
          txn.objectStore(RECORDS).put({ version: FRAGMENT_RECORD_VERSION, entry }, entry.id);
          txn.objectStore(ZIPS).put(ownBytes(zip), entry.id);
          if (picture === null) txn.objectStore(PICTURES).delete(entry.id);
          else txn.objectStore(PICTURES).put(ownBytes(picture), entry.id);
        });
        return 'stored';
      } catch (error) {
        return quotaExceeded(error) ? 'full' : 'failed';
      }
    },
    async read(id) {
      const [record, zip, picture] = await inFragments('readonly', (txn) => [
        txn.objectStore(RECORDS).get(id),
        txn.objectStore(ZIPS).get(id),
        txn.objectStore(PICTURES).get(id),
      ]);
      const entry = storedEntry(record.result);
      const bytes = bytesOf(zip.result);
      return entry === null || bytes === null
        ? null
        : { entry, zip: bytes, picture: bytesOf(picture.result) };
    },
    async zip(id) {
      const request = await inFragments('readonly', (txn) => txn.objectStore(ZIPS).get(id));
      return bytesOf(request.result);
    },
    async picture(id) {
      const request = await inFragments('readonly', (txn) => txn.objectStore(PICTURES).get(id));
      return bytesOf(request.result);
    },
    async remove(id) {
      try {
        await inFragments('readwrite', (txn) => {
          for (const store of STORES) txn.objectStore(store).delete(id);
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}
