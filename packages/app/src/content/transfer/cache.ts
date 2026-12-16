import { diag } from '@open-northland/platform/log';
import {
  browserMapCacheStorage,
  type CachedMapMeta,
  cacheMeta,
  type MapCacheStorage,
} from './cache-store.js';
import { type DeliverableMapOrigin, decodeMapTransfer, encodeMapTransfer } from './codec.js';
import type { VerifiedMapDocuments } from './documents.js';
import { MAP_ENVELOPE_VERSION } from './envelope.js';

const origins = new WeakMap<VerifiedMapDocuments, DeliverableMapOrigin>();
export function persistedMapOrigin(handle: VerifiedMapDocuments): DeliverableMapOrigin | undefined {
  return origins.get(handle);
}

export interface PersistedMap {
  readonly handle: VerifiedMapDocuments;
  readonly origin: DeliverableMapOrigin;
}
/** What a cached copy must match; without a fingerprint the newest copy of that origin is read. */
export interface PersistedMapExpected {
  readonly fingerprint?: string;
  readonly origin: DeliverableMapOrigin;
}
/** Whether `entry` is a copy `expected` accepts; without a fingerprint the newest copy of the origin. */
function matches(entry: CachedMapMeta, expected: PersistedMapExpected | undefined): boolean {
  return (
    expected === undefined ||
    ((expected.fingerprint === undefined || entry.fingerprint === expected.fingerprint) &&
      entry.origin === expected.origin)
  );
}

export function createMapCache(storage: MapCacheStorage, now: () => number = Date.now) {
  const forget = async (raw: unknown): Promise<void> => {
    const key = typeof raw === 'object' && raw !== null ? Reflect.get(raw, 'key') : undefined;
    if (typeof key === 'string') await storage.delete(key);
  };
  return {
    async read(mapId: string, expected?: PersistedMapExpected): Promise<PersistedMap | null> {
      const entries: CachedMapMeta[] = [];
      for (const raw of await storage.list()) {
        const entry = cacheMeta(raw);
        // An entry of another envelope version, or one this build cannot read, goes when first met.
        if (entry === null) await forget(raw);
        else if (entry.mapId === mapId && matches(entry, expected)) entries.push(entry);
      }
      entries.sort((a, b) => b.storedAt - a.storedAt);
      for (const entry of entries) {
        const bytes = await storage.read(entry.key);
        // A text that is not the one its record describes goes; it never becomes boot input.
        if (typeof bytes !== 'string' || bytes.length !== entry.size) {
          await storage.delete(entry.key);
          continue;
        }
        try {
          const handle = await decodeMapTransfer(bytes, {
            mapId,
            fingerprint: entry.fingerprint,
            provenance: { kind: entry.origin },
          });
          origins.set(handle, entry.origin);
          return { handle, origin: entry.origin };
        } catch {
          // A decode that failed never becomes boot input; the entry stays, since a failure such as
          // running out of memory says nothing about the text.
        }
      }
      return null;
    },
    /** `encoded` is the transfer text `handle` was decoded from, kept instead of encoding it again. */
    async write(handle: VerifiedMapDocuments, origin: DeliverableMapOrigin, encoded?: string): Promise<void> {
      const bytes = encoded ?? (await encodeMapTransfer(handle, { kind: origin }));
      await storage.write(
        {
          key: `${handle.mapId}:${handle.fingerprint}:${origin}`,
          mapId: handle.mapId,
          fingerprint: handle.fingerprint,
          origin,
          envelope: MAP_ENVELOPE_VERSION,
          storedAt: now(),
          size: bytes.length,
        },
        bytes,
      );
    },
  };
}
const browserCache = createMapCache(browserMapCacheStorage());
export async function loadPersistedMap(
  mapId: string,
  expected?: PersistedMapExpected,
): Promise<PersistedMap | null> {
  try {
    return await browserCache.read(mapId, expected);
  } catch (error) {
    diag.warn('content', 'Map cache unavailable', { error: String(error) });
    return null;
  }
}
export async function persistVerifiedMap(
  handle: VerifiedMapDocuments,
  origin: DeliverableMapOrigin,
  encoded?: string,
): Promise<void> {
  try {
    await browserCache.write(handle, origin, encoded);
  } catch (error) {
    diag.warn('content', 'Map cache could not retain downloaded map', { error: String(error) });
  }
}
