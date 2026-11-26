import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import type { RoomView } from '@open-northland/net-protocol';
import { expect, it, vi } from 'vitest';
import { createMapCache } from '../../../src/content/transfer/cache.js';
import {
  type CachedMapMeta,
  cacheMeta,
  MAX_CACHED_MAPS,
  type MapCacheStorage,
  retainedCacheKeys,
} from '../../../src/content/transfer/cache-store.js';
import { encodeMapTransfer } from '../../../src/content/transfer/codec.js';
import { verifyMapDocuments } from '../../../src/content/transfer/documents.js';
import { loadRoomMapDocuments } from '../../../src/content/transfer/reload.js';
import { TINY_FINGERPRINT } from '../../support/catalog-maps.js';
import { tinyTerrainDocument } from '../../support/world-maps.js';

function storage() {
  const entries = new Map<string, { meta: CachedMapMeta; bytes: string }>();
  const store: MapCacheStorage = {
    list: async () => [...entries.values()].map((e) => structuredClone(e.meta)),
    read: async (key) => entries.get(key)?.bytes,
    write: async (meta, bytes) => {
      entries.set(meta.key, { meta, bytes });
    },
    delete: async (key) => {
      entries.delete(key);
    },
  };
  return { store, entries };
}
const handle = () => verifyMapDocuments('island', tinyTerrainDocument(), null);
it('revalidates durable envelopes after recreating the cache and isolates fingerprints/origins', async () => {
  const { store, entries } = storage();
  const map = handle();
  await createMapCache(store, () => 1).write(map, 'user');
  const cache = createMapCache(store);
  expect(
    (await cache.read('island', { fingerprint: map.fingerprint, origin: 'user' }))?.handle.fingerprint,
  ).toBe(map.fingerprint);
  expect(await cache.read('island', { fingerprint: '0'.repeat(64), origin: 'user' })).toBeNull();
  expect(await cache.read('island', { fingerprint: map.fingerprint, origin: 'mod' })).toBeNull();
  const entry = [...entries.values()][0];
  if (entry === undefined) throw Error('missing fixture');
  entry.meta = { ...entry.meta, origin: 'base' as 'user' };
  expect(await cache.read('island')).toBeNull();
});
it('deletes an entry of another envelope version or whose text is not the one its record describes when it first meets it', async () => {
  const { store, entries } = storage();
  const map = handle();
  await createMapCache(store, () => 1).write(map, 'user');
  const [entry] = entries.values();
  if (entry === undefined) throw Error('missing fixture');
  entries.set(entry.meta.key, { ...entry, meta: { ...entry.meta, envelope: 6 as 7 } });
  expect(await createMapCache(store).read('island')).toBeNull();
  expect(entries.size).toBe(0);
  await createMapCache(store, () => 2).write(map, 'user');
  const [written] = entries.values();
  if (written === undefined) throw Error('missing fixture');
  written.bytes = written.bytes.slice(1);
  expect(await createMapCache(store).read('island')).toBeNull();
  expect(entries.size).toBe(0);
});
it('keeps an entry whose decode failed, which may say nothing about its text', async () => {
  const { store, entries } = storage();
  await createMapCache(store, () => 1).write(handle(), 'user');
  const [entry] = entries.values();
  if (entry === undefined) throw Error('missing fixture');
  entry.bytes = 'A'.repeat(entry.bytes.length);
  expect(await createMapCache(store).read('island')).toBeNull();
  expect(entries.size).toBe(1);
});
it('selects newest validated version but skips corrupt metadata and never persists forbidden origins', async () => {
  const { store } = storage();
  const a = handle();
  const b = verifyMapDocuments('island', tinyTerrainDocument(1), null);
  await createMapCache(store, () => 1).write(a, 'user');
  await createMapCache(store, () => 2).write(b, 'user');
  expect((await createMapCache(store).read('island'))?.handle.fingerprint).toBe(b.fingerprint);
  await expect(createMapCache(store).write(a, 'base' as 'user')).rejects.toThrow();
  expect(cacheMeta({ mapId: '../escape' })).toBeNull();
});
it('keeps the newest entries up to the count', () => {
  const meta = (i: number): CachedMapMeta => ({
    key: String(i),
    mapId: 'island',
    fingerprint: '0'.repeat(64),
    origin: 'user',
    envelope: 7,
    storedAt: i,
    size: 1,
  });
  const entries = Array.from({ length: MAX_CACHED_MAPS + 1 }, (_, i) => meta(i));
  expect([...retainedCacheKeys(entries)]).toEqual(['4', '3', '2', '1']);
});
/** A running room whose creator reported the map `fingerprint`. */
function runningRoom(fingerprint: string): RoomView {
  return {
    id: 'r',
    state: 'running',
    creator: 'Host',
    locked: false,
    settings: {
      name: 'r',
      world: { kind: 'map', mapId: 'island' },
      seed: 7,
      rules: NO_RULE_OVERRIDES,
      speed: 1,
      mapOrigin: 'user',
    },
    seats: [],
    members: [
      {
        nick: 'Host',
        seat: 0,
        connected: true,
        compatibility: { map: fingerprint, content: 'c', client: 'b', version: 'dev', protocol: 3 },
        load: null,
        loading: null,
        roundTripMs: null,
        delayTicks: null,
        behindTicks: 0,
      },
    ],
  };
}
it('running reload requires the current room fingerprint and refuses a local protected-map claim', async () => {
  const map = handle();
  const cached = vi.fn(async () => ({ handle: map, origin: 'user' as const }));
  const room = runningRoom(map.fingerprint);
  expect(await loadRoomMapDocuments(room, { local: async () => null, cached, list: async () => [] })).toBe(
    map,
  );
  expect(cached).toHaveBeenCalledWith('island', { fingerprint: map.fingerprint, origin: 'user' });
  cached.mockClear();
  expect(
    await loadRoomMapDocuments(room, {
      local: async () => null,
      cached,
      list: async () => [{ id: 'ISLAND', fingerprint: TINY_FINGERPRINT, minimap: false }],
    }),
  ).toBeNull();
  expect(cached).not.toHaveBeenCalled();
});
it('running reload installs the map the relay serves when nothing else holds it', async () => {
  const map = handle();
  const bytes = await encodeMapTransfer(map, { kind: 'user' });
  const persist = vi.fn(async () => undefined);
  const loaded = await loadRoomMapDocuments(runningRoom(map.fingerprint), {
    local: async () => null,
    cached: async () => null,
    list: async () => [],
    delivered: async () => bytes,
    persist,
  });
  expect(loaded?.fingerprint).toBe(map.fingerprint);
  expect(persist).toHaveBeenCalledWith(loaded, 'user', bytes);
  await expect(
    loadRoomMapDocuments(runningRoom('0'.repeat(64)), {
      local: async () => null,
      cached: async () => null,
      list: async () => [],
      delivered: async () => bytes,
      persist,
    }),
  ).rejects.toThrow();
});
