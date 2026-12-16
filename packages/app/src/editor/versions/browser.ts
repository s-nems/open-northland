import {
  inDb,
  mapVersionRange,
  quotaExceeded,
  VERSION_FILES,
  VERSIONS,
} from '@open-northland/content/map-source/storage';
import {
  AUTO_VERSION_REASONS,
  type AutoVersionReason,
  autoVersionName,
  freeVersionName,
  type MapVersionEntry,
  manualVersionName,
  mapZipVersion,
} from '@open-northland/map-import/map-versions';
import { type MapVersionStore, newestFirst } from './store.js';

/** The layout of a stored version's record. A reader lists this one and an older one lifted through
 *  `VERSION_RECORD_STEPS`; a record of another stays stored, unlisted, and leaves only with its map. */
const VERSION_RECORD_VERSION = 2;

/** One step: a stored record's entry of layout `from`, as JSON, in the layout of `from + 1`. */
interface VersionRecordStep {
  readonly from: number;
  readonly lift: (entry: Readonly<Record<string, unknown>>) => Record<string, unknown>;
}

/** The step from each older layout, oldest first: a bump of `VERSION_RECORD_VERSION` adds the one
 *  from the layout before. */
const VERSION_RECORD_STEPS: readonly VersionRecordStep[] = [
  // Layout 2 holds the description given with the label; no map of layout 1's builds held one.
  { from: 1, lift: (entry) => ({ ...entry, description: null }) },
];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const isReason = (value: unknown): value is AutoVersionReason =>
  AUTO_VERSION_REASONS.some((reason) => reason === value);
const orNull = <T>(value: unknown, is: (value: unknown) => value is T): T | null | undefined =>
  value === null ? null : is(value) ? value : undefined;
const isText = (value: unknown): value is string => typeof value === 'string';

/** The entry of `raw`, a stored record, lifted to this layout; null for a newer layout, one no step
 *  lifts, or a record that holds no entry. */
function liftedEntry(raw: unknown): Readonly<Record<string, unknown>> | null {
  if (!isRecord(raw) || !isCount(raw.version) || raw.version > VERSION_RECORD_VERSION || !isRecord(raw.entry))
    return null;
  let entry: Readonly<Record<string, unknown>> = raw.entry;
  for (let from = raw.version; from < VERSION_RECORD_VERSION; from++) {
    const step = VERSION_RECORD_STEPS.find((each) => each.from === from);
    if (step === undefined) return null;
    entry = step.lift(entry);
  }
  return entry;
}

/** The entry a stored record holds, lifted from an older layout; null for a record of a layout this
 *  build does not read, or one not well formed. */
function storedEntry(raw: unknown): MapVersionEntry | null {
  const entry = liftedEntry(raw);
  if (entry === null) return null;
  const kind =
    entry.kind === 'manual'
      ? ({ kind: 'manual' } as const)
      : entry.kind === 'auto' && isReason(entry.reason)
        ? ({ kind: 'auto', reason: entry.reason } as const)
        : null;
  const label = orNull(entry.label, isText);
  const description = orNull(entry.description, isText);
  const revision = orNull(entry.revision, isCount);
  const savedAt = orNull(entry.savedAt, isCount);
  const { name, madeAt, size, release, mapFormat } = entry;
  if (
    kind === null ||
    label === undefined ||
    description === undefined ||
    revision === undefined ||
    savedAt === undefined ||
    typeof name !== 'string' ||
    typeof release !== 'string' ||
    !isCount(madeAt) ||
    !isCount(size) ||
    !isCount(mapFormat)
  )
    return null;
  return { ...kind, name, label, description, revision, savedAt, release, mapFormat, madeAt, size };
}

/** The names a map's versions are stored under, from their `[mapId, name]` keys. */
const namesOf = (keys: readonly IDBValidKey[]): string[] =>
  keys.flatMap((key) => (Array.isArray(key) && typeof key[1] === 'string' ? [key[1]] : []));

/** The web build's versions: in the installed maps' database, a record of what a list shows and the
 *  zip apart, so a list never reads a zip. */
export function browserMapVersionStore(): MapVersionStore {
  return {
    async list(mapId) {
      const request = await inDb(VERSIONS, 'readonly', (txn) =>
        txn.objectStore(VERSIONS).getAll(mapVersionRange(mapId)),
      );
      return request.result
        .flatMap((raw: unknown) => {
          const entry = storedEntry(raw);
          return entry === null ? [] : [entry];
        })
        .sort(newestFirst);
    },
    async put(mapId, kind, zip, madeAt) {
      const facts = await mapZipVersion(zip);
      if (facts === null || facts.mapId !== mapId)
        return { kind: 'failed', message: 'A version is the zip of its own map' };
      const { mapId: _, title, ...described } = facts;
      const wanted =
        kind.kind === 'manual'
          ? manualVersionName(title, described.label, described.revision)
          : autoVersionName(new Date(madeAt), kind.reason);
      let made: MapVersionEntry | undefined;
      // A throw in a request's handler aborts the transaction, which then reports only the abort.
      let refusal: unknown;
      try {
        await inDb(
          [VERSIONS, VERSION_FILES],
          'readwrite',
          (txn) => {
            // The names taken and the write share the transaction, so no other version takes the name.
            const keys = txn.objectStore(VERSIONS).getAllKeys(mapVersionRange(mapId));
            keys.onsuccess = () => {
              try {
                const name = freeVersionName(wanted, namesOf(keys.result));
                const entry: MapVersionEntry = { ...kind, ...described, name, madeAt, size: zip.byteLength };
                txn.objectStore(VERSIONS).put({ version: VERSION_RECORD_VERSION, entry }, [mapId, name]);
                // A view keeps only its own bytes: a clone of it would carry its whole buffer.
                const bytes = zip.byteLength === zip.buffer.byteLength ? zip : zip.slice();
                txn.objectStore(VERSION_FILES).put(bytes, [mapId, name]);
                made = entry;
              } catch (error) {
                refusal = error;
                txn.abort();
              }
            };
          },
          // A version is the author's copy to go back to: it completes only once on the device.
          'strict',
        );
      } catch (error) {
        const cause = refusal ?? error;
        return quotaExceeded(cause) ? { kind: 'full' } : { kind: 'failed', message: String(cause) };
      }
      return made === undefined
        ? { kind: 'failed', message: 'The version was not stored' }
        : { kind: 'made', version: made };
    },
    async read(mapId, name) {
      const request = await inDb(VERSION_FILES, 'readonly', (txn) =>
        txn.objectStore(VERSION_FILES).get([mapId, name]),
      );
      const value: unknown = request.result;
      return value instanceof Uint8Array
        ? value
        : value instanceof ArrayBuffer
          ? new Uint8Array(value)
          : null;
    },
    async remove(mapId, name) {
      try {
        await inDb([VERSIONS, VERSION_FILES], 'readwrite', (txn) => {
          txn.objectStore(VERSIONS).delete([mapId, name]);
          txn.objectStore(VERSION_FILES).delete([mapId, name]);
        });
        return 'removed';
      } catch {
        return 'failed';
      }
    },
  };
}
