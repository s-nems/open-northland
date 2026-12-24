import { once } from 'node:events';
import { PROTOCOL_VERSION, type ServerMessage } from '@open-northland/net-protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { type RelayHost, startRelayHost } from '../../src/host/ws-host.js';
import { TEST_COMPATIBILITY } from '../support/compatibility.js';
import { SEATS, SETTINGS } from '../support/message-stage.js';

/** A room map's text at the relay's cap as measured on the wire: 24 MiB of files and the largest
 *  corpus map's documents, base64 of the gzip. */
const MAP_TEXT_AT_CAP = 'A'.repeat(35_189_592);
const JOINERS = ['Bartek', 'Cezary', 'Dorota', 'Edward'];
/** A member's connection, every message it got, and the close it ended with. */
interface Peer {
  readonly nick: string;
  readonly socket: WebSocket;
  readonly received: ServerMessage[];
  readonly closed: Promise<readonly [number, string]>;
  send(message: unknown): void;
  /** Resolves once a message `test` accepts has arrived. */
  next(test: (message: ServerMessage) => boolean): Promise<ServerMessage>;
}

async function peer(port: number, nick: string): Promise<Peer> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  const received: ServerMessage[] = [];
  const waiters: { test: (message: ServerMessage) => boolean; done: (message: ServerMessage) => void }[] = [];
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as ServerMessage;
    received.push(message);
    for (const waiter of [...waiters])
      if (waiter.test(message)) {
        waiters.splice(waiters.indexOf(waiter), 1);
        waiter.done(message);
      }
  });
  const closed = once(socket, 'close').then(([code, reason]) => [code as number, String(reason)] as const);
  await once(socket, 'open');
  const send = (message: unknown) => socket.send(JSON.stringify(message));
  const next = (test: (message: ServerMessage) => boolean) =>
    new Promise<ServerMessage>((done) => {
      const seen = received.find(test);
      if (seen !== undefined) done(seen);
      else waiters.push({ test, done });
    });
  send({ kind: 'hello', protocol: PROTOCOL_VERSION, token: `token-${nick}-0123456789`, nick });
  await next((message) => message.kind === 'welcome');
  return { nick, socket, received, closed, send, next };
}

const isMap = (message: ServerMessage) => message.kind === 'blob' && message.type === 'map';

/** A lobby of a creator and four members who all lack its map and ask for it at once. */
async function askingLobby(port: number) {
  const creator = await peer(port, 'Ania');
  creator.send({ kind: 'createRoom', settings: { ...SETTINGS, mapOrigin: 'user' }, seats: SEATS });
  const created = await creator.next((message) => message.kind === 'room');
  const roomId = created.kind === 'room' ? created.room.id : '';
  creator.send({ kind: 'setCompatibility', compatibility: TEST_COMPATIBILITY, mapRevision: 0 });
  const joiners = await Promise.all(JOINERS.map((nick) => peer(port, nick)));
  for (const joiner of joiners) {
    joiner.send({ kind: 'joinRoom', roomId });
    await joiner.next((message) => message.kind === 'room');
    joiner.send({
      kind: 'setCompatibility',
      compatibility: { ...TEST_COMPATIBILITY, map: null },
      mapRevision: 0,
    });
  }
  for (const joiner of joiners) joiner.send({ kind: 'requestMap' });
  return { creator, joiners };
}

describe('a room map at the cap on the relay host', () => {
  let host: RelayHost | null = null;
  afterEach(async () => {
    await host?.close();
    host = null;
  });

  it('asks the creator once and serves every member its one copy, so no one goes over the traffic budget', async () => {
    host = await startRelayHost({ port: 0, host: '127.0.0.1' });
    const { creator, joiners } = await askingLobby(host.port);
    // A creator that answers every request it gets with a copy addressed to the asker.
    creator.socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.kind === 'mapRequest')
        creator.send({
          kind: 'blob',
          type: 'map',
          mapRevision: 0,
          to: message.from,
          tick: null,
          bytes: MAP_TEXT_AT_CAP,
        });
    });
    const maps = await Promise.all(joiners.map((joiner) => joiner.next(isMap)));
    expect(maps.map((map) => (map.kind === 'blob' ? map.bytes.length : 0))).toEqual(
      JOINERS.map(() => MAP_TEXT_AT_CAP.length),
    );
    expect(creator.received.filter((message) => message.kind === 'mapRequest')).toHaveLength(1);
    expect([creator, ...joiners].map((member) => member.socket.readyState)).toEqual(
      [creator, ...joiners].map(() => WebSocket.OPEN),
    );
    for (const member of [creator, ...joiners]) member.socket.terminate();
  });

  it('serves every member a creator deposit made once, whatever it was asked', async () => {
    host = await startRelayHost({ port: 0, host: '127.0.0.1' });
    const { creator, joiners } = await askingLobby(host.port);
    await creator.next((message) => message.kind === 'mapRequest');
    creator.send({
      kind: 'blob',
      type: 'map',
      mapRevision: 0,
      to: creator.nick,
      tick: null,
      bytes: MAP_TEXT_AT_CAP,
    });
    await Promise.all(joiners.map((joiner) => joiner.next(isMap)));
    expect(creator.socket.readyState).toBe(WebSocket.OPEN);
    for (const member of [creator, ...joiners]) member.socket.terminate();
  });

  it('closes a creator that uploads three copies at once, and passes the room to the next member', async () => {
    host = await startRelayHost({ port: 0, host: '127.0.0.1' });
    const { creator, joiners } = await askingLobby(host.port);
    const [first] = joiners;
    if (first === undefined) throw new Error('no joiner');
    for (const joiner of joiners.slice(0, 3))
      creator.send({
        kind: 'blob',
        type: 'map',
        mapRevision: 0,
        to: joiner.nick,
        tick: null,
        bytes: MAP_TEXT_AT_CAP,
      });
    expect(await creator.closed).toEqual([1013, 'trafficLimit']);
    const passed = await first.next(
      (message) => message.kind === 'room' && message.room.creator !== creator.nick,
    );
    // The members stay in the room under a new creator, which lacks the map, so the room asks it.
    expect(passed.kind === 'room' && passed.room.members.map((member) => member.nick)).toEqual(JOINERS);
    for (const member of joiners) member.socket.terminate();
  });
});
