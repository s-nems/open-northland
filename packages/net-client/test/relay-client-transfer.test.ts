import { type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { RelayClient, type WorldPort } from '@open-northland/net-client';
import { DESCRIPTOR_WORLD, PROTOCOL_VERSION, type RoomView } from '@open-northland/net-protocol';
import { Simulation } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { testContent } from '../../sim/test/fixtures/content.js';

const SESSION: GameSession = {
  world: { kind: 'scene', sceneId: 'fixture' },
  seed: 3,
  seats: [
    { player: 0, mode: 'human', color: 0 },
    { player: 1, mode: 'human', color: 1 },
  ],
  localSeat: 0,
  rules: NO_RULE_OVERRIDES,
  speed: 1,
};
const CACHED_TICK = 40;

function client(open: WorldPort['open'] = async () => null): RelayClient {
  const relayClient = new RelayClient({
    token: 'token-0123456789abcdef',
    nick: 'Ania',
    world: { open, restore: async () => null },
  });
  relayClient.attach(() => undefined);
  relayClient.receive({ kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania' });
  return relayClient;
}

function worldAt(tick: number): Simulation {
  const sim = new Simulation({ seed: 3, content: testContent() });
  sim.run(tick);
  return sim;
}

describe('RelayClient awaiting a large message', () => {
  it('awaits a requested map or save until it arrives or none will, a save also before its upload', () => {
    const relayClient = client();
    expect(relayClient.awaitsTransfer).toBe(false);
    relayClient.requestMap();
    expect(relayClient.awaitsTransfer).toBe(true);
    relayClient.receive({ kind: 'blob', type: 'map', from: 'Bartek', tick: null, bytes: 'AAAA' });
    expect(relayClient.awaitsTransfer).toBe(false);
    relayClient.requestInitialSave();
    expect(relayClient.awaitsTransfer).toBe(true);
    relayClient.receive({
      kind: 'rejected',
      of: 'requestInitialSave',
      reason: { code: 'initialSaveMissing' },
    });
    expect(relayClient.awaitsTransfer).toBe(true);
    relayClient.receive({ kind: 'blob', type: 'initialSave', from: 'Bartek', tick: 0, bytes: 'AAAA' });
    expect(relayClient.awaitsTransfer).toBe(false);
    relayClient.requestInitialSave();
    relayClient.receive({ kind: 'rejected', of: 'requestInitialSave', reason: { code: 'notFromSave' } });
    expect(relayClient.awaitsTransfer).toBe(false);
  });

  it('awaits the map while the initial save asked for beside it is already answered', () => {
    const relayClient = client();
    relayClient.requestMap();
    relayClient.requestInitialSave();
    relayClient.receive({ kind: 'rejected', of: 'requestInitialSave', reason: { code: 'notFromSave' } });
    expect(relayClient.awaitsTransfer).toBe(true);
    relayClient.receive({ kind: 'blob', type: 'map', from: 'Bartek', tick: null, bytes: 'AAAA' });
    expect(relayClient.awaitsTransfer).toBe(false);
  });

  it('keeps awaiting a requested map when a repeat of the request is refused as too soon', () => {
    const relayClient = client();
    relayClient.requestMap();
    relayClient.requestMap();
    relayClient.receive({ kind: 'rejected', of: 'requestMap', reason: { code: 'retryTooSoon' } });
    expect(relayClient.awaitsTransfer).toBe(true);
    relayClient.receive({ kind: 'blob', type: 'map', from: 'Bartek', tick: null, bytes: 'AAAA' });
    expect(relayClient.awaitsTransfer).toBe(false);
    relayClient.requestMap();
    relayClient.receive({ kind: 'rejected', of: 'requestMap', reason: { code: 'retryTooSoon' } });
    expect(relayClient.awaitsTransfer).toBe(false);
  });

  it('awaits nothing asked of the map before once the room shows another, nor of the room before', () => {
    const relayClient = client();
    const room: RoomView = {
      id: 'ab12',
      state: 'lobby',
      creator: 'Bartek',
      mapRevision: 0,
      locked: false,
      settings: { ...SESSION, name: 'Forest' },
      seats: [],
      members: [],
    };
    relayClient.receive({ kind: 'room', room });
    relayClient.requestMap();
    relayClient.receive({ kind: 'room', room });
    expect(relayClient.awaitsTransfer).toBe(true);
    relayClient.receive({ kind: 'room', room: { ...room, mapRevision: 1 } });
    expect(relayClient.awaitsTransfer).toBe(false);
    // The two of a ranked match go on in another room without a `left`.
    relayClient.requestMap();
    relayClient.receive({ kind: 'room', room: { ...room, id: 'cd34', mapRevision: 1 } });
    expect(relayClient.awaitsTransfer).toBe(false);
  });

  it('awaits the snapshot a world it lacks is served, until the blob arrives', async () => {
    const relayClient = client();
    relayClient.receive({ kind: 'start', session: SESSION, snapshotTick: CACHED_TICK });
    await relayClient.settled();
    expect(relayClient.awaitsTransfer).toBe(true);
    relayClient.receive({ kind: 'blob', type: 'snapshot', from: 'Bartek', tick: CACHED_TICK, bytes: 'AAAA' });
    expect(relayClient.awaitsTransfer).toBe(false);
  });

  it('awaits a snapshot only while its world stands behind the cache', async () => {
    const behind = client(async () => ({ sim: worldAt(CACHED_TICK - 1), generation: DESCRIPTOR_WORLD }));
    behind.receive({ kind: 'start', session: SESSION, snapshotTick: CACHED_TICK });
    await behind.settled();
    expect(behind.awaitsTransfer).toBe(true);
    // The relay still had the frames from before its cache, and sends those instead.
    behind.receive({ kind: 'frame', tick: CACHED_TICK, commands: [] });
    expect(behind.awaitsTransfer).toBe(false);

    const level = client(async () => ({ sim: worldAt(CACHED_TICK), generation: CACHED_TICK }));
    level.receive({ kind: 'start', session: SESSION, snapshotTick: CACHED_TICK });
    await level.settled();
    expect(level.sim).not.toBeNull();
    expect(level.awaitsTransfer).toBe(false);
  });

  it('awaits the resync snapshot after a desync, and forgets every wait on a new socket', async () => {
    const relayClient = client(async () => ({ sim: worldAt(0), generation: DESCRIPTOR_WORLD }));
    relayClient.receive({ kind: 'start', session: SESSION, snapshotTick: null });
    await relayClient.settled();
    expect(relayClient.awaitsTransfer).toBe(false);
    relayClient.receive({ kind: 'desync', tick: 1, domains: [], reference: 'Bartek' });
    relayClient.receive({ kind: 'frame', tick: 2, commands: [] });
    expect(relayClient.awaitsTransfer).toBe(true);
    relayClient.requestMap();
    // The relay serves a new socket again from what it sends there.
    relayClient.hello();
    expect(relayClient.awaitsTransfer).toBe(false);
  });
});
