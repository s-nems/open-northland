import { type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { describe, expect, it } from 'vitest';
import {
  type ClientMessage,
  MAX_RANKED_MAPS,
  MAX_RANKED_NATIONS,
  MAX_RANKED_SPEEDS,
  MAX_REMOTE_ROOMS,
  MAX_TICKET_LENGTH,
  PROTOCOL_VERSION,
  parseClientMessage,
  parseServerMessage,
  type RankedRoomView,
  type RoomSettings,
  type RoomSummary,
  type RoomView,
  type ServerMessage,
  UNDRAWN_MAP_ID,
} from '../../src/index.js';

const VIKING = 1;
const SARACEN = 4;
const EGYPT = 7;
const TICKET = 'eyJhIjoxfQ.c2lnbmF0dXJl-_';
const ANIA = { account: 'ania0000account0', name: 'Ania', rating: 1612, games: 14, won: 9, lost: 5 };
const BJORN = { account: 'bjorn000account0', name: 'Bjorn', rating: 1580, games: 9, won: 5, lost: 4 };

const settings: RoomSettings = {
  name: 'Wieczorem',
  world: { kind: 'map', mapId: UNDRAWN_MAP_ID },
  seed: 0,
  rules: { ...NO_RULE_OVERRIDES, peace: 60 },
  speed: 3,
};
const seats = [
  { player: 0, mode: 'idle', claimable: true, offers: ['idle', 'absent'], color: 0, authoredTribe: VIKING },
] as const;

const ranked: RankedRoomView = {
  phase: 'open',
  choice: { kind: 'veto' },
  rulesRevision: 4,
  mapId: null,
  mapPool: ['zatoka', 'wyspa', 'dolina'],
  speeds: [3, 2],
  nationPool: [VIKING, SARACEN, EGYPT],
  vetoes: 1,
  players: [
    {
      ...ANIA,
      nick: 'Ania#2',
      inside: true,
      gaveUp: false,
      ready: true,
      pausesLeft: 3,
      awayLeftMs: 60_000,
      nations: [EGYPT, SARACEN],
      struck: ['wyspa'],
    },
    {
      ...BJORN,
      nick: 'Bjorn',
      inside: false,
      gaveUp: true,
      ready: true,
      pausesLeft: 3,
      awayLeftMs: 60_000,
    },
  ],
  stakes: { [ANIA.account]: { win: 14, loss: 16 }, [BJORN.account]: { win: 16, loss: 13 } },
  setback: { code: 'setupTimedOut', nick: 'Bjorn' },
};
const room: RoomView = {
  id: 'a1b2c3d4',
  state: 'lobby',
  creator: 'Ania#2',
  settings,
  mapRevision: 2,
  locked: true,
  seats: [],
  members: [],
  ranked,
};
const summary: RoomSummary = {
  id: 'e5f6',
  name: 'Wieczorem',
  state: 'lobby',
  members: ['Mei'],
  seats: 2,
  world: { kind: 'map', mapId: 'wyspa' },
  locked: false,
  playedMs: null,
  ranked: {
    choice: { kind: 'map', mapId: 'wyspa' },
    mapId: 'wyspa',
    speed: 2,
    rating: 1533,
    account: BJORN.account,
  },
};

const CLIENT_MESSAGES: readonly ClientMessage[] = [
  { kind: 'createRankedRoom', name: 'Wieczorem', ticket: TICKET, password: 'tajne hasło' },
  { kind: 'createRankedRoom', name: 'Dolina', ticket: TICKET },
  { kind: 'joinRoom', roomId: 'a1b2c3d4', password: 'tajne hasło', ticket: TICKET },
  { kind: 'setNations', nations: [SARACEN] },
  { kind: 'setRankedRules', choice: { kind: 'map', mapId: 'dolina' }, speed: 2 },
  { kind: 'setRankedRules', choice: { kind: 'veto' } },
  { kind: 'setRankedRules', speed: 3 },
  { kind: 'setReady', ready: true, rulesRevision: 4 },
  { kind: 'veto', maps: ['zatoka', 'wyspa'] },
  { kind: 'veto', maps: [] },
  { kind: 'rankedSetup', mapRevision: 3, settings, seats },
  { kind: 'resign' },
  { kind: 'claimWin' },
  { kind: 'keepWaiting' },
  { kind: 'finish', tick: 12, hash: '0123abcd', world: 0, duel: { winner: 5, by: 'map' } },
  { kind: 'finish', tick: 12, hash: '0123abcd', world: 0, duel: { winner: null, by: 'defeat' } },
];

const SERVER_MESSAGES: readonly ServerMessage[] = [
  { kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania', relay: 'eu', ranked: true },
  { kind: 'room', room },
  { kind: 'rooms', rooms: [], ranked: true },
  { kind: 'rooms', rooms: [summary], remote: [{ relay: 'ap', url: 'wss://relay.example/', room: summary }] },
  {
    kind: 'rankedStart',
    matchId: '6f1c',
    mapId: 'dolina',
    players: [
      { nick: 'Ania#2', seat: 5, nation: EGYPT },
      { nick: 'Bjorn', seat: 0, nation: VIKING },
    ],
  },
  { kind: 'countdown', ms: 5000, cause: 'start' },
  { kind: 'absence', nick: 'Bjorn', allowanceMs: 41_000, claimable: false, autoClaimMs: null },
  { kind: 'absence', nick: 'Bjorn', allowanceMs: 0, claimable: true, autoClaimMs: 299_000 },
  { kind: 'rankedDecided', winner: 'Ania#2', reason: 'resigned', matchId: '6f1c' },
  { kind: 'rankedDecided', winner: null, reason: 'aborted', matchId: '6f1c' },
  {
    kind: 'rankedResult',
    matchId: '6f1c',
    state: 'rated',
    changes: [
      {
        account: ANIA.account,
        nick: 'Ania#2',
        before: 1612,
        after: 1626,
        bonus: 0,
        place: 2,
        placeBefore: 3,
      },
      {
        account: BJORN.account,
        nick: 'Bjorn',
        before: 1580,
        after: 1567,
        bonus: 0,
        place: 5,
        placeBefore: null,
      },
    ],
  },
  { kind: 'rankedResult', matchId: '6f1c', state: 'pending' },
  { kind: 'rejected', of: 'setRankedRules', reason: { code: 'mapNotInPool', mapId: 'forteca' } },
  { kind: 'rejected', of: 'veto', reason: { code: 'tooManyVetoes', most: 2 } },
];

const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
const noSession = (): GameSession => {
  throw new Error('no session here');
};
const serve = (message: unknown) => parseServerMessage(wire(message), noSession);

describe('ranked messages', () => {
  it.each(CLIENT_MESSAGES)('round-trips the client’s $kind', (message) => {
    expect(parseClientMessage(wire(message))).toEqual(message);
  });

  it.each(SERVER_MESSAGES)('round-trips the relay’s $kind', (message) => {
    expect(serve(message)).toEqual(message);
  });

  it('refuses a ticket that is no base64url text or longer than any the server signs', () => {
    const join = (ticket: string) => () => parseClientMessage({ kind: 'joinRoom', roomId: 'a1', ticket });
    for (const ticket of ['', 'a b', 'a+b/c=', 'x'.repeat(MAX_TICKET_LENGTH + 1)])
      expect(join(ticket)).toThrow(/joinRoom\.ticket/);
  });

  it('refuses nations that are none, repeated, too many or no tribe', () => {
    const many = Array.from({ length: MAX_RANKED_NATIONS + 1 }, (_, i) => i + 1);
    for (const nations of [[], [VIKING, VIKING], many, [0], ['egypt'], undefined])
      expect(() => parseClientMessage({ kind: 'setNations', nations })).toThrow(/setNations\.nations/);
  });

  it('refuses vetoes that repeat a map or name more than any pool holds', () => {
    const many = Array.from({ length: MAX_RANKED_MAPS + 1 }, (_, i) => `map${i}`);
    for (const maps of [['zatoka', 'zatoka'], many, [7], undefined])
      expect(() => parseClientMessage({ kind: 'veto', maps })).toThrow(/veto\.maps/);
  });

  it('refuses rules that name no map or no speed', () => {
    const rules = (change: object) => () => parseClientMessage({ kind: 'setRankedRules', ...change });
    for (const choice of [{ kind: 'map' }, { kind: 'any' }, null])
      expect(rules({ choice })).toThrow(/setRankedRules\.choice/);
    for (const speed of [0, '3', null]) expect(rules({ speed })).toThrow(/setRankedRules\.speed/);
  });

  it('refuses a ranked view with no speed to choose, one named twice, or too many', () => {
    const many = Array.from({ length: MAX_RANKED_SPEEDS + 1 }, (_, i) => (i + 1) / 2);
    for (const speeds of [[], [3, 3], many])
      expect(() => serve({ kind: 'room', room: { ...room, ranked: { ...ranked, speeds } } })).toThrow(
        /speeds/,
      );
  });

  it('refuses a third player in a ranked view and a stake below zero', () => {
    const view = (change: object) => ({ kind: 'room', room: { ...room, ranked: { ...ranked, ...change } } });
    const [first] = ranked.players;
    expect(() => serve(view({ players: [...ranked.players, first] }))).toThrow(/players/);
    expect(() => serve(view({ stakes: { [ANIA.account]: { win: -1, loss: 3 } } }))).toThrow(/win/);
  });

  it('refuses a remote room without a WebSocket address, and more of them than the cap', () => {
    const remote = (url: string) => ({ relay: 'ap', url, room: summary });
    const rooms = (list: unknown) => ({ kind: 'rooms', rooms: [], remote: list });
    expect(() => serve(rooms([remote('https://relay.example/')]))).toThrow(/url/);
    const many = Array.from({ length: MAX_REMOTE_ROOMS + 1 }, () => remote('wss://relay.example/'));
    expect(() => serve(rooms(many))).toThrow(/rooms\.remote/);
  });
});
