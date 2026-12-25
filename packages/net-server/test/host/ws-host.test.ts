import { randomUUID } from 'node:crypto';
import { connect as connectTcp } from 'node:net';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import {
  CLOSE_SERVICE_RESTART,
  MAX_SPEED,
  PROTOCOL_VERSION,
  type RoomSettings,
} from '@open-northland/net-protocol';
import { HEALTH_PATH, type RelayHost, startRelayHost } from '@open-northland/net-server';
import { playerCommand } from '@open-northland/sim';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HeadlessClient } from '../support/headless-client.js';
import { buildTestWorld, restoreTestWorld } from '../support/test-world.js';

/**
 * The WebSocket host over a real socket: what the in-memory tests prove, once, through the wire.
 * `ON_RELAY_URL=wss://…` points the same run at a deployed relay instead of a host started here.
 */

const REMOTE_URL = process.env.ON_RELAY_URL;

const SETTINGS: RoomSettings = {
  name: 'socket',
  world: { kind: 'scene', sceneId: 'fixture' },
  seed: 3,
  rules: NO_RULE_OVERRIDES,
  // The fastest clock: the run is paced by wall time over real sockets.
  speed: MAX_SPEED,
};
/** The least the session runs, past the bursts of orders its players give at one tick. */
const RUN_TICKS = 24;
const BURST_TICK = 8;
/** The values one player's burst of orders sets, above any the run's other orders set. */
const BURST_VALUE = 100_000;
const BURST = Array.from({ length: 10 }, (_, order) => BURST_VALUE + order);
/** The address the clients name: a host on every interface may share its port with another process's
 *  loopback server, which would answer them. */
const LOOPBACK = '127.0.0.1';
/** RFC 6455 normal closure, which a browser may close with and give a reason. */
const NORMAL_CLOSURE = 1000;
const CLIENTS = 2;
const POLL_MS = 10;

const until = (condition: () => boolean, what: string): Promise<void> =>
  vi.waitFor(
    () => {
      if (!condition()) throw new Error(`still waiting for ${what}`);
    },
    { interval: POLL_MS },
  );

/** The burst `client` applied from `seat`. */
const burstOf = (client: HeadlessClient, seat: number): number[] =>
  (client.sim?.commands.log ?? []).flatMap(({ command }) =>
    command.kind === 'setAssistantCounter' && command.player === seat && command.value >= BURST_VALUE
      ? [command.value]
      : [],
  );

interface Target {
  readonly url: string;
  readonly host: RelayHost | null;
}

async function target(): Promise<Target> {
  if (REMOTE_URL !== undefined) return { url: REMOTE_URL, host: null };
  const host = await startRelayHost({ port: 0, host: LOOPBACK });
  return { url: `ws://${LOOPBACK}:${host.port}`, host };
}

/** The health endpoint beside the WebSocket: the same origin over plain HTTP. */
function healthUrl(url: string): string {
  const http = new URL(url);
  http.protocol = http.protocol === 'wss:' ? 'https:' : 'http:';
  http.pathname = HEALTH_PATH;
  return http.toString();
}

async function connect(url: string, nick: string): Promise<{ client: HeadlessClient; socket: WebSocket }> {
  const socket = new WebSocket(url);
  const client = new HeadlessClient({
    token: `${nick.toLowerCase()}-${randomUUID()}`,
    nick,
    buildWorld: buildTestWorld,
    restoreWorld: restoreTestWorld,
  });
  socket.addEventListener('message', (event) => client.receive(JSON.parse(String(event.data))));
  client.attach((message) => socket.send(JSON.stringify(message)));
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve());
    socket.addEventListener('error', () => reject(new Error('socket failed to open')));
  });
  return { client, socket };
}

