import { describe, expect, it } from 'vitest';
import {
  fittingRooms,
  lastVisits,
  MAX_CHAT_LENGTH,
  MAX_HALL_ACCOUNTS,
  MAX_HALL_CHAT_LINES,
  MAX_LIVE_MATCHES,
  MAX_NICK_LENGTH,
  MAX_OFFICIAL_ANSWER_BYTES,
  MAX_OFFICIAL_MEMBERS,
  MAX_OFFICIAL_RELAYS,
  MAX_OFFICIAL_REQUEST_BYTES,
  MAX_OFFICIAL_ROOMS,
  MAX_ONLINE_PLAYERS,
  MAX_RANKED_ID_LENGTH,
  MAX_RANKED_MAPS,
  MAX_RANKED_NATIONS,
  MAX_RECENT_PLAYERS,
  MAX_RELAY_ID_LENGTH,
  MAX_RELAY_URL_LENGTH,
  MAX_REMOTE_ROOMS,
  MAX_ROOM_NAME_LENGTH,
  MAX_SEATS,
  MAX_SYNC_CHAT_LINES,
  MAX_SYNC_CURSOR_LENGTH,
  MAX_WORLD_ID_LENGTH,
  type OfficialSyncAnswer,
  type OfficialSyncRequest,
  parseSyncAnswer,
  parseSyncRequest,
  type RoomSummary,
} from '../../src/index.js';

const room = (id: string, more: Partial<RoomSummary> = {}): RoomSummary => ({
  id,
  name: 'Evening',
  state: 'lobby',
  members: ['Ann'],
  seats: 2,
  world: { kind: 'map', mapId: 'first' },
  locked: false,
  playedMs: null,
  ...more,
});
const ranked = {
  choice: { kind: 'veto' },
  mapId: null,
  speed: 3,
  rating: 1500,
  account: 'ann',
} as const;

describe('the lobby of a relay on its way to the others', () => {
  it('leaves out what nobody can come into first, and changes no order of a list that fits', () => {
    const rooms = [
      room('running', { state: 'running', playedMs: 1 }),
      room('full ranked', { ranked, members: ['Ann', 'Bea'] }),
      room('ranked', { ranked }),
      room('full, but to watch', { members: ['Ann', 'Bea'] }),
    ];
    const fitting = (most: number) => fittingRooms(rooms, most, (one) => one).map(({ id }) => id);
    expect(fitting(4)).toEqual(rooms.map(({ id }) => id));
    expect(fitting(3)).toEqual(['ranked', 'full, but to watch', 'running']);
    expect(fitting(1)).toEqual(['ranked']);
  });

  it('counts the visits of one account on several relays as one, and so those of a mere nick', () => {
    const visits = [
      { nick: 'Ann', at: 1, account: 'ann' },
      { nick: 'Anna', at: 5, account: 'ann' },
      { nick: 'Bea', at: 2 },
      { nick: 'Bea', at: 3 },
    ];
    expect(lastVisits(visits)).toEqual([visits[1], visits[3]]);
  });
});

describe('the largest sync', () => {
  // The longest character a text may hold for its length takes three bytes.
  const text = (length: number): string => '字'.repeat(length);
  const [nick, account] = [text(MAX_NICK_LENGTH), 'a'.repeat(MAX_RANKED_ID_LENGTH)];
  const [mapId, at] = [text(MAX_WORLD_ID_LENGTH), 8_640_000_000_000_000];
  const [relay, roomId, flag] = ['r'.repeat(MAX_RELAY_ID_LENGTH), 'a1b2c3d4', 'CN'];
  const many = <T>(count: number, one: T): readonly T[] => Array.from({ length: count }, () => one);
  const largestRoom = room(roomId, {
    name: text(MAX_ROOM_NAME_LENGTH),
    state: 'running',
    members: many(MAX_OFFICIAL_MEMBERS, nick),
    seats: MAX_SEATS,
    world: { kind: 'map', mapId },
    playedMs: 1_234_567_890.123_456,
    ranked: { ...ranked, choice: { kind: 'map', mapId }, mapId, account },
  });
  const online = { nick, flag, room: roomId, roomName: text(MAX_ROOM_NAME_LENGTH), account };
  const recent = { nick, at, account };
  const line = { id: account, from: nick, flag, text: text(MAX_CHAT_LENGTH), at, account };
  const cursor = 'c'.repeat(MAX_SYNC_CURSOR_LENGTH);
  const bytes = (body: object): number => Buffer.byteLength(JSON.stringify(body));

  it('fits into a request', () => {
    const request: OfficialSyncRequest = {
      rooms: many(MAX_OFFICIAL_ROOMS, largestRoom),
      players: {
        revision: cursor,
        online: many(MAX_ONLINE_PLAYERS, online),
        recent: many(MAX_RECENT_PLAYERS, recent),
      },
      playersHeard: cursor,
      chat: many(MAX_SYNC_CHAT_LINES, line),
      accounts: many(MAX_HALL_ACCOUNTS, account),
      cursor,
      live: many(MAX_LIVE_MATCHES, account),
    };
    expect(parseSyncRequest(request)).toEqual(request);
    expect(bytes(request)).toBeLessThan(MAX_OFFICIAL_REQUEST_BYTES);
  });

  it('fits into an answer', () => {
    const remote = { relay, url: `wss://${'h'.repeat(MAX_RELAY_URL_LENGTH - 6)}`, room: largestRoom };
    const pairs = Array.from({ length: MAX_SEATS }, (_, a) =>
      Array.from({ length: a }, (_, b) => [a, b] as const),
    ).flat();
    const answer: OfficialSyncAnswer = {
      settings: {
        accepting: true,
        closesAt: at,
        pool: many(MAX_RANKED_MAPS, { mapId, pairs, peace: 180 }),
        nations: Array.from({ length: MAX_RANKED_NATIONS }, (_, i) => i + 1),
        vetoes: MAX_RANKED_MAPS,
        vetoMs: 60_000,
        speeds: [3],
      },
      season: null,
      ticketKey: 'A'.repeat(43),
      unheard: many(MAX_OFFICIAL_RELAYS, relay),
      rooms: many(MAX_REMOTE_ROOMS, remote),
      players: {
        revision: cursor,
        online: many(MAX_ONLINE_PLAYERS, { ...online, relay }),
        recent: many(MAX_RECENT_PLAYERS, recent),
      },
      playersHeard: cursor,
      chat: many(MAX_HALL_CHAT_LINES, { ...line, relay }),
      names: many(MAX_HALL_ACCOUNTS, { account, name: nick }),
      run: account,
      cursor,
    };
    expect(parseSyncAnswer(answer)).toEqual(answer);
    expect(bytes(answer)).toBeLessThan(MAX_OFFICIAL_ANSWER_BYTES);
  });
});
