import { describe, expect, it } from 'vitest';
import {
  MAX_HALL_ACCOUNTS,
  MAX_OFFICIAL_MEMBERS,
  MAX_OFFICIAL_ROOMS,
  MAX_ONLINE_PLAYERS,
  MAX_SYNC_CHAT_LINES,
  OFFICIAL_ROUTES,
  type OfficialMatchResult,
  type OfficialMatchStart,
  type OfficialResultAnswer,
  type OfficialStakesAnswer,
  type OfficialSyncAnswer,
  type OfficialSyncRequest,
  type OfficialTicket,
  officialRefusalOf,
  officialSignedText,
  parseMatchResult,
  parseMatchStart,
  parseResultAnswer,
  parseStakesAnswer,
  parseStakesRequest,
  parseSyncAnswer,
  parseSyncRequest,
  parseTicketPayload,
  type RoomSummary,
  splitTicket,
  TICKET_VERSION,
} from '../../src/index.js';

const ANN = 'ann0000000000000';
const BEA = 'bea0000000000000';
const TIME = 1_900_000_000_000;

const room: RoomSummary = {
  id: 'r1',
  name: 'Evening',
  state: 'lobby',
  members: ['Ann'],
  seats: 2,
  world: { kind: 'map', mapId: 'first' },
  locked: false,
  playedMs: null,
  ranked: { choice: { kind: 'map', mapId: 'first' }, speed: 3, rating: 1500, account: ANN },
};
const line = { id: 'l1', from: 'Ann', flag: 'PL', text: 'anyone?', at: TIME };
const plainRoom: RoomSummary = {
  id: 'r2',
  name: 'Anybody',
  state: 'running',
  members: ['Bea'],
  seats: 6,
  world: { kind: 'map', mapId: 'second' },
  locked: true,
  playedMs: 5000,
};
const online = { nick: 'Ann', flag: 'PL', room: 'r1', account: ANN };
const recent = { nick: 'Cid', at: TIME };
const syncRequest: OfficialSyncRequest = {
  rooms: [room, plainRoom],
  players: {
    revision: 'b1:3',
    online: [online, { nick: 'Bea', room: null }],
    recent: [{ ...recent, account: BEA }],
  },
  playersHeard: 'b1:4',
  chat: [line, { ...line, id: 'l2', account: ANN }],
  accounts: [ANN, BEA],
  cursor: 'b1:7',
  live: ['m1'],
};
const syncAnswer: OfficialSyncAnswer = {
  settings: {
    accepting: true,
    closesAt: null,
    pool: [{ mapId: 'first', pairs: [[0, 1]], peace: 60 }],
    nations: [1, 2],
    vetoes: 1,
    speeds: [3, 2],
  },
  season: { id: 1, name: 'First' },
  ticketKey: 'A'.repeat(43),
  unheard: ['ap'],
  rooms: [
    { relay: 'na', url: 'wss://na.example', room },
    { relay: 'na', url: 'wss://na.example', room: plainRoom },
  ],
  players: { revision: 'b1:5', online: [{ ...online, relay: 'na' }], recent: [recent] },
  playersHeard: 'b1:3',
  chat: [
    { ...line, relay: 'na' },
    { id: 'l2', from: null, text: 'hello', at: TIME, relay: 'na' },
  ],
  names: [
    { account: ANN, name: 'Ann' },
    { account: BEA, name: null },
  ],
  run: 'run-1',
  cursor: 'b1:8',
};
const start: OfficialMatchStart = {
  map: 'first',
  speed: 2,
  players: [
    { account: ANN, seat: 0, nation: 1 },
    { account: BEA, seat: 1, nation: 2 },
  ],
  at: TIME,
  sentAt: TIME + 5,
};
const result: OfficialMatchResult = {
  outcome: {
    winner: ANN,
    reason: 'map',
    tick: 9000,
    review: false,
    recorded: true,
  },
  endedAt: TIME,
  sentAt: TIME + 5,
};
const stakes: OfficialStakesAnswer = {
  stakes: { [ANN]: { win: 12, loss: 9 }, [BEA]: { win: 9, loss: 12 } },
  standings: {
    [ANN]: { rating: 1512, games: 3, won: 2, lost: 1 },
    [BEA]: { rating: 1488, games: 5, won: 2, lost: 3 },
  },
};
const rated: OfficialResultAnswer = {
  state: 'rated',
  changes: [
    { account: ANN, before: 1500, after: 1512, bonus: 0, place: 1, placeBefore: null },
    { account: BEA, before: 1500, after: 1488, bonus: 0, place: 2, placeBefore: 1 },
  ],
};
const ticket: OfficialTicket = {
  v: TICKET_VERSION,
  for: 'ranked',
  account: ANN,
  name: 'Ann',
  rating: 1512,
  games: 3,
  won: 2,
  lost: 1,
  relay: 'eu',
  exp: TIME,
  nonce: 'n0',
};

