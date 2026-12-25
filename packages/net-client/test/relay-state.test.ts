import { type GameSession, NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { RelayClient, RelayState } from '@open-northland/net-client';
import {
  type ChatLine,
  MAX_CHAT_HISTORY_LINES,
  PROTOCOL_VERSION,
  type RoomView,
} from '@open-northland/net-protocol';
import { expect, it } from 'vitest';

const SESSION: GameSession = {
  world: { kind: 'map', mapId: 'test' },
  seed: 3,
  seats: [{ player: 0, mode: 'human', color: 0 }],
  localSeat: 0,
  rules: NO_RULE_OVERRIDES,
  speed: 1,
};

const ROOM: RoomView = {
  id: 'room',
  state: 'running',
  creator: 'Ania',
  mapRevision: 0,
  locked: false,
  settings: { name: 'Game', world: SESSION.world, seed: 3, speed: 1, rules: SESSION.rules },
  seats: [
    { player: 0, mode: 'human', claimable: true, offers: ['idle'], color: 0, nick: 'Ania', ready: true },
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

function stateOf(view: RelayClient | RelayState) {
  return {
    nick: view.nick,
    welcomed: view.welcomed,
    relayBuild: view.relayBuild,
    officialRelay: view.officialRelay,
    rooms: view.rooms,
    remoteRooms: view.remoteRooms,
    offersRanked: view.offersRanked,
    ranked: view.ranked,
    room: view.room,
    session: view.session,
    clockState: view.clockState,
    responsiveness: view.responsiveness,
    waitingFor: view.waitingFor,
    delayTicks: view.delayTicks,
    roundTripMs: view.roundTripMs,
    chat: view.chat,
    outOfSync: view instanceof RelayState ? view.outOfSync : view.isOutOfSync,
  };
}

it('brings a mirror fed the client’s messages to the client’s lobby and session state', () => {
  const mirror = new RelayState('guest');
  const client = new RelayClient({
    token: 'token-0123456789abcdef',
    nick: 'guest',
    world: { open: async () => null, restore: async () => null },
    onMessage: (message) => mirror.apply(message),
  });
  client.attach(() => undefined);
  const messages: readonly unknown[] = [
    { kind: 'welcome', protocol: PROTOCOL_VERSION, nick: 'Ania', build: 'relay-1' },
    {
      kind: 'rooms',
      rooms: [
        {
          id: 'room',
          name: 'Game',
          state: 'lobby',
          members: ['Ania'],
          seats: 1,
          world: { kind: 'map', mapId: 'zatoka' },
          playedMs: null,
          locked: false,
        },
      ],
    },
    { kind: 'room', room: ROOM },
    { kind: 'chatHistory', lines: [{ from: 'Bartek', text: 'cześć', at: 1, tick: null }] },
    { kind: 'chat', from: 'Ania', text: 'hej', at: 2, tick: null },
    { kind: 'start', session: SESSION, snapshotTick: null },
    { kind: 'clock', tick: 1, speed: 2, paused: true, by: 'Ania', governed: null },
    { kind: 'responsiveness', mode: 'smooth', bufferTicks: 3, by: 'Bartek' },
    { kind: 'responsiveness', mode: 'auto', bufferTicks: 1, by: 'Ania' },
    { kind: 'delay', ticks: 3 },
    { kind: 'waiting', for: [{ nick: 'Bartek', reason: 'silent', voteAfterMs: 500 }] },
    { kind: 'ping', t: 7, roundTripMs: 42 },
    { kind: 'chat', from: 'Bartek', text: 'gramy', at: 4, tick: 4 },
    { kind: 'desync', tick: 5, domains: ['rng'], reference: 'Bartek' },
    { kind: 'ended', tick: 9, hash: '0000abcd' },
    { kind: 'left' },
  ];
  for (const message of messages) {
    client.receive(message);
    expect(stateOf(mirror)).toEqual(stateOf(client));
  }
});

const line = (n: number): ChatLine => ({ from: 'Ania', text: `line ${n}`, at: n, tick: n });

it('replaces the chat with the relay’s history and appends each line said after it', () => {
  const state = new RelayState('Ania');
  state.apply({ kind: 'chat', from: 'Ania', text: 'stale', at: 0, tick: null });
  state.apply({ kind: 'chatHistory', lines: [line(1), line(2)] });
  expect(state.chat).toEqual([line(1), line(2)]);
  state.apply({ kind: 'chat', ...line(3) });
  expect(state.chat).toEqual([line(1), line(2), line(3)]);
  state.apply({ kind: 'left' });
  expect(state.chat).toEqual([]);
});

it('keeps the newest lines up to the relay’s cap', () => {
  const state = new RelayState('Ania');
  state.apply({
    kind: 'chatHistory',
    lines: Array.from({ length: MAX_CHAT_HISTORY_LINES }, (_, n) => line(n)),
  });
  state.apply({ kind: 'chat', ...line(MAX_CHAT_HISTORY_LINES) });
  expect(state.chat).toHaveLength(MAX_CHAT_HISTORY_LINES);
  expect(state.chat[0]).toEqual(line(1));
  expect(state.chat.at(-1)).toEqual(line(MAX_CHAT_HISTORY_LINES));
});

it('keeps those seen lately until the relay names them anew', () => {
  const state = new RelayState('Ania');
  const [online, recent] = [[{ nick: 'Ania', room: null }], [{ nick: 'Bartek', at: 1 }]];
  state.apply({ kind: 'presence', online: [], recent });
  state.apply({ kind: 'presence', online });
  expect([state.online, state.recent]).toEqual([online, recent]);
  state.apply({ kind: 'presence', online, recent: [] });
  expect(state.recent).toEqual([]);
});

it('replaces the server chat with a whole history and appends a catch-up to it', () => {
  const state = new RelayState('Ania');
  const said = (text: string) => ({ from: 'Bartek', text, at: 1 });
  state.apply({ kind: 'hallChatHistory', lines: [said('a')], replaces: true });
  state.apply({ kind: 'hallChatHistory', lines: [said('b')], replaces: false });
  expect(state.hallChat).toEqual([said('a'), said('b')]);
  state.apply({ kind: 'hallChatHistory', lines: [said('c')], replaces: true });
  expect(state.hallChat).toEqual([said('c')]);
});
