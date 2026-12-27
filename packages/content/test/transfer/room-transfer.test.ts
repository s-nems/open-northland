import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { type RoomView, TRANSFER_REQUEST_COOLDOWN_MS } from '@open-northland/net-protocol';
import { expect, it, vi } from 'vitest';
import type { FilmLeftOut } from '../../src/transfer/envelope.js';
import {
  createRoomMapTransfer,
  type EnvelopeWriter,
  encodeMapTransfer,
  IN_THREAD_ENVELOPES,
  verifyMapDocuments,
} from '../../src/transfer/index.js';
import {
  MAP_DELIVERY_PATIENCE_MS,
  MapFilesDamagedError,
  MapFilmsLeftOutError,
  MapNotDeliveredError,
} from '../../src/transfer/room.js';
import { metaDocument, TINY_FINGERPRINT } from '../support/catalog-maps.js';
import {
  documents,
  file,
  filesMeta,
  filmAsset,
  filmOf,
  PICTURE,
  pictureAsset,
  wire,
} from '../support/map-envelope.js';
import { tinyTerrainDocument } from '../support/world-maps.js';

/** Checks a settling promise at once, not at the 50 ms default. */
const SOON = { interval: 1 };

const MAP = tinyTerrainDocument();
const handle = verifyMapDocuments('island', MAP, null);
function room(): RoomView {
  return {
    id: 'room1',
    state: 'lobby',
    creator: 'Host',
    locked: false,
    settings: {
      name: 'room',
      world: { kind: 'map', mapId: 'island' },
      seed: 1,
      rules: { ...NO_RULE_OVERRIDES, fog: 1, needs: false },
      speed: 1,
      mapOrigin: 'user',
    },
    seats: [],
    members: [
      {
        nick: 'Host',
        seat: 0,
        connected: true,
        compatibility: {
          content: 'content',
          map: handle.fingerprint,
          client: 'build',
          version: 'dev',
          protocol: 2,
        },
        load: null,
        loading: null,
        roundTripMs: null,
        delayTicks: null,
        behindTicks: 0,
      },
      {
        nick: 'Guest',
        seat: 1,
        connected: true,
        compatibility: { content: 'content', map: null, client: 'build', version: 'dev', protocol: 2 },
        load: null,
        loading: null,
        roundTripMs: null,
        delayTicks: null,
        behindTicks: 0,
      },
    ],
  };
}
function transport(local: boolean, kind = 'user'): typeof fetch {
  return async (input) => {
    const path = String(input);
    if (path === '/maps-index.json')
      return new Response(
        JSON.stringify(
          local
            ? [
                {
                  id: 'island',
                  fingerprint: TINY_FINGERPRINT,
                  minimap: false,
                  provenance: { kind, folder: 'UserMaps/island' },
                },
              ]
            : [],
        ),
      );
    return local && path === '/maps/island.terrain.json'
      ? new Response(JSON.stringify(MAP))
      : new Response('', { status: 404 });
  };
}
function setup(local = false, nick = 'Guest', fetchImpl = transport(local)) {
  const client = { nick, sendBlob: vi.fn(), requestMap: vi.fn() };
  const onVerified = vi.fn();
  const onError = vi.fn();
  const transfer = createRoomMapTransfer({
    client,
    onVerified,
    onError,
    fetchImpl,
    cacheRead: async () => null,
    cacheWrite: async () => undefined,
  });
  return { client, onVerified, onError, transfer };
}
const blob = {
  kind: 'blob',
  type: 'map',
  from: 'Host',
  tick: null,
  bytes: await encodeMapTransfer(handle, { kind: 'user' }),
} as const;

