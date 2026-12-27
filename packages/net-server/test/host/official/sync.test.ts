import type {
  OfficialChatLine,
  OfficialName,
  OfficialPlayers,
  OfficialSyncAnswer,
  OfficialSyncRequest,
  RemotePlayers,
  RoomSummary,
} from '@open-northland/net-protocol';
import { MAX_REMOTE_ROOMS, MAX_SYNC_CHAT_LINES } from '@open-northland/net-protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiAnswer } from '../../../src/host/official/api-client.js';
import {
  SYNC_BUSY_MS,
  SYNC_GAP_MS,
  SYNC_IDLE_MS,
  Sync,
  UNREACHABLE_AFTER_MS,
} from '../../../src/host/official/sync.js';
import { EMPTY_LOBBY, type RemoteLobby } from '../../../src/relay/hall/presence.js';
import { RANKED_SETTINGS } from '../../support/official-host.js';

const TICKET_KEY = 'A'.repeat(43);
/** How far the server's clock is ahead of the relay's. */
const AHEAD_MS = 5000;
const AP_URL = 'wss://ap.example.org/';
const NOBODY: OfficialPlayers = { online: [], recent: [] };

const room = (id: string): RoomSummary => ({
  id,
  name: 'Evening',
  state: 'lobby',
  members: ['Ania'],
  seats: 2,
  world: { kind: 'map', mapId: 'zatoka' },
  locked: false,
  playedMs: null,
  ranked: { choice: { kind: 'veto' }, speed: 3, rating: 1500, account: 'ania' },
});
const line = (text: string): OfficialChatLine => ({ id: text, from: 'Ania', text, at: 1 });

