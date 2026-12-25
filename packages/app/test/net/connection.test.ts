import { messages } from '@open-northland/i18n';
import { type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { PROTOCOL_VERSION, type RoomView, type ServerMessage } from '@open-northland/net-protocol';
import { packSnapshotDelta } from '@open-northland/sim';
import type {
  FromNetWorker,
  RelayFacts,
  ToNetWorker,
} from '@open-northland/world/session/worker/net-protocol';
import type { SessionPort } from '@open-northland/world/session/worker/port';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NetworkConnection } from '../../src/net/connection.js';
import { seatHeldElsewhere } from '../../src/net/seat-hold.js';
import { startedGames } from '../../src/net/started-game.js';
import { browserLocks } from '../support/page-locks.js';

const ROOM: RoomView = {
  id: 'r',
  state: 'lobby',
  creator: 'Ania',
  mapRevision: 0,
  locked: false,
  settings: {
    name: 'Room',
    world: { kind: 'map', mapId: 'forest' },
    seed: 1,
    rules: NO_RULE_OVERRIDES,
    speed: 1,
  },
  seats: [
    {
      player: 0,
      mode: 'human',
      claimable: true,
      offers: ['idle', 'computer', 'absent'],
      color: 0,
      nick: 'Ania',
      ready: true,
    },
  ],
  members: [
    {
      nick: 'Ania',
      seat: 0,
      connected: true,
      compatibility: null,
      load: null,
      loading: null,
      roundTripMs: null,
      delayTicks: null,
      behindTicks: 0,
    },
  ],
};
const SESSION: GameSession = {
  world: { kind: 'map', mapId: 'forest' },
  seed: 1,
  seats: [{ player: 0, color: 0, mode: 'human' }],
  localSeat: 0,
  rules: NO_RULE_OVERRIDES,
  speed: 1,
};
const FACTS: RelayFacts = {
  tick: 7,
  paused: true,
  speed: 2,
  bufferedTicks: 3,
  droppedTicks: 0,
  clickToApplyMs: 120,
  resultTick: null,
  endedTick: null,
  isOutOfSync: false,
  worldId: 1,
};

/** The network worker's end as the test plays it: what the connection posted, and a way to answer. */
function fakeWorker() {
  const posted: ToNetWorker<unknown>[] = [];
  let receive: (message: unknown, receiveMs: number) => void = () => undefined;
  const close = vi.fn();
  const port: SessionPort = {
    post: (message) => posted.push(message as ToNetWorker<unknown>),
    listen: (listener) => {
      receive = listener;
    },
    listenFailure: () => undefined,
    close,
  };
  return {
    port,
    posted,
    close,
    send: (message: FromNetWorker<unknown>) => receive(message, 0),
    kinds: () => posted.map((message) => message.kind),
  };
}

function connect(worker = fakeWorker()) {
  const connection = new NetworkConnection(
    'ws://example.test',
    { token: 'token-0123456789abcdef', nick: 'Ania' },
    () => worker.port,
  );
  return { connection, worker };
}

/** Lets the connection's awaited world port run. */
const turn = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.useRealTimers();
});