describe('websocket host', () => {
  let host: RelayHost | null = null;
  afterEach(async () => {
    await host?.close();
    host = null;
  });

  it('plays a session between clients over real sockets', async () => {
    const count = CLIENTS;
    const relay = await target();
    host = relay.host;
    const connections: Awaited<ReturnType<typeof connect>>[] = [];
    try {
      for (let i = 0; i < count; i++) connections.push(await connect(relay.url, `Player${i}`));
      const clients = connections.map(({ client }) => client);
      const creator = clients[0];
      if (creator === undefined) throw new Error('missing creator');
      for (const client of clients) client.hello();
      await until(() => clients.every((client) => client.welcomed), 'welcome');
      creator.createRoom(
        SETTINGS,
        clients.map((_, player) => ({
          player,
          mode: 'idle',
          claimable: true,
          offers: ['idle', 'computer'],
          color: player,
        })),
      );
      await until(() => creator.room !== null, 'the room');
      const roomId = creator.room?.id ?? '';
      for (const client of clients.slice(1)) client.joinRoom(roomId);
      await until(() => creator.room?.members.length === count, 'the joins');
      for (const [player, client] of clients.entries()) client.claimSeat(player);
      await until(() => creator.room?.seats.every((seat) => seat.nick !== null) === true, 'the seats');
      // Compatibility arrives independently on each connection; readiness waits for every report.
      await until(
        () => creator.room?.members.every((member) => member.compatibility !== null) === true,
        'compatibility',
      );
      for (const client of clients) client.setReady(true);
      await until(() => creator.room?.seats.every((seat) => seat.ready) === true, 'readiness');
      creator.start();
      await until(() => clients.every((client) => client.session !== null), 'the start');
      await Promise.all(clients.map((client) => client.settled()));
      await until(() => clients.every((client) => client.clockNotices.length > 0), 'the clock');

      const setCounter = (client: HeadlessClient, player: number, value: number): void => {
        client.submit(
          playerCommand(player, {
            kind: 'setAssistantCounter',
            player,
            counter: 'extraMen',
            value,
            infinite: false,
          }),
        );
      };
      const hashes = clients.map(() => new Map<number, string>());
      let last = performance.now();
      // To the last burst order, not a tick: the link's lag decides at which tick an order applies.
      await vi.waitFor(
        () => {
          const now = performance.now();
          const elapsed = now - last;
          last = now;
          for (const [index, client] of clients.entries()) {
            client.advance(elapsed, () => {
              const sim = client.sim;
              const seat = client.session?.localSeat;
              if (sim === null || typeof seat !== 'number') return;
              hashes[index]?.set(sim.tick, sim.hashState());
              if (sim.tick === BURST_TICK) for (const value of BURST) setCounter(client, seat, value);
              if (sim.tick % count === seat) setCounter(client, seat, sim.tick);
            });
          }
          for (const client of clients) {
            expect(client.tick, client.nick).toBeGreaterThanOrEqual(RUN_TICKS);
            for (let seat = 0; seat < count; seat++)
              expect(burstOf(client, seat), `${client.nick}: burst from seat ${seat}`).toEqual(BURST);
          }
        },
        { interval: POLL_MS },
      );
      const sharedTick = Math.min(...clients.map((client) => client.tick ?? 0));
      const played = (client: HeadlessClient) =>
        client.sim?.commands.log
          .filter(({ applyTick }) => applyTick <= sharedTick)
          .map(({ applyTick, sequence, command }) => [applyTick, sequence, command]);
      for (const [index, client] of clients.entries()) {
        expect(hashes[index]?.get(sharedTick), client.nick).toBe(hashes[0]?.get(sharedTick));
        expect(played(client), client.nick).toEqual(played(creator));
        expect(client.errors, client.nick).toEqual([]);
        expect(client.rejections, client.nick).toEqual([]);
        expect(client.desyncs, client.nick).toEqual([]);
      }
    } finally {
      for (const { socket } of connections) socket.close();
    }
  });

  it('closes a connection that speaks before hello', async () => {
    const relay = await target();
    host = relay.host;
    const { client, socket } = await connect(relay.url, 'Cezary');
    const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener('close', resolve));
    client.say('hej');
    const event = await closed;
    expect(client.errors).toEqual([{ code: 'helloFirst' }]);
    expect(event.reason).toBe('helloFirst');
  });

  it.skipIf(REMOTE_URL !== undefined)(
    'logs the reason a client closed with, as one printable line',
    async () => {
      const disconnects: Record<string, unknown>[] = [];
      host = await startRelayHost({
        port: 0,
        host: LOOPBACK,
        log: (event, fields = {}) => {
          if (event === 'disconnect') disconnects.push(fields);
        },
      });
      const { client, socket } = await connect(`ws://${LOOPBACK}:${host.port}`, 'Ewa');
      const welcomed = new Promise((resolve) => socket.addEventListener('message', resolve, { once: true }));
      client.hello();
      await welcomed;
      socket.close(NORMAL_CLOSURE, 'link\nquiet');
      await until(() => disconnects.length > 0, 'the disconnect line');
      expect(disconnects).toEqual([
        expect.objectContaining({ nick: 'Ewa', closeCode: NORMAL_CLOSURE, closeReason: 'link?quiet' }),
      ]);
    },
  );

  it.skipIf(REMOTE_URL !== undefined)('tells its clients it restarts when it shuts down', async () => {
    const local = await startRelayHost({ port: 0, host: LOOPBACK });
    const { socket } = await connect(`ws://${LOOPBACK}:${local.port}`, 'Dorota');
    const closed = new Promise<CloseEvent>((resolve) => socket.addEventListener('close', resolve));
    await local.close();
    const event = await closed;
    expect(event.code).toBe(CLOSE_SERVICE_RESTART);
    expect(event.reason).toBe('serverRestart');
  });

  it.skipIf(REMOTE_URL !== undefined)('survives a request target the URL parser would refuse', async () => {
    const relay = await target();
    host = relay.host;
    const port = new URL(relay.url).port;
    const answer = await new Promise<string>((resolve, reject) => {
      const socket = connectTcp(Number(port), LOOPBACK, () => {
        socket.write('GET http://a:99999/ HTTP/1.1\r\nHost: relay\r\nConnection: close\r\n\r\n');
      });
      let text = '';
      socket.on('data', (chunk) => {
        text += chunk.toString();
      });
      socket.on('end', () => resolve(text));
      socket.on('error', reject);
    });
    expect(answer).toMatch(/^HTTP\/1\.1 404/);
    const response = await fetch(healthUrl(relay.url));
    expect(response.status).toBe(200);
  });

  it('answers the health check with what it speaks, and nothing else over plain HTTP', async () => {
    const relay = await target();
    host = relay.host;
    const response = await fetch(healthUrl(relay.url));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json');
    // A page of the game reads it to measure its ping.
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    const health = await response.json();
    expect(health).toMatchObject({ ok: true, protocol: PROTOCOL_VERSION });
    expect(typeof health.rooms).toBe('number');
    expect(typeof health.clients).toBe('number');
    expect(typeof health.uptimeSeconds).toBe('number');
    const missing = await fetch(new URL('/no-such-path', healthUrl(relay.url)));
    expect(missing.status).toBe(404);
    if (relay.host !== null) expect(relay.host.health()).toMatchObject({ url: null, build: null });
  });
});