describe('the sync with the accounts server', () => {
  const relay = {
    rooms: [] as RoomSummary[],
    players: NOBODY,
    shown: EMPTY_LOBBY,
    heard: [] as OfficialChatLine[],
    own: [] as OfficialChatLine[],
    named: [] as readonly OfficialName[],
    hall: {
      occupied: false,
      ownLobby: () => ({ rooms: relay.rooms, players: relay.players }),
      showRemote: (lobby: RemoteLobby) => {
        relay.shown = lobby;
      },
      hear: (lines: readonly OfficialChatLine[]) => {
        relay.heard.push(...lines);
      },
      ownLines: () => relay.own,
      accounts: () => ['ania'],
    },
    rankedPointsMoved: () => undefined,
    learnNames: (names: readonly OfficialName[]) => {
      relay.named = names;
    },
  };
  let requests: OfficialSyncRequest[];
  let answer: Omit<OfficialSyncAnswer, 'playersHeard'> | null;
  /** The revision of the relay's players that the server has. */
  let has: string | null;
  let sync: Sync;
  let back: number;
  let now: number;
  let ahead: number;
  const events: string[] = [];

  beforeEach(() => {
    relay.hall.occupied = false;
    Object.assign(relay, { rooms: [], players: NOBODY, shown: EMPTY_LOBBY, heard: [], own: [], named: [] });
    ahead = AHEAD_MS;
    requests = [];
    has = null;
    answer = {
      settings: RANKED_SETTINGS,
      season: { id: 1, name: 'First' },
      ticketKey: TICKET_KEY,
      unheard: [],
      rooms: [],
      players: null,
      chat: [],
      names: [],
      run: 'run-1',
      cursor: 'c1',
    };
    back = 0;
    now = 0;
    events.length = 0;
    sync = new Sync({
      api: {
        ask: async <T>(_method: string, _path: string, body: object, parse: (body: unknown) => T) => {
          const request = body as OfficialSyncRequest;
          requests.push(request);
          // It has heard them though its answer is lost.
          has = request.players?.revision ?? has;
          const failure: ApiAnswer<T> = { ok: false, remedy: 'later', reason: 'gone' };
          const answered = JSON.stringify({ ...answer, playersHeard: has });
          return answer === null ? failure : { ok: true, body: parse(JSON.parse(answered)) };
        },
        onOwnClock: (time) => time - ahead,
        onServerClock: (time) => time + ahead,
      },
      relayId: 'eu',
      relay: () => relay,
      live: () => ['m1'],
      ticketKey: () => undefined,
      back: () => back++,
      log: (event) => events.push(event),
    });
  });

  /** Let `ms` pass poll by poll, each exchange over before the next poll. */
  const pass = async (ms: number, step = 1000): Promise<void> => {
    for (let end = now + ms; now < end; ) {
      now += step;
      sync.poll(now);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };

  it('keeps one settings object until something in them changes, closing by the relay’s own clock', async () => {
    expect(sync.settings).toBeNull();
    await pass(1000);
    const { settings } = sync;
    expect(settings).toEqual(RANKED_SETTINGS);
    await pass(SYNC_IDLE_MS);
    expect(requests.length).toBeGreaterThan(1);
    expect(sync.settings).toBe(settings);
    answer = answer && { ...answer, settings: { ...RANKED_SETTINGS, closesAt: 60_000 } };
    await pass(SYNC_IDLE_MS);
    expect(sync.settings?.closesAt).toBe(60_000 - AHEAD_MS);
    answer = answer && { ...answer, season: null };
    await pass(SYNC_IDLE_MS);
    expect(sync.settings).toBeNull();
  });

  it('hurries while somebody is in the hall, and rests while nothing happens', async () => {
    await pass(1000);
    await pass(SYNC_IDLE_MS - 1000);
    expect(requests).toHaveLength(1);
    await pass(1000);
    expect(requests).toHaveLength(2);
    relay.hall.occupied = true;
    await pass(5 * SYNC_BUSY_MS, SYNC_GAP_MS);
    expect(requests).toHaveLength(7);
  });

  it('tells of what happens here at once, and once', async () => {
    await pass(1000);
    const ania = { nick: 'Ania', room: null };
    const happens = [
      () => sync.said(line('hej')),
      () => Object.assign(relay, { rooms: [room('r1')] }),
      () => Object.assign(relay, { players: { online: [ania], recent: [] } }),
    ];
    for (const happen of happens) {
      const sent = requests.length;
      happen();
      await pass(SYNC_GAP_MS, SYNC_GAP_MS);
      expect(requests).toHaveLength(sent + 1);
      await pass(4 * SYNC_BUSY_MS, SYNC_GAP_MS);
      expect(requests).toHaveLength(sent + 1);
    }
    expect(requests.slice(1)).toMatchObject([
      { chat: [{ text: 'hej' }], rooms: [], players: null },
      { chat: [], rooms: relay.rooms, players: null },
      { chat: [], rooms: relay.rooms, players: { online: [ania] } },
    ]);
  });

  it('does not hurry a silent server for what happens here', async () => {
    await pass(1000);
    answer = null;
    sync.said(line('hej'));
    const sent = requests.length;
    await pass(4 * SYNC_BUSY_MS, SYNC_GAP_MS);
    expect(requests.length - sent).toBeLessThanOrEqual(5);
  });

  it('brings its players only when they changed, however the clocks are corrected', async () => {
    relay.hall.occupied = true;
    relay.players = { online: [], recent: [{ nick: 'Ania', at: 1000 }] };
    const brought = () =>
      requests.splice(0).map(({ players }) => players?.recent.map(({ at }) => at) ?? null);
    await pass(SYNC_BUSY_MS);
    ahead += 3;
    await pass(2 * SYNC_BUSY_MS);
    expect(brought()).toEqual([[1000 + AHEAD_MS], null, null]);
    relay.players = { online: [], recent: [{ nick: 'Ania', at: 2000 }] };
    await pass(2 * SYNC_BUSY_MS);
    expect(brought()).toEqual([[2000 + AHEAD_MS + 3], null]);
  });

  it('brings its players again to a server that has others of its, or none', async () => {
    relay.hall.occupied = true;
    const [before, after] = [NOBODY, { online: [{ nick: 'Ania', room: null }], recent: [] }];
    const brought = () => requests.splice(0).map(({ players }) => players?.online.length ?? null);
    await pass(SYNC_BUSY_MS);
    const good = answer;
    answer = null;
    relay.players = after;
    await pass(SYNC_BUSY_MS);
    relay.players = before;
    answer = good;
    await pass(3 * SYNC_BUSY_MS);
    expect(brought()).toEqual([0, 1, null, 0, null]);
    // It took a sync that was long on its way, or started anew.
    for (const other of ['older', null]) {
      has = other;
      await pass(3 * SYNC_BUSY_MS);
      expect(brought()).toEqual([null, 0, null]);
    }
  });

  it('names the players it has heard of, and shows them until they change', async () => {
    relay.hall.occupied = true;
    const players = (nick: string): RemotePlayers => ({
      revision: `of-${nick}`,
      online: [{ nick, relay: 'ap', room: null }],
      recent: [],
    });
    answer = answer && { ...answer, players: players('Mei') };
    await pass(SYNC_BUSY_MS);
    answer = answer && { ...answer, players: null };
    await pass(SYNC_BUSY_MS);
    expect(requests.map(({ playersHeard }) => playersHeard)).toEqual([null, 'of-Mei']);
    expect(relay.shown.online.map(({ nick }) => nick)).toEqual(['Mei']);
    answer = answer && { ...answer, players: players('Jun') };
    await pass(SYNC_BUSY_MS);
    expect(relay.shown.online.map(({ nick }) => nick)).toEqual(['Jun']);
  });

  it('keeps what it knew of a relay until a server that has just started hears it', async () => {
    relay.hall.occupied = true;
    const playing = { ...room('r2'), state: 'running', playedMs: 5000 } as const;
    const lobby = (nick: string) => ({
      rooms: [{ relay: 'ap', url: AP_URL, room: playing }],
      players: {
        revision: nick,
        online: [{ nick, relay: 'ap', room: 'r2' }],
        recent: [{ nick: 'Jun', at: 9000 }],
      },
    });
    const good = answer && { ...answer, ...lobby('Mei') };
    const none = { rooms: [], players: { revision: 'none', online: [], recent: [] } };
    answer = good;
    await pass(SYNC_BUSY_MS);
    answer = good && { ...good, ...none, run: 'run-2', unheard: ['ap'] };
    await pass(SYNC_BUSY_MS);
    answer = answer && { ...answer, players: null };
    await pass(2 * SYNC_BUSY_MS);
    expect(relay.shown.rooms.map(({ room }) => room.playedMs)).toEqual([5000 + 3 * SYNC_BUSY_MS]);
    expect(relay.shown.online.map(({ nick }) => nick)).toEqual(['Mei']);
    expect(relay.shown.recent.map(({ nick }) => nick)).toEqual(['Jun']);
    answer = answer && { ...answer, unheard: [] };
    await pass(SYNC_BUSY_MS);
    expect(relay.shown).toEqual(EMPTY_LOBBY);
  });

  it('shows no more rooms than a client takes, those it kept of a relay not heard yet included', async () => {
    const rooms = (id: string, count: number, state: RoomSummary['state']) =>
      Array.from({ length: count }, (_, i) => ({ relay: id, url: AP_URL, room: { ...room(`${i}`), state } }));
    answer = answer && { ...answer, rooms: rooms('na', 1, 'lobby') };
    await pass(SYNC_IDLE_MS);
    answer = answer && {
      ...answer,
      run: 'run-2',
      unheard: ['na'],
      rooms: rooms('ap', MAX_REMOTE_ROOMS, 'running'),
    };
    await pass(SYNC_IDLE_MS);
    expect(relay.shown.rooms).toHaveLength(MAX_REMOTE_ROOMS);
    expect(relay.shown.rooms[0]?.relay).toBe('na');
  });

  it('tries again soon when its very first word finds nobody', async () => {
    const later = answer;
    answer = null;
    await pass(1000);
    answer = later;
    await pass(SYNC_BUSY_MS);
    expect(sync.reachable).toBe(true);
  });

  it('closes ranked games once the server has been silent for a while, and opens them when it is back', async () => {
    const remote = { relay: 'ap', url: AP_URL, room: room('r2') };
    const mei = { nick: 'Mei', relay: 'ap', room: 'r2' };
    answer = answer && {
      ...answer,
      rooms: [remote],
      players: { revision: 'p1', online: [mei], recent: [{ nick: 'Jun', at: AHEAD_MS }] },
    };
    const good = answer;
    await pass(1000);
    expect(sync.reachable).toBe(true);
    const lobby = { rooms: [remote], online: [mei], recent: [{ nick: 'Jun', at: 0 }] };
    expect(relay.shown).toEqual(lobby);
    expect(back).toBe(1);
    answer = null;
    await pass(UNREACHABLE_AFTER_MS - 1000);
    expect(sync.reachable).toBe(true);
    await pass(1000);
    expect(sync.reachable).toBe(false);
    expect(relay.shown).toEqual(EMPTY_LOBBY);
    answer = good;
    await pass(SYNC_IDLE_MS);
    expect(requests.at(-1)?.playersHeard).toBeNull();
    expect(relay.shown).toEqual(lobby);
    expect(sync.reachable).toBe(true);
    expect(back).toBe(2);
    expect(events).toEqual([
      'ranked settings',
      'accounts server reached',
      'accounts server silent',
      'ranked games closed',
      'accounts server reached',
    ]);
  });

  it('brings every line said here once, those the server missed included', async () => {
    relay.hall.occupied = true;
    const good = answer;
    await pass(1000);
    answer = null;
    sync.said(line('one'));
    await pass(SYNC_BUSY_MS);
    expect(requests.at(-1)).toMatchObject({ cursor: 'c1', chat: [{ text: 'one' }], live: ['m1'] });
    for (let i = 0; i < MAX_SYNC_CHAT_LINES; i++) sync.said(line(`${i}`));
    answer = good && { ...good, cursor: 'c2' };
    await pass(SYNC_BUSY_MS);
    expect(requests.at(-1)?.chat).toHaveLength(MAX_SYNC_CHAT_LINES);
    expect(requests.at(-1)?.chat[0]?.text).toBe('one');
    await pass(SYNC_BUSY_MS);
    expect(requests.at(-1)).toMatchObject({ cursor: 'c2', chat: [{ text: `${MAX_SYNC_CHAT_LINES - 1}` }] });
    await pass(SYNC_BUSY_MS);
    expect(requests.at(-1)?.chat).toEqual([]);
  });

  it('brings all that the hall kept to a server that has just started, and once to each', async () => {
    relay.hall.occupied = true;
    relay.own = [line('kept'), line('also kept')];
    const brought = () => requests.splice(0).flatMap(({ chat }) => chat.map(({ text }) => text));
    await pass(3 * SYNC_BUSY_MS);
    expect(brought()).toEqual(['kept', 'also kept']);
    answer = answer && { ...answer, run: 'run-2' };
    relay.own.push(line('new'));
    sync.said(line('new'));
    await pass(3 * SYNC_BUSY_MS);
    expect(brought()).toEqual(['new', 'kept', 'also kept']);
  });

  it('asks now and then what the accounts in the hall are called, and a server that has just started', async () => {
    relay.hall.occupied = true;
    answer = answer && { ...answer, names: [{ account: 'ania', name: null }] };
    const asked = () => requests.splice(0).flatMap(({ accounts }, i) => (accounts.length === 0 ? [] : [i]));
    await pass(SYNC_IDLE_MS + SYNC_BUSY_MS);
    expect(relay.named).toEqual([{ account: 'ania', name: null }]);
    expect(asked()).toEqual([0, SYNC_IDLE_MS / SYNC_BUSY_MS]);
    answer = answer && { ...answer, run: 'run-2' };
    await pass(4 * SYNC_BUSY_MS);
    expect(asked()).toEqual([1]);
  });

  it('brings a line again that changed while it was on its way', async () => {
    relay.hall.occupied = true;
    await pass(1000);
    sync.said(line('one'));
    now += SYNC_BUSY_MS;
    sync.poll(now);
    sync.said({ ...line('one'), account: 'ania' });
    await pass(2 * SYNC_BUSY_MS);
    const brought = requests.flatMap(({ chat }) => chat.map(({ account }) => account));
    expect(brought).toEqual([undefined, 'ania']);
  });

  it('sends and takes lines by the server’s clock, and shows them by its own', async () => {
    sync.said({ ...line('here'), at: 10_000 });
    answer = answer && { ...answer, chat: [{ ...line('there'), at: 20_000, relay: 'ap' }] };
    await pass(1000);
    expect(requests[0]?.chat[0]?.at).toBe(10_000 + AHEAD_MS);
    expect(relay.heard[0]?.at).toBe(20_000 - AHEAD_MS);
  });

  it('lets in the lines, rooms and players of the other relays, never its own', async () => {
    answer = answer && {
      ...answer,
      rooms: ['eu', 'ap'].map((id) => ({ relay: id, url: 'wss://r.example.org/', room: room(id) })),
      players: {
        revision: 'p1',
        online: ['eu', 'ap'].map((id) => ({ nick: id, relay: id, room: null })),
        recent: [],
      },
      chat: [
        { ...line('echo'), relay: 'eu' },
        { ...line('hello'), relay: 'ap' },
      ],
    };
    await pass(1000);
    expect(relay.shown.rooms.map((remote) => remote.relay)).toEqual(['ap']);
    expect(relay.shown.online.map((player) => player.relay)).toEqual(['ap']);
    expect(relay.heard.map(({ text }) => text)).toEqual(['hello']);
  });

  it('takes a fault of the relay’s for a failed exchange, and goes on', async () => {
    vi.spyOn(relay.hall, 'hear').mockImplementationOnce(() => {
      throw new Error('hall fault');
    });
    await pass(1000);
    expect(sync.reachable).toBe(false);
    await pass(SYNC_IDLE_MS);
    expect(sync.reachable).toBe(true);
  });
});