it('requests a missing user map and retains only creator-verified bytes', async () => {
  const s = setup();
  s.transfer.observe(room());
  await vi.waitFor(() => expect(s.client.requestMap).toHaveBeenCalledOnce(), SOON);
  s.transfer.observeBlob({ ...blob, from: 'Other' });
  expect(s.transfer.verified()).toBeNull();
  expect(s.onError).toHaveBeenCalledOnce();
  s.transfer.observeBlob(blob);
  await vi.waitFor(() => expect(s.transfer.verified()?.fingerprint).toBe(handle.fingerprint), SOON);
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenLastCalledWith(s.transfer.verified()), SOON);
  s.transfer.observeBlob(blob);
  expect(s.onError).toHaveBeenCalledOnce();
  s.transfer.dispose();
});
it('never requests missing maps with unknown room origin and retries corrupt delivery', async () => {
  const blocked = setup();
  const forbidden = room();
  delete (forbidden.settings as { mapOrigin?: string }).mapOrigin;
  blocked.transfer.observe(forbidden);
  await vi.waitFor(() => expect(blocked.onVerified).toHaveBeenCalled(), SOON);
  expect(blocked.client.requestMap).not.toHaveBeenCalled();
  blocked.transfer.dispose();
  const s = setup();
  s.transfer.observe(room());
  await vi.waitFor(() => expect(s.client.requestMap).toHaveBeenCalledOnce(), SOON);
  s.transfer.observeBlob({ ...blob, bytes: 'bad' });
  expect(s.transfer.verified()).toBeNull();
  await vi.waitFor(() => expect(s.onError).toHaveBeenCalledOnce(), SOON);
  s.transfer.retry();
  await vi.waitFor(() => expect(s.client.requestMap).toHaveBeenCalledTimes(2), SOON);
  s.transfer.observeBlob(blob);
  await vi.waitFor(() => expect(s.transfer.verified()).not.toBeNull(), SOON);
  s.transfer.dispose();
});
it('creator uploads one copy for every request, and only when the local catalog permits delivery', async () => {
  const s = setup(true, 'Host');
  s.transfer.observe(room());
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenCalled(), SOON);
  // Every page serves a map its own index lists, so nothing goes up before someone asks.
  expect(s.client.sendBlob).not.toHaveBeenCalled();
  for (const from of ['Guest', 'Guest2', 'Guest3', 'Guest4'])
    s.transfer.observeBlob({ kind: 'mapRequest', from });
  // One copy, to the first who asked, which the relay keeps and serves the others.
  await vi.waitFor(() =>
    expect(s.client.sendBlob).toHaveBeenCalledWith({
      type: 'map',
      to: 'Guest',
      tick: null,
      bytes: blob.bytes,
    }),
  );
  s.transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(s.client.sendBlob).toHaveBeenCalledOnce();
  s.transfer.dispose();
  const denied = setup(true, 'Host', transport(true, 'unknown'));
  denied.transfer.observe(room());
  await vi.waitFor(() => expect(denied.onVerified).toHaveBeenCalled(), SOON);
  denied.transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  expect(denied.client.sendBlob).not.toHaveBeenCalled();
  denied.transfer.dispose();
});
it('uploads its map again after the room replaces the world', async () => {
  const base = transport(true);
  const fetchImpl: typeof fetch = async (input, init) => {
    const path = String(input);
    if (path === '/maps-index.json')
      return Response.json([
        {
          id: 'island',
          fingerprint: TINY_FINGERPRINT,
          minimap: false,
          provenance: { kind: 'user', folder: 'UserMaps/island' },
        },
        {
          id: 'other',
          fingerprint: TINY_FINGERPRINT,
          minimap: false,
          provenance: { kind: 'user', folder: 'UserMaps/other' },
        },
      ]);
    if (path === '/maps/other.terrain.json') return new Response(JSON.stringify(MAP));
    if (path.startsWith('/maps/other.')) return new Response('', { status: 404 });
    return base(input, init);
  };
  const s = setup(true, 'Host', fetchImpl);
  s.transfer.observe(room());
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenCalled());
  s.transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  await vi.waitFor(() => expect(s.client.sendBlob).toHaveBeenCalledOnce());
  // A refused addressed copy switches to deposits; a replaced world must address the new map again.
  s.transfer.observeBlob({ kind: 'rejected', of: 'blob', reason: { code: 'noRecipient', nick: 'Guest' } });
  await vi.waitFor(() => expect(s.client.sendBlob).toHaveBeenCalledTimes(2));
  expect(s.client.sendBlob).toHaveBeenLastCalledWith(expect.objectContaining({ to: 'Host' }));
  const baseRoom = room();
  const moved = {
    ...baseRoom,
    settings: { ...baseRoom.settings, world: { kind: 'map' as const, mapId: 'other' } },
  };
  s.transfer.observe(moved);
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenCalledTimes(2));
  s.transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  await vi.waitFor(() => expect(s.client.sendBlob).toHaveBeenCalledTimes(3));
  expect(s.client.sendBlob).toHaveBeenLastCalledWith(expect.objectContaining({ to: 'Guest' }));
  s.transfer.dispose();
});