describe('the relay of a started game', () => {
  const GAME = { relay: 'ws://example.test', token: 'token-0123456789abcdef' };
  const running: RoomView = { ...ROOM, state: 'running' };
  const says = (worker: ReturnType<typeof fakeWorker>, message: ServerMessage) =>
    worker.send({ kind: 'message', message });
  /** A connection whose relay, an official one unless `relay` is null, let the player in. */
  function welcomed(relay: string | null = 'eu') {
    const made = connect();
    const welcome = { kind: 'welcome', nick: 'Ania', ...(relay === null ? {} : { relay }) };
    says(made.worker, welcome as ServerMessage);
    return made;
  }

  beforeEach(() => {
    const kept = new Map<string, string>();
    const localStorage = {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
      removeItem: (key: string) => kept.delete(key),
    };
    vi.stubGlobal('window', { localStorage });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is kept once the game starts, for a page that ends without leaving it', () => {
    const { connection, worker } = welcomed();
    says(worker, { kind: 'room', room: ROOM });
    expect(startedGames()).toEqual([]);
    says(worker, { kind: 'room', room: running });
    expect(startedGames()).toEqual([GAME]);
    connection.dispose(false);
    expect(startedGames()).toEqual([GAME]);
    // A way there given up before the relay said anything changes nothing.
    connect().connection.dispose();
    expect(startedGames()).toEqual([GAME]);
  });

  it('is forgotten when the player leaves, and when the relay holds no seat any more', () => {
    const left = welcomed();
    says(left.worker, { kind: 'room', room: running });
    left.connection.dispose();
    expect(startedGames()).toEqual([]);
    const ended = welcomed();
    says(ended.worker, { kind: 'room', room: running });
    says(ended.worker, { kind: 'left' });
    expect(startedGames()).toEqual([]);
    const crashed = welcomed();
    says(crashed.worker, { kind: 'room', room: running });
    says(welcomed().worker, { kind: 'rooms', rooms: [] });
    expect(startedGames()).toEqual([]);
  });

  it('is not kept for a decided match, whose room stays for the chat alone', () => {
    const { worker } = welcomed();
    says(worker, { kind: 'room', room: running });
    const ranked = { phase: 'decided', players: [] };
    says(worker, { kind: 'room', room: { ...running, ranked } as unknown as RoomView });
    expect(startedGames()).toEqual([]);
  });

  it("is not kept on a server of one's own, which is gone to by its address", () => {
    const { worker } = welcomed(null);
    says(worker, { kind: 'room', room: running });
    expect(startedGames()).toEqual([]);
  });

  it('stays with the page that took the game over, whatever the one before does', () => {
    const [before, after] = [welcomed(), welcomed()];
    says(before.worker, { kind: 'room', room: running });
    says(after.worker, { kind: 'room', room: running });
    before.worker.send({ kind: 'link', state: 'closed', reason: 'replaced' });
    before.connection.dispose();
    expect(startedGames()).toEqual([GAME]);
    after.connection.dispose();
    expect(startedGames()).toEqual([]);
  });

  it('is held against other pages for as long as this one plays it', async () => {
    const browser = browserLocks();
    const [one, other] = [browser.page(), browser.page()];
    const asPage = ({ locks }: typeof one) => vi.stubGlobal('navigator', { locks });
    const elsewhere = () => seatHeldElsewhere(GAME.token);
    asPage(one);
    const first = welcomed();
    says(first.worker, { kind: 'room', room: ROOM });
    expect(browser.held()).toHaveLength(0);
    says(first.worker, { kind: 'room', room: running });
    // It does not stand in its own way.
    expect(await elsewhere()).toBe(false);
    first.connection.dispose(false);
    await turn();
    expect(browser.held()).toHaveLength(0);

    says(welcomed().worker, { kind: 'room', room: running });
    expect(browser.held()).toHaveLength(1);
    one.close();
    asPage(other);
    const next = welcomed();
    says(next.worker, { kind: 'room', room: running });
    expect(browser.held()).toHaveLength(1);
    next.worker.send({ kind: 'link', state: 'closed', reason: 'replaced' });
    await turn();
    expect(browser.held()).toHaveLength(0);
  });
});

