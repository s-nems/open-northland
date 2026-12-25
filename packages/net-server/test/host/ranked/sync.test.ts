import type {
  OfficialChatLine,
  OfficialName,
  OfficialSyncAnswer,
  OfficialSyncRequest,
  RemoteRoom,
  RoomSummary,
} from '@open-northland/net-protocol';
import { MAX_SYNC_CHAT_LINES } from '@open-northland/net-protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiAnswer } from '../../../src/host/ranked/api-client.js';
import { SYNC_BUSY_MS, SYNC_IDLE_MS, Sync, UNREACHABLE_AFTER_MS } from '../../../src/host/ranked/sync.js';
import { RANKED_SETTINGS } from '../../support/ranked-host.js';

const TICKET_KEY = 'A'.repeat(43);
/** How far the server's clock is ahead of the relay's. */
const AHEAD_MS = 5000;

const room = (id: string): RoomSummary => ({
  id,
  name: 'Evening',
  state: 'lobby',
  members: ['Ania'],
  seats: 2,
  world: { kind: 'map', mapId: 'zatoka' },
  locked: false,
  playedMs: null,
  ranked: { choice: { kind: 'veto' }, mapId: null, speed: 3, rating: 1500, account: 'ania' },
});
const line = (text: string): OfficialChatLine => ({ id: text, from: 'Ania', text, at: 1 });

describe('the sync with the accounts server', () => {
  const relay = {
    hallOccupied: false,
    rooms: [] as RoomSummary[],
    rankedRooms: () => relay.rooms,
    shown: [] as readonly RemoteRoom[],
    showRemoteRooms: (rooms: readonly RemoteRoom[]) => {
      relay.shown = rooms;
    },
    rankedPointsMoved: () => undefined,
    heard: [] as OfficialChatLine[],
    hearHall: (lines: readonly OfficialChatLine[]) => {
      relay.heard.push(...lines);
    },
    own: [] as OfficialChatLine[],
    ownHallLines: () => relay.own,
    hallAccounts: () => ['ania'],
    named: [] as readonly OfficialName[],
    learnNames: (names: readonly OfficialName[]) => {
      relay.named = names;
    },
  };
  let requests: OfficialSyncRequest[];
  let answer: OfficialSyncAnswer | null;
  let sync: Sync;
  let back: number;
  let now: number;
  const events: string[] = [];

  beforeEach(() => {
    Object.assign(relay, { hallOccupied: false, rooms: [], shown: [], heard: [], own: [], named: [] });
    requests = [];
    answer = {
      settings: RANKED_SETTINGS,
      season: { id: 1, name: 'First' },
      ticketKey: TICKET_KEY,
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
          requests.push(body as OfficialSyncRequest);
          const failure: ApiAnswer<T> = { ok: false, remedy: 'later', reason: 'gone' };
          return answer === null ? failure : { ok: true, body: parse(JSON.parse(JSON.stringify(answer))) };
        },
        onOwnClock: (time) => time - AHEAD_MS,
        onServerClock: (time) => time + AHEAD_MS,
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

  it('hurries while somebody is in the hall or the others do not know of a room', async () => {
    await pass(1000);
    await pass(SYNC_BUSY_MS * 2);
    expect(requests).toHaveLength(1);
    relay.hallOccupied = true;
    await pass(SYNC_BUSY_MS);
    expect(requests).toHaveLength(2);
    relay.hallOccupied = false;
    relay.rooms = [room('r1')];
    await pass(SYNC_BUSY_MS);
    expect(requests.at(-1)?.rooms).toEqual(relay.rooms);
    const sent = requests.length;
    await pass(SYNC_BUSY_MS * 2);
    expect(requests).toHaveLength(sent);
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
    const remote = { relay: 'ap', url: 'wss://ap.example.org/', room: room('r2') };
    answer = answer && { ...answer, rooms: [remote] };
    const good = answer;
    await pass(1000);
    expect(sync.reachable).toBe(true);
    expect(relay.shown).toEqual([remote]);
    expect(back).toBe(1);
    answer = null;
    await pass(UNREACHABLE_AFTER_MS - 1000);
    expect(sync.reachable).toBe(true);
    await pass(1000);
    expect(sync.reachable).toBe(false);
    expect(relay.shown).toEqual([]);
    answer = good;
    await pass(SYNC_IDLE_MS);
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
    relay.hallOccupied = true;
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
    relay.hallOccupied = true;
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

  it('asks at every sync what the accounts in the hall are called', async () => {
    answer = answer && { ...answer, names: [{ account: 'ania', name: null }] };
    await pass(1000);
    expect(requests[0]?.accounts).toEqual(['ania']);
    expect(relay.named).toEqual([{ account: 'ania', name: null }]);
  });

  it('brings a line again that changed while it was on its way', async () => {
    relay.hallOccupied = true;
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

  it('lets in the lines and rooms of the other relays, never its own', async () => {
    answer = answer && {
      ...answer,
      rooms: ['eu', 'ap'].map((id) => ({ relay: id, url: 'wss://r.example.org/', room: room(id) })),
      chat: [
        { ...line('echo'), relay: 'eu' },
        { ...line('hello'), relay: 'ap' },
      ],
    };
    await pass(1000);
    expect(relay.shown.map((remote) => remote.relay)).toEqual(['ap']);
    expect(relay.heard.map(({ text }) => text)).toEqual(['hello']);
  });

  it('takes a fault of the relay’s for a failed exchange, and goes on', async () => {
    vi.spyOn(relay, 'hearHall').mockImplementationOnce(() => {
      throw new Error('hall fault');
    });
    await pass(1000);
    expect(sync.reachable).toBe(false);
    await pass(SYNC_IDLE_MS);
    expect(sync.reachable).toBe(true);
  });
});