it('drops completion after leave or a new room even when fetch ignores abort', async () => {
  let release: () => void = () => undefined;
  const barrier = new Promise<void>((resolve) => {
    release = resolve;
  });
  const original = transport(true);
  const fetchImpl: typeof fetch = async (input, init) => {
    await barrier;
    return original(input, init);
  };
  const s = setup(true, 'Guest', fetchImpl);
  s.transfer.observe(room());
  s.transfer.observe(null);
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(s.onVerified).not.toHaveBeenCalled();
  expect(s.transfer.verified()).toBeNull();
  expect(s.onError).not.toHaveBeenCalled();
  s.transfer.dispose();
});

it('uses creation-time verified documents instead of reloading a changed local map', async () => {
  const fetchImpl: typeof fetch = async (input) => {
    if (String(input) === '/maps-index.json') return transport(true)(input);
    throw new Error('map documents must not be fetched again');
  };
  const s = setup(true, 'Host', fetchImpl);
  s.transfer.prepare(handle);
  s.transfer.observe(room());
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenCalledWith(handle), SOON);
  s.transfer.retry();
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenCalledTimes(2), SOON);
  expect(s.onError).not.toHaveBeenCalled();
  s.transfer.dispose();
});

it('vetoes delivery of a locally known unknown-origin map even when its id casing differs', async () => {
  const fetchImpl: typeof fetch = async (input) =>
    String(input) === '/maps-index.json'
      ? new Response(
          JSON.stringify([
            {
              id: 'ISLAND',
              fingerprint: TINY_FINGERPRINT,
              minimap: false,
              provenance: { kind: 'unknown', folder: 'Data/maps/island' },
            },
          ]),
        )
      : new Response('', { status: 404 });
  const s = setup(false, 'Guest', fetchImpl);
  s.transfer.observe(room());
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenCalledWith(null), SOON);
  expect(s.client.requestMap).not.toHaveBeenCalled();
  expect(s.onError).toHaveBeenCalled();
  s.transfer.dispose();
});

it('waits for persistence before readiness and drops late persistence completion after leave', async () => {
  let finish: () => void = () => undefined;
  const saved = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const onVerified = vi.fn();
  const onError = vi.fn();
  const client = { nick: 'Guest', sendBlob: vi.fn(), requestMap: vi.fn() };
  const cacheWrite = vi.fn(async () => saved);
  const transfer = createRoomMapTransfer({
    client,
    onVerified,
    onError,
    fetchImpl: transport(false),
    cacheRead: async () => null,
    cacheWrite,
  });
  transfer.observe(room());
  await vi.waitFor(() => expect(client.requestMap).toHaveBeenCalled(), SOON);
  transfer.observeBlob(blob);
  // The delivered text is persisted as it arrived, not encoded a second time.
  await vi.waitFor(
    () => expect(cacheWrite).toHaveBeenCalledWith(transfer.verified(), 'user', blob.bytes),
    SOON,
  );
  expect(onVerified).toHaveBeenLastCalledWith(null);
  transfer.observe(null);
  finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(onVerified).toHaveBeenCalledTimes(1);
  expect(transfer.verified()).toBeNull();
  transfer.dispose();
});

it('retrieves exact cached inputs in a running room without requesting another transfer', async () => {
  const onVerified = vi.fn();
  const client = { nick: 'Guest', sendBlob: vi.fn(), requestMap: vi.fn() };
  const active = { ...room(), state: 'running' as const };
  const cacheRead = vi.fn(async () => ({ handle, origin: 'user' as const }));
  const transfer = createRoomMapTransfer({
    client,
    onVerified,
    onError: vi.fn(),
    fetchImpl: transport(false),
    cacheRead,
  });
  transfer.observe(active);
  await vi.waitFor(() => expect(onVerified).toHaveBeenCalledWith(handle), SOON);
  expect(cacheRead).toHaveBeenCalledWith('island', { fingerprint: handle.fingerprint, origin: 'user' });
  expect(client.requestMap).not.toHaveBeenCalled();
  transfer.dispose();
});