describe('network connection mirror', () => {
  it('connects on construction and follows the relay messages and facts the worker forwards', () => {
    const { connection, worker } = connect();
    expect(worker.posted[0]).toEqual({
      kind: 'connect',
      url: 'ws://example.test',
      token: 'token-0123456789abcdef',
      nick: 'Ania',
    });
    const events: string[] = [];
    connection.subscribe((event) => events.push(event.kind === 'message' ? event.message.kind : event.kind));
    worker.send({ kind: 'link', state: 'ok' });
    worker.send({
      kind: 'message',
      message: { kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania (2)' },
    });
    worker.send({ kind: 'message', message: { kind: 'room', room: ROOM } });
    worker.send({ kind: 'facts', facts: FACTS });
    const { client } = connection;
    expect(connection.connected).toBe(true);
    expect([client.nick, client.welcomed, client.room?.id]).toEqual(['Ania (2)', true, 'r']);
    expect([client.tick, client.paused, client.speed, client.bufferedTicks, client.worldId]).toEqual([
      7,
      true,
      2,
      3,
      1,
    ]);
    expect(client.latency.clickToApplyMs).toBe(120);
    expect(events).toEqual(['link', 'welcome', 'room']);
  });

  it('keeps a started room over a dropped link, since the relay holds the seat', () => {
    const { connection, worker } = connect();
    const seen: string[] = [];
    connection.subscribe((event) => {
      if (event.kind === 'message') seen.push(event.message.kind);
    });
    worker.send({ kind: 'message', message: { kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania' } });
    worker.send({ kind: 'message', message: { kind: 'room', room: { ...ROOM, state: 'running' } } });
    worker.send({ kind: 'link', state: 'reconnecting' });
    expect(connection.client.welcomed).toBe(false);
    expect(connection.client.room?.id).toBe('r');
    expect(seen).toEqual(['welcome', 'room']);
  });

  it('asks a started room for its seat back on the welcome after a drop, and takes being in it quietly', () => {
    const { connection, worker } = connect();
    const seen: string[] = [];
    connection.subscribe((event) => seen.push(event.kind === 'message' ? event.message.kind : event.kind));
    worker.send({ kind: 'message', message: { kind: 'room', room: { ...ROOM, state: 'running' } } });
    worker.send({ kind: 'link', state: 'reconnecting' });
    worker.send({ kind: 'message', message: { kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania' } });
    expect(worker.posted.at(-1)).toEqual({ kind: 'lobby', name: 'joinRoom', args: ['r'] });
    worker.send({
      kind: 'message',
      message: { kind: 'rejected', of: 'joinRoom', reason: { code: 'alreadyInRoom' } },
    });
    expect(seen).toEqual(['room', 'link', 'welcome']);
    expect(connection.client.room?.id).toBe('r');
  });

  it('ends the game and leaves the room when the room refuses the seat back after a drop', () => {
    const { connection, worker } = connect();
    const events: string[] = [];
    connection.subscribe((event) => {
      if (event.kind === 'failure') events.push(`${event.what}: ${String(event.error)}`);
      else if (event.kind === 'message') events.push(event.message.kind);
    });
    worker.send({ kind: 'message', message: { kind: 'room', room: { ...ROOM, state: 'running' } } });
    worker.send({ kind: 'link', state: 'reconnecting' });
    worker.send({ kind: 'message', message: { kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania' } });
    worker.send({
      kind: 'message',
      message: { kind: 'rejected', of: 'joinRoom', reason: { code: 'gameStarted' } },
    });
    expect(events).toEqual(['room', 'welcome', `room: Error: ${messages().net.removedWhileAway}`, 'left']);
    expect(connection.client.room).toBeNull();
    // A lobby room is left on the drop itself; nothing is asked for it.
    worker.send({ kind: 'message', message: { kind: 'room', room: ROOM } });
    worker.send({ kind: 'link', state: 'reconnecting' });
    worker.send({ kind: 'message', message: { kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania' } });
    expect(worker.posted.filter((message) => message.kind === 'lobby')).toHaveLength(1);
  });

  it('leaves on disposal unless told to keep the seat, and ends the worker once it closed', () => {
    vi.useFakeTimers();
    for (const leave of [true, false]) {
      const { connection, worker } = connect();
      worker.send({ kind: 'message', message: { kind: 'room', room: ROOM } });
      connection.dispose(leave);
      expect(worker.posted.at(-1)).toEqual({ kind: 'leave', leave });
      expect(connection.client.room).toBeNull();
      expect(worker.close).not.toHaveBeenCalled();
      if (leave) worker.send({ kind: 'closed' });
      else vi.runAllTimers();
      expect(worker.close).toHaveBeenCalledOnce();
    }
  });

  it('reports a failure that ends the game and only logs one the link carries', () => {
    const { connection, worker } = connect();
    const failures: { what: string; error: unknown }[] = [];
    connection.subscribe((event) => {
      if (event.kind === 'failure') failures.push({ what: event.what, error: event.error });
    });
    const error = { name: 'Error', message: 'no map', stack: undefined };
    worker.send({ kind: 'failure', what: 'command', error });
    worker.send({ kind: 'failure', what: 'restore', error });
    expect(failures).toHaveLength(1);
    expect(failures[0]?.what).toBe('restore');
    expect(String(failures[0]?.error)).toMatch(/no map/);
  });
});

describe('network connection world requests', () => {
  it('holds a request until a port is bound, and refuses it with null inputs when the port hosts none', async () => {
    const { connection, worker } = connect();
    worker.send({ kind: 'openWorld', requestId: 4, session: SESSION, snapshotTick: 12 });
    await turn();
    expect(worker.kinds()).not.toContain('worldInputs');
    const open = vi.fn(async () => undefined);
    connection.bindWorld({ open, restore: async () => undefined }, vi.fn());
    await turn();
    expect(open).toHaveBeenCalledWith(SESSION, 12, expect.any(Function));
    expect(worker.posted.at(-1)).toEqual({ kind: 'worldInputs', requestId: 4, world: null });
  });

  it('waits for the next game once the last one gave the world up', async () => {
    const { connection, worker } = connect();
    const games = [vi.fn(async () => undefined), vi.fn(async () => undefined)] as const;
    const [last, next] = games.map((open) => ({ open, restore: async () => undefined }));
    if (last === undefined || next === undefined) throw new Error('two games');
    connection.bindWorld(last, vi.fn());
    connection.releaseWorld();
    worker.send({ kind: 'openWorld', requestId: 4, session: SESSION, snapshotTick: null });
    await turn();
    expect(games[0]).not.toHaveBeenCalled();
    connection.bindWorld(next, vi.fn());
    await turn();
    expect(games[0]).not.toHaveBeenCalled();
    expect(games[1]).toHaveBeenCalledOnce();
  });
});

/** The worker's `ready` for an empty world, as the served session's first message. */
function emptyWorldReady(): FromNetWorker<unknown> {
  const ready = {
    delta: packSnapshotDelta({ tick: 0, sequence: 0, rebuild: true, touched: [], removed: [], events: [] }),
    facts: {},
    fog: null,
    timeOrigin: performance.timeOrigin,
    buildMs: 0,
    log: [],
    extras: null,
  };
  return { kind: 'ready', ready } as unknown as FromNetWorker<unknown>;
}

describe('a served world when the connection ends', () => {
  /** A connection serving one world, and a read of it the worker has not answered yet. */
  async function servedWithPendingRead() {
    const { connection, worker } = connect();
    const onWorld = vi.fn();
    connection.bindWorld(
      {
        open: async (_session, _tick, host) => {
          await host({ saveText: null } as never, { speed: 1, paused: true, fogSeat: null } as never);
        },
        restore: async () => undefined,
      },
      onWorld,
    );
    worker.send({ kind: 'openWorld', requestId: 0, session: SESSION, snapshotTick: null });
    await turn();
    worker.send({ kind: 'facts', facts: FACTS });
    worker.send(emptyWorldReady());
    await turn();
    const world = onWorld.mock.calls[0]?.[0];
    if (world === undefined) throw new Error('the world was not served');
    const read = vi.fn();
    const failed = vi.fn();
    world.session.host.landscapeEdits().then(read, failed);
    return { connection, worker, world, read, failed };
  }

  it('leaves a read pending once the game ended the connection, as its view disposes the world', async () => {
    const { connection, worker, world, read, failed } = await servedWithPendingRead();
    connection.dispose(false);
    worker.send({ kind: 'closed' });
    await turn();
    expect([read.mock.calls.length, failed.mock.calls.length]).toEqual([0, 0]);
    world.session.dispose();
  });

  it('fails a read when the worker fails under a running game', async () => {
    const { worker, world, read, failed } = await servedWithPendingRead();
    worker.send({ kind: 'closed' });
    await turn();
    expect(read).not.toHaveBeenCalled();
    expect(failed).toHaveBeenCalledOnce();
    world.session.dispose();
  });
});