/** What arrives, with a field a newer sender added. */
const sent = (body: object): unknown => JSON.parse(JSON.stringify({ ...body, later: 1 }));

describe('the official link', () => {
  it('reads back every body as it was written, but for fields it does not know', () => {
    expect(parseSyncRequest(sent(syncRequest))).toEqual(syncRequest);
    expect(parseSyncAnswer(sent(syncAnswer))).toEqual(syncAnswer);
    const unchanged = { ...syncRequest, players: null, playersHeard: null };
    expect(parseSyncRequest(sent(unchanged))).toEqual(unchanged);
    const nothing = { ...syncAnswer, players: null, playersHeard: null };
    expect(parseSyncAnswer(sent(nothing))).toEqual(nothing);
    expect(parseSyncAnswer(sent({ ...syncAnswer, ticketKey: null })).ticketKey).toBeNull();
    expect(parseStakesRequest(sent({ accounts: [ANN, BEA] }))).toEqual({ accounts: [ANN, BEA] });
    expect(parseStakesAnswer(sent(stakes))).toEqual(stakes);
    const waiting = { stakes: null, standings: { [ANN]: stakes.standings[ANN] } };
    expect(parseStakesRequest({ accounts: [ANN] })).toEqual({ accounts: [ANN] });
    expect(parseStakesAnswer(sent(waiting))).toEqual(waiting);
    expect(parseMatchStart(sent(start))).toEqual(start);
    expect(parseMatchResult(sent(result))).toEqual(result);
    expect(parseResultAnswer(sent(rated))).toEqual(rated);
    expect(parseTicketPayload(sent(ticket))).toEqual(ticket);
    const { rating: _rating, games: _games, won: _won, lost: _lost, ...who } = ticket;
    expect(parseTicketPayload(sent({ ...ticket, for: 'entry' }))).toEqual({ ...who, for: 'entry' });
  });

  it('refuses a body with one value out of its bounds', () => {
    const [first] = start.players;
    for (const [parse, body] of [
      [
        parseSyncRequest,
        { ...syncRequest, players: { ...syncRequest.players, online: [{ ...online, account: 'a b' }] } },
      ],
      [
        parseSyncRequest,
        {
          ...syncRequest,
          players: { ...syncRequest.players, online: Array(MAX_ONLINE_PLAYERS + 1).fill(online) },
        },
      ],
      [parseSyncRequest, { ...syncRequest, players: { online: [online], recent: [] } }],
      [parseSyncRequest, { ...syncRequest, playersHeard: 'b 1' }],
      [parseSyncAnswer, { ...syncAnswer, playersHeard: undefined }],
      [parseSyncAnswer, { ...syncAnswer, unheard: ['A P'] }],
      [parseSyncAnswer, { ...syncAnswer, players: { revision: 'b1:5', online: [online], recent: [] } }],
      [parseSyncRequest, { ...syncRequest, rooms: Array(MAX_OFFICIAL_ROOMS + 1).fill(room) }],
      [
        parseSyncRequest,
        { ...syncRequest, rooms: [{ ...room, members: Array(MAX_OFFICIAL_MEMBERS + 1).fill('Ann') }] },
      ],
      [parseSyncRequest, { ...syncRequest, chat: Array(MAX_SYNC_CHAT_LINES + 1).fill(line) }],
      [parseSyncRequest, { ...syncRequest, chat: [{ ...line, text: 'two\nlines' }] }],
      [parseSyncRequest, { ...syncRequest, live: ['../m1'] }],
      [parseSyncRequest, { ...syncRequest, chat: [{ ...line, id: 'l 1' }] }],
      [parseSyncRequest, { ...syncRequest, chat: [{ from: 'Ann', text: 'no id', at: TIME }] }],
      [parseSyncAnswer, { ...syncAnswer, chat: [line] }],
      [parseSyncAnswer, { ...syncAnswer, run: '' }],
      [parseSyncRequest, { ...syncRequest, chat: [{ ...line, account: 'a b' }] }],
      [parseSyncRequest, { ...syncRequest, chat: [{ ...line, from: null, account: ANN }] }],
      [parseSyncRequest, { ...syncRequest, accounts: Array(MAX_HALL_ACCOUNTS + 1).fill(ANN) }],
      [parseSyncRequest, { ...syncRequest, accounts: ['../ann'] }],
      [parseSyncAnswer, { ...syncAnswer, names: Array(MAX_HALL_ACCOUNTS + 1).fill(syncAnswer.names[0]) }],
      [parseSyncAnswer, { ...syncAnswer, names: [{ account: ANN }] }],
      [parseSyncAnswer, { ...syncAnswer, names: [{ account: ANN, name: 'two\nlines' }] }],
      [parseSyncAnswer, { ...syncAnswer, ticketKey: 'short' }],
      [parseSyncAnswer, { ...syncAnswer, settings: { ...syncAnswer.settings, pool: [] } }],
      [parseSyncAnswer, { ...syncAnswer, settings: { ...syncAnswer.settings, speeds: [] } }],
      [parseStakesRequest, { accounts: [ANN, ANN] }],
      [parseStakesRequest, { accounts: [] }],
      [parseMatchStart, { ...start, players: [first] }],
      [parseMatchStart, { ...start, players: [first, { ...first, account: BEA }] }],
      [parseMatchStart, { ...start, at: -1 }],
      [parseMatchStart, { ...start, speed: 0 }],
      [parseMatchResult, { ...result, outcome: { ...result.outcome, reason: 'luck' } }],
      [parseResultAnswer, { ...rated, state: 'pending' }],
      [parseTicketPayload, { ...ticket, v: TICKET_VERSION + 1 }],
      [parseTicketPayload, { ...ticket, relay: 'EU 1' }],
      [parseTicketPayload, { ...ticket, for: 'sale' }],
      [parseTicketPayload, { ...ticket, rating: undefined }],
    ] as const) {
      expect(() => parse(body), JSON.stringify(body).slice(0, 200)).toThrow();
    }
  });

  it('leaves out a room of another relay that it cannot read, and nothing else', () => {
    const [first, second] = syncAnswer.rooms;
    const strange = { ...first, room: { ...room, state: 'paused' } };
    const { rooms, chat } = parseSyncAnswer(sent({ ...syncAnswer, rooms: [first, strange, second] }));
    expect(rooms).toEqual([first, second]);
    expect(chat).toEqual(syncAnswer.chat);
  });

  it('signs all that names a request, the body by its hash', () => {
    const path = OFFICIAL_ROUTES.result('m1');
    expect(officialSignedText({ method: 'POST', path, time: TIME, sha256: 'ab', relay: 'eu' })).toBe(
      `POST\n/v1/relay/matches/m1/result\n${TIME}\nab\neu`,
    );
  });

  it('takes a ticket apart and nothing else', () => {
    expect(splitTicket('ab_-.cd')).toEqual({ payload: 'ab_-', signature: 'cd' });
    for (const text of ['', 'abcd', 'ab.cd.ef', 'a b.cd', '.cd']) expect(splitTicket(text)).toBeNull();
  });

  it('knows a refusal by its code alone', () => {
    expect(officialRefusalOf({ error: 'matchUnknown' })).toBe('matchUnknown');
    for (const body of [null, 'busy', {}, { error: 'toString' }, { error: 1 }]) {
      expect(officialRefusalOf(body)).toBeNull();
    }
  });
});