it('asks once more after a copy had time to come down, and gives up with a reason at the patience', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try {
    const s = setup();
    const asks: number[] = [];
    let gaveUpAt: number | null = null;
    s.client.requestMap.mockImplementation(() => asks.push(performance.now()));
    s.onError.mockImplementation(() => {
      gaveUpAt = performance.now();
    });
    s.transfer.observe(room());
    await vi.waitFor(() => expect(asks).toHaveLength(1), SOON);
    await vi.advanceTimersByTimeAsync(MAP_DELIVERY_PATIENCE_MS);
    const [first = 0] = asks;
    // Two asks that could each bring a copy: at the start and once a copy had half the patience.
    expect(asks.map((at) => at - first)).toEqual([0, MAP_DELIVERY_PATIENCE_MS / 2]);
    expect(gaveUpAt === null ? null : gaveUpAt - first).toBe(MAP_DELIVERY_PATIENCE_MS);
    expect(s.onError).toHaveBeenCalledWith(expect.any(MapNotDeliveredError));
    s.transfer.dispose();

    const served = setup();
    served.transfer.observe(room());
    await vi.waitFor(() => expect(served.client.requestMap).toHaveBeenCalledOnce(), SOON);
    served.transfer.observeBlob(blob);
    await vi.advanceTimersByTimeAsync(MAP_DELIVERY_PATIENCE_MS);
    expect(served.client.requestMap).toHaveBeenCalledOnce();
    expect(served.onError).not.toHaveBeenCalled();
    served.transfer.dispose();
  } finally {
    vi.useRealTimers();
  }
});

it('asks again after the cooldown when an ask was refused as too soon, and not after another refusal', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  try {
    const s = setup();
    s.transfer.observe(room());
    await vi.waitFor(() => expect(s.client.requestMap).toHaveBeenCalledOnce(), SOON);
    const refused = (code: 'retryTooSoon' | 'mapProviderAway') =>
      s.transfer.observeBlob({ kind: 'rejected', of: 'requestMap', reason: { code } });
    refused('mapProviderAway');
    refused('retryTooSoon');
    await vi.advanceTimersByTimeAsync(TRANSFER_REQUEST_COOLDOWN_MS);
    expect(s.client.requestMap).toHaveBeenCalledTimes(2);
    s.transfer.dispose();
  } finally {
    vi.useRealTimers();
  }
});

it('sends no second copy for „Sprawdź pliki ponownie”, and deposits at once a copy that found no one', async () => {
  const s = setup(true, 'Host');
  s.transfer.observe(room());
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenCalled(), SOON);
  s.transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  await vi.waitFor(() => expect(s.client.sendBlob).toHaveBeenCalledOnce(), SOON);
  s.transfer.retry();
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenCalledTimes(2), SOON);
  s.transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(s.client.sendBlob).toHaveBeenCalledOnce();
  // A copy refused for a member who had left goes up again at once, as a deposit, and no more after.
  s.transfer.observeBlob({ kind: 'rejected', of: 'blob', reason: { code: 'noRecipient', nick: 'Guest' } });
  await vi.waitFor(() => expect(s.client.sendBlob).toHaveBeenCalledTimes(2), SOON);
  expect(s.client.sendBlob).toHaveBeenLastCalledWith(expect.objectContaining({ to: 'Host' }));
  s.transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(s.client.sendBlob).toHaveBeenCalledTimes(2);
  s.transfer.dispose();
});

