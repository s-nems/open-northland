import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RankedTicketAnswer } from '@open-northland/data';
import {
  OFFICIAL_HEADERS,
  type OnlinePlayer,
  PROTOCOL_VERSION,
  type ServerMessage,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { relayKey } from '../../../../net-server/src/host/official/key.js';
import { type OfficialLink, openOfficialLink } from '../../../../net-server/src/host/official/link.js';
import { SYNC_IDLE_MS, UNREACHABLE_AFTER_MS } from '../../../../net-server/src/host/official/sync.js';
import { SEEN_AFTER_MS } from '../../../../net-server/src/relay/hall/board.js';
import { COMING_BACK_MS } from '../../../../net-server/src/relay/hall/presence.js';
import {
  type MessageStage,
  type Peer,
  recentOf,
  SEATS,
  SETTINGS,
  STAGE_EPOCH_MS,
  stage,
} from '../../../../net-server/test/support/message-stage.js';
import { RELAY_AWAY_MS } from '../../../src/ranked/link/exchange.js';
import { rankedWorld } from '../../support/ranked-fixture.js';
import { type RankedServer, startRankedServer } from '../../support/ranked-server.js';

const POLL_MS = 100;

type RelayName = 'eu' | 'na';
type Presence = Extract<ServerMessage, { kind: 'presence' }>;

interface LinkedStage extends MessageStage {
  readonly link: OfficialLink;
  /** False while it cannot reach the server. */
  online: boolean;
}

/** Two relays with their real links on the real accounts server, all on one clock. */
describe('the lobby two relays share', () => {
  let dir: string;
  let world: ReturnType<typeof rankedWorld>;
  let server: RankedServer;
  let relays: Record<RelayName, LinkedStage>;
  let tokens: Map<string, string>;

  const keyDir = (name: RelayName): string => join(dir, name);
  const serve = (port?: number): Promise<RankedServer> =>
    startRankedServer({
      world,
      relayKeys: { eu: relayKey(keyDir('eu')).publicKey, na: relayKey(keyDir('na')).publicKey },
      ...(port === undefined ? {} : { port }),
    });
  const linked = (id: RelayName): LinkedStage => {
    let s: MessageStage | null = null;
    const link = openOfficialLink(
      { api: server.url, id, dir: keyDir(id), publicUrl: null },
      () => s?.relay ?? expect.fail('no relay yet'),
      () => undefined,
      { now: () => s?.now() ?? 0, wallClock: () => STAGE_EPOCH_MS + (s?.now() ?? 0) },
    );
    s = stage(true, undefined, { official: link.host, hallSaid: link.hallSaid });
    return { ...s, link, online: true };
  };

  /** Lets one poll pass on both relays and on the server. */
  const step = async (): Promise<void> => {
    server.pass(POLL_MS);
    for (const relay of Object.values(relays)) {
      relay.advance(POLL_MS);
      if (relay.online) relay.link.poll();
    }
    await new Promise((resolve) => setTimeout(resolve, 1));
  };
  const pass = async (ms: number): Promise<void> => {
    for (let passed = 0; passed < ms; passed += POLL_MS) await step();
  };
  const until = (condition: () => void): Promise<void> =>
    vi.waitFor(
      async () => {
        await step();
        condition();
      },
      { interval: 0 },
    );

  /** A player with an account, who comes to a relay with a ticket for it. */
  const come = async (name: string, to: RelayName): Promise<Peer> => {
    const token = tokens.get(name) ?? server.signIn(server.join(name));
    tokens.set(name, token);
    const wanted = { for: 'entry', address: `wss://${to}.example` };
    const answer = await server.call('POST', '/v1/ranked/tickets', wanted, token);
    const { ticket } = RankedTicketAnswer.parse(await answer.json());
    const relay = relays[to];
    const peer = relay.peer();
    const identity = `${name}-${to}-0123456789abcdef`;
    peer.send({ kind: 'hello', protocol: PROTOCOL_VERSION, token: identity, nick: name, ticket });
    expect(peer.closed()).toBeNull();
    return peer;
  };
  const leave = (peer: Peer, from: RelayName): void => relays[from].relay.disconnect(peer.handle);
  const openRoom = (peer: Peer): string => {
    peer.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    return peer.last('room')?.room.id ?? expect.fail('no room');
  };
  const online = (peer: Peer): readonly OnlinePlayer[] => peer.last('presence')?.online ?? [];
  const where = (peer: Peer, nick: string) =>
    online(peer)
      .filter((player) => player.nick === nick)
      .map(({ relay, room }) => [relay, room]);
  const remoteRooms = (peer: Peer): readonly string[] =>
    peer.last('rooms')?.remote?.map(({ room }) => room.id) ?? [];

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'on-lobby-'));
    world = rankedWorld();
    world.now = STAGE_EPOCH_MS;
    server = await serve();
    server.ranked.seasons.start('First');
    relays = { eu: linked('eu'), na: linked('na') };
    tokens = new Map();
    await until(() => {
      for (const { link } of Object.values(relays)) expect(link.host.reachable()).toBe(true);
    });
  });
  afterEach(async () => {
    for (const { link } of Object.values(relays)) await link.close();
    await server.close();
    world.database.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('shows everybody the rooms and the players of both', async () => {
    const [ann, bea] = [await come('Ann', 'eu'), await come('Bea', 'na')];
    await until(() => expect(where(bea, 'Ann')).toEqual([['eu', null]]));
    const room = openRoom(ann);
    await until(() => expect(where(bea, 'Ann')).toEqual([['eu', room]]));
    expect(bea.last('rooms')?.remote).toMatchObject([
      { relay: 'eu', url: 'wss://eu.example', room: { id: room, name: SETTINGS.name, members: ['Ann'] } },
    ]);
    expect(where(bea, 'Bea')).toEqual([[undefined, null]]);
    ann.send({ kind: 'leaveRoom' });
    await until(() => expect(where(ann, 'Bea')).toEqual([['na', null]]));
    await until(() => expect(remoteRooms(bea)).toEqual([]));
    expect(JSON.stringify([ann.last('presence'), bea.last('presence')])).not.toMatch(/account/);
  });

  it('knows a person on both for one, where each relay itself knows them to be', async () => {
    const bea = await come('Bea', 'eu');
    await come('Ann', 'eu');
    const twin = await come('Ann', 'na');
    const cid = await come('Cid', 'na');
    await until(() => expect(where(cid, 'Bea')).toEqual([['eu', null]]));
    expect([where(bea, 'Ann'), where(cid, 'Ann')]).toEqual([[[undefined, null]], [[undefined, null]]]);
    const room = openRoom(twin);
    await until(() => expect(where(cid, 'Ann')).toEqual([[undefined, room]]));
    await until(() => expect(remoteRooms(bea)).toEqual([room]));
    expect(where(bea, 'Ann')).toEqual([[undefined, null]]);
    leave(twin, 'na');
    await until(() => expect(where(cid, 'Ann')).toEqual([['eu', null]]));
  });

  it('never loses nor doubles a person who moves from one to the other', async () => {
    const [ann, bea, cid] = [await come('Ann', 'eu'), await come('Bea', 'eu'), await come('Cid', 'na')];
    await pass(SEEN_AFTER_MS);
    for (const peer of [bea, cid]) peer.sent.length = 0;
    leave(ann, 'eu');
    // As long as a player far away takes to come in elsewhere.
    await pass(2000);
    await come('Ann', 'na');
    await until(() => expect(where(bea, 'Ann')).toEqual([['na', null]]));
    await pass(2 * COMING_BACK_MS);
    const lists = [bea, cid].flatMap((peer) =>
      peer.sent.filter((message): message is Presence => message.kind === 'presence'),
    );
    expect(lists.length).toBeGreaterThan(0);
    for (const { online, recent } of lists) {
      expect(online.map(({ nick }) => nick).sort()).toEqual(['Ann', 'Bea', 'Cid']);
      expect(recent ?? []).toEqual([]);
    }
    expect([where(bea, 'Ann'), where(cid, 'Ann')]).toEqual([[['na', null]], [[undefined, null]]]);
  });

  it('says of somebody who left for good when they were there, on both', async () => {
    const [ann, bea, cid] = [await come('Ann', 'eu'), await come('Bea', 'eu'), await come('Cid', 'na')];
    await pass(SEEN_AFTER_MS);
    const at = server.now;
    leave(ann, 'eu');
    for (const peer of [bea, cid]) {
      await until(() => expect(recentOf(peer).map(({ nick }) => nick)).toEqual(['Ann']));
      // The relays know the server's clock but for the time a request takes.
      expect(Math.abs((recentOf(peer)[0]?.at ?? 0) - at)).toBeLessThanOrEqual(POLL_MS);
      expect(where(peer, 'Ann')).toEqual([]);
    }
  });

  it('drops a relay that fell silent, and has it back with its first word', async () => {
    const [ann, bea] = [await come('Ann', 'eu'), await come('Bea', 'na')];
    await come('Cid', 'na');
    const room = openRoom(bea);
    await until(() => expect(where(ann, 'Bea')).toEqual([['na', room]]));
    relays.na.online = false;
    await pass(RELAY_AWAY_MS - 2000);
    expect([remoteRooms(ann), where(ann, 'Cid')]).toEqual([[room], [['na', null]]]);
    await pass(2000 + COMING_BACK_MS + 2000);
    expect([remoteRooms(ann), online(ann).map(({ nick }) => nick)]).toEqual([[], ['Ann']]);
    relays.na.online = true;
    await until(() => expect(where(ann, 'Bea')).toEqual([['na', room]]));
    expect(remoteRooms(ann)).toEqual([room]);
  });

  it('is right again soon after a sync comes that its relay gave up long before', async () => {
    const bea = await come('Bea', 'na');
    const { fetch } = globalThis;
    const late: (() => Promise<Response>)[] = [];
    const sent = vi.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
      const isOfEu = new Headers(init?.headers).get(OFFICIAL_HEADERS.relay) === 'eu';
      if (late.length > 0 || !isOfEu || !String(init?.body).includes('Cid')) return fetch(url, init);
      late.push(() => fetch(url, { ...init, signal: null }));
      return Promise.reject(new Error('no answer'));
    });
    const cid = await come('Cid', 'eu');
    await until(() => expect(late).toHaveLength(1));
    leave(cid, 'eu');
    await pass(3000);
    expect((await late[0]?.())?.status).toBe(200);
    sent.mockRestore();
    await until(() => expect(where(bea, 'Cid')).toEqual([['eu', null]]));
    // With nobody in its hall, eu speaks again only by then.
    await pass(SYNC_IDLE_MS + COMING_BACK_MS + 2000);
    expect(where(bea, 'Cid')).toEqual([]);
  });

  it('stands through a restart of the server, however long a quiet relay takes to speak', async () => {
    const [ann, bea] = [await come('Ann', 'eu'), await come('Bea', 'na')];
    const room = openRoom(bea);
    await until(() => expect(where(ann, 'Bea')).toEqual([['na', room]]));
    ann.sent.length = 0;
    const { port } = server;
    await server.close();
    await pass(3000);
    server = await serve(port);
    await pass(UNREACHABLE_AFTER_MS);
    // Nothing went away in between, so nothing was news.
    expect([ann.of('rooms'), ann.of('presence')]).toEqual([[], []]);
    bea.send({ kind: 'leaveRoom' });
    await until(() => expect(where(ann, 'Bea')).toEqual([['na', null]]));
    expect(remoteRooms(ann)).toEqual([]);
  });

  it('is each relay’s own while the server is away', async () => {
    const [ann, bea] = [await come('Ann', 'eu'), await come('Bea', 'na')];
    openRoom(await come('Cid', 'na'));
    await until(() => expect(remoteRooms(ann)).toHaveLength(1));
    const { port } = server;
    await server.close();
    await pass(UNREACHABLE_AFTER_MS + COMING_BACK_MS + 2000);
    expect([remoteRooms(ann), online(ann).map(({ nick }) => nick)]).toEqual([[], ['Ann']]);
    expect(online(bea).map(({ nick }) => nick)).toEqual(['Bea', 'Cid']);
    server = await serve(port);
    await until(() => expect(where(ann, 'Bea')).toEqual([['na', null]]));
    await until(() => expect(where(bea, 'Ann')).toEqual([['eu', null]]));
    expect(remoteRooms(ann)).toHaveLength(1);
  });
});
