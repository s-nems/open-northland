import { once } from 'node:events';
import { connect, type Socket } from 'node:net';
import { PROTOCOL_VERSION } from '@open-northland/net-protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { MESSAGE_BURST, RECOVERY_BURST } from '../../src/host/socket-budget.js';
import { type RelayHost, startRelayHost } from '../../src/host/ws-host.js';

/** The address the clients name: a host on every interface may share its port with another process's
 *  loopback server, which would answer them. */
const LOOPBACK = '127.0.0.1';
/** More recovery requests than the burst holds. */
const RECOVERY_REQUESTS = RECOVERY_BURST + 2;

async function introduced(port: number, token: string): Promise<WebSocket> {
  const socket = new WebSocket(`ws://${LOOPBACK}:${port}`);
  await once(socket, 'open');
  const welcomed = once(socket, 'message');
  socket.send(JSON.stringify({ kind: 'hello', protocol: PROTOCOL_VERSION, token, nick: 'Peer' }));
  await welcomed;
  return socket;
}

describe('host resource limits', () => {
  let host: RelayHost | null = null;
  afterEach(async () => {
    await host?.close();
    vi.restoreAllMocks();
  });

  it('bounds TCP sockets that never send HTTP headers, then recovers capacity', async () => {
    host = await startRelayHost({ port: 0, host: LOOPBACK, maxConnections: 1 });
    const held: Socket[] = [];
    try {
      for (let i = 0; i < 17; i++) {
        const socket = connect(host.port, LOOPBACK);
        held.push(socket);
        await once(socket, 'connect');
      }
      const excess = connect(host.port, LOOPBACK);
      held.push(excess);
      await once(excess, 'close');
      expect(held.slice(0, 17).every((socket) => !socket.destroyed)).toBe(true);
      const closed = held.slice(0, 17).map((socket) => once(socket, 'close'));
      for (const socket of held) socket.destroy();
      await Promise.all(closed);
      expect((await fetch(`http://${LOOPBACK}:${host.port}/healthz`)).status).toBe(200);
    } finally {
      for (const socket of held) socket.destroy();
    }
  });

  it('refuses excess upgrades while keeping admitted clients and HTTP health available', async () => {
    const statuses: Record<string, unknown>[] = [];
    host = await startRelayHost({
      port: 0,
      host: LOOPBACK,
      maxConnections: 1,
      log: (event, fields = {}) => {
        if (event === 'status') statuses.push(fields);
      },
    });
    const url = `ws://${LOOPBACK}:${host.port}`;
    const admitted = new WebSocket(url);
    await once(admitted, 'open');
    const excess = new WebSocket(url);
    excess.on('error', () => undefined);
    const status = await new Promise<number | undefined>((resolve) => {
      excess.on('unexpected-response', (_request, response) => {
        response.resume();
        excess.terminate();
        resolve(response.statusCode);
      });
    });
    expect(status).toBe(503);
    expect(host.relay.clientCount).toBe(1);
    expect(admitted.readyState).toBe(WebSocket.OPEN);
    expect((await fetch(`http://${LOOPBACK}:${host.port}/healthz`)).status).toBe(200);
    // The census the stop closes the log with counts the refusal.
    await host.close();
    host = null;
    expect(statuses).toEqual([expect.objectContaining({ refusedConnections: 1 })]);
    admitted.terminate();
  });

  it('refuses a reconnect past the admission budget while an admitted client plays on', async () => {
    // A burst of two, refilled too slowly to matter within the test.
    host = await startRelayHost({ port: 0, host: LOOPBACK, maxConnections: 2, admissionsPerSecond: 0.001 });
    const admitted = await introduced(host.port, 'admission-budget-token');
    const churned = new WebSocket(`ws://${LOOPBACK}:${host.port}`);
    await once(churned, 'open');
    churned.close();
    await once(churned, 'close');
    const relay = host.relay;
    await vi.waitFor(() => expect(relay.clientCount).toBe(1));
    const reconnect = new WebSocket(`ws://${LOOPBACK}:${host.port}`);
    reconnect.on('error', () => undefined);
    const status = await new Promise<number | undefined>((resolve) => {
      reconnect.on('unexpected-response', (_request, response) => {
        response.resume();
        reconnect.terminate();
        resolve(response.statusCode);
      });
      reconnect.on('open', () => {
        reconnect.terminate();
        resolve(101);
      });
    });
    expect(status).toBe(503);
    const answered = once(admitted, 'pong');
    admitted.ping('still served');
    await answered;
    expect(relay.clientCount).toBe(1);
    admitted.terminate();
  });

  it.each(['ping', 'pong'] as const)('bounds WebSocket %s floods before automatic replies', async (kind) => {
    host = await startRelayHost({ port: 0, host: LOOPBACK });
    const socket = new WebSocket(`ws://${LOOPBACK}:${host.port}`);
    await once(socket, 'open');
    let replies = 0;
    socket.on('pong', () => replies++);
    if (kind === 'ping') {
      const reply = once(socket, 'pong');
      socket.ping('ordinary keepalive');
      await reply;
      expect(replies).toBe(1);
    }
    const closed = once(socket, 'close');
    for (let i = 0; i < MESSAGE_BURST * 4; i++) socket[kind]('flood');
    const [code, reason] = await closed;
    expect(code).toBe(1013);
    expect(String(reason)).toBe('trafficLimit');
    expect(replies).toBeLessThan(MESSAGE_BURST * 2);
    expect(host.relay.clientCount).toBe(0);
    expect((await fetch(`http://${LOOPBACK}:${host.port}/healthz`)).status).toBe(200);
  });

  it('stops repeated recovery requests before dispatching expensive relay work', async () => {
    host = await startRelayHost({ port: 0, host: LOOPBACK });
    const socket = new WebSocket(`ws://${LOOPBACK}:${host.port}`);
    await once(socket, 'open');
    const welcomed = once(socket, 'message');
    socket.send(
      JSON.stringify({
        kind: 'hello',
        protocol: PROTOCOL_VERSION,
        token: 'recovery-flood-token',
        nick: 'Flood',
      }),
    );
    await welcomed;
    const receive = vi.spyOn(host.relay, 'receive');
    const closed = once(socket, 'close');
    for (let i = 0; i < 10; i++) socket.send(JSON.stringify({ kind: 'loaded', tick: null }));
    const [code, reason] = await closed;
    expect(code).toBe(1013);
    expect(String(reason)).toBe('trafficLimit');
    expect(receive).toHaveBeenCalledTimes(4);
    expect(host.relay.clientCount).toBe(0);
    expect((await fetch(`http://${LOOPBACK}:${host.port}/healthz`)).status).toBe(200);
  });

  it('refuses saves past the recovery budget and keeps the connection', async () => {
    host = await startRelayHost({ port: 0, host: LOOPBACK });
    const socket = await introduced(host.port, 'recovery-save-token');
    const rejections: unknown[] = [];
    socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as { kind: string; reason?: { code: string } };
      if (message.kind === 'rejected' && message.reason?.code === 'retryTooSoon') rejections.push(message);
    });
    const receive = vi.spyOn(host.relay, 'receive');
    for (let id = 1; id <= RECOVERY_REQUESTS; id++)
      socket.send(JSON.stringify({ kind: 'saveOrders', id, tick: 1, world: 0 }));
    socket.send(JSON.stringify({ kind: 'requestInitialSave' }));
    await vi.waitFor(() => expect(rejections).toHaveLength(RECOVERY_REQUESTS - RECOVERY_BURST + 1));
    expect(rejections[0]).toEqual({
      kind: 'rejected',
      of: 'saveOrders',
      reason: { code: 'retryTooSoon' },
      requestId: RECOVERY_BURST + 1,
    });
    expect(rejections.at(-1)).toEqual({
      kind: 'rejected',
      of: 'requestInitialSave',
      reason: { code: 'retryTooSoon' },
    });
    expect(receive).toHaveBeenCalledTimes(RECOVERY_BURST);
    expect(socket.readyState).toBe(WebSocket.OPEN);
    expect(host.relay.clientCount).toBe(1);
    socket.terminate();
  });

  it('logs a fault while refusing traffic instead of throwing from the socket listener', async () => {
    const events: string[] = [];
    host = await startRelayHost({ port: 0, host: LOOPBACK, log: (event) => events.push(event) });
    const socket = await introduced(host.port, 'refusal-fault-token');
    vi.spyOn(host.relay, 'disconnect').mockImplementation(() => {
      throw new Error('departure fault');
    });
    const closed = once(socket, 'close');
    for (let i = 0; i <= RECOVERY_BURST; i++) socket.send(JSON.stringify({ kind: 'loaded', tick: null }));
    const [code] = await closed;
    expect(code).toBe(1013);
    // One from the refusal itself, one from the close that follows it.
    await vi.waitFor(() => expect(events.filter((event) => event === 'disconnect failed')).toHaveLength(2));
    expect((await fetch(`http://${LOOPBACK}:${host.port}/healthz`)).status).toBe(200);
  });

  it('reports the bytes of a message still arriving, and nothing once a frame completes', async () => {
    host = await startRelayHost({ port: 0, host: LOOPBACK });
    const socket = await introduced(host.port, 'progress-report-token');
    const receiving = vi.spyOn(host.relay, 'receiving');
    const head = '{"kind":"chat","text":"';
    socket.send(head, { fin: false });
    await vi.waitFor(() => expect(receiving.mock.calls.at(-1)?.[1]).toBeGreaterThanOrEqual(head.length));
    const received = once(socket, 'message');
    socket.send('still arriving"}', { fin: true });
    await received;
    expect(receiving.mock.calls.at(-1)?.[1]).toBe(0);
    receiving.mockClear();
    const pong = once(socket, 'pong');
    socket.ping();
    await pong;
    expect(receiving.mock.calls.map(([, bytes]) => bytes)).toEqual([0]);
    socket.terminate();
  });

  it('disconnects a message flood without stopping the relay', async () => {
    host = await startRelayHost({ port: 0, host: LOOPBACK });
    const socket = new WebSocket(`ws://${LOOPBACK}:${host.port}`);
    await once(socket, 'open');
    const welcomed = once(socket, 'message');
    socket.send(
      JSON.stringify({
        kind: 'hello',
        protocol: PROTOCOL_VERSION,
        token: 'flood-test-token-1234',
        nick: 'Flood',
      }),
    );
    await welcomed;
    const closed = once(socket, 'close');
    for (let i = 0; i < MESSAGE_BURST * 4; i++) socket.send('{"kind":"listRooms"}');
    const [code, reason] = await closed;
    expect(code).toBe(1013);
    expect(String(reason)).toBe('trafficLimit');
    expect(host.relay.clientCount).toBe(0);
    expect((await fetch(`http://${LOOPBACK}:${host.port}/healthz`)).status).toBe(200);
  });
});