it('lets the creator upload again on the next request after its write failed', async () => {
  let fail = true;
  const envelopes: EnvelopeWriter = {
    ...IN_THREAD_ENVELOPES,
    write: (...args) => {
      if (!fail) return IN_THREAD_ENVELOPES.write(...args);
      fail = false;
      return Promise.reject(new Error('worker gone'));
    },
  };
  const client = { nick: 'Host', sendBlob: vi.fn(), requestMap: vi.fn() };
  const onError = vi.fn();
  const transfer = createRoomMapTransfer({
    client,
    onVerified: vi.fn(),
    onError,
    fetchImpl: transport(true),
    cacheRead: async () => null,
    cacheWrite: async () => undefined,
    envelopes,
  });
  transfer.observe(room());
  await vi.waitFor(() => expect(transfer.verified()).not.toBeNull(), SOON);
  transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce(), SOON);
  // The relay repeats the room's view at every ping and member change: no ask for the map.
  transfer.observe(room());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(client.sendBlob).not.toHaveBeenCalled();
  transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  await vi.waitFor(() => expect(client.sendBlob).toHaveBeenCalledOnce(), SOON);
  transfer.dispose();
});

it('tells the creator when its own copy of the map has a damaged or missing file', async () => {
  const meta = metaDocument('island', {
    assets: [{ id: '0123456789abcdef', type: 'image/png', bytes: 3, width: 1, height: 1 }],
  });
  const served = transport(true);
  const fetchImpl: typeof fetch = async (input, init) =>
    String(input) === '/maps/island.meta.json' ? Response.json(meta) : served(input, init);
  const s = setup(true, 'Host', fetchImpl);
  s.transfer.observe(room());
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenCalled(), SOON);
  s.transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
  await vi.waitFor(() => expect(s.client.sendBlob).toHaveBeenCalledOnce(), SOON);
  expect(s.onError).toHaveBeenCalledWith(expect.any(MapFilesDamagedError));
  s.transfer.dispose();
});

/** A creator whose envelope writer leaves a film behind for each of `reasons`. */
function filmsLeftBehind(reasons: readonly FilmLeftOut['reason'][]) {
  const envelopes: EnvelopeWriter = {
    ...IN_THREAD_ENVELOPES,
    write: async (...args) => ({
      ...(await IN_THREAD_ENVELOPES.write(...args)),
      filmsLeftOut: reasons.map((reason, at) => ({ id: String(at).padStart(16, '0'), reason })),
    }),
  };
  const client = { nick: 'Host', sendBlob: vi.fn(), requestMap: vi.fn() };
  const onError = vi.fn();
  const transfer = createRoomMapTransfer({
    client,
    onVerified: vi.fn(),
    onError,
    fetchImpl: transport(true),
    cacheRead: async () => null,
    cacheWrite: async () => undefined,
    envelopes,
  });
  return { client, onError, transfer };
}

it('tells the creator that films stay behind, a damaged one before those too large, and sends the map', async () => {
  for (const [reasons, said] of [
    [['tooLarge'], 'tooLarge'],
    [['tooLarge', 'damaged'], 'damaged'],
    [['withFiles'], null],
  ] as const) {
    const s = filmsLeftBehind(reasons);
    s.transfer.observe(room());
    await vi.waitFor(() => expect(s.transfer.verified()).not.toBeNull(), SOON);
    s.transfer.observeBlob({ kind: 'mapRequest', from: 'Guest' });
    await vi.waitFor(() => expect(s.client.sendBlob).toHaveBeenCalledOnce(), SOON);
    // Films that stayed behind with every other file are not called too large themselves.
    expect(s.onError.mock.calls.map(([error]) => error)).toEqual(
      said === null ? [] : [new MapFilmsLeftOutError(said)],
    );
    s.transfer.dispose();
  }
});

it('tells a member whose copy came without films, and takes the copy', async () => {
  const film = filmOf(4096);
  const meta = filesMeta([pictureAsset(PICTURE), filmAsset(film, PICTURE)]);
  const s = setup();
  s.transfer.observe(room());
  await vi.waitFor(() => expect(s.client.requestMap).toHaveBeenCalledOnce(), SOON);
  s.transfer.observeBlob({ ...blob, bytes: wire(documents({ script: null, meta }), [file(PICTURE)]) });
  await vi.waitFor(() => expect(s.transfer.verified()).not.toBeNull(), SOON);
  await vi.waitFor(() => expect(s.onVerified).toHaveBeenLastCalledWith(s.transfer.verified()), SOON);
  expect(s.onError).toHaveBeenCalledOnce();
  expect(s.onError).toHaveBeenCalledWith(new MapFilmsLeftOutError('notReceived'));
  s.transfer.dispose();
});
