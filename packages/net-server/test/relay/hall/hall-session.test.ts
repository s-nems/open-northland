import {
  MAX_OFFICIAL_MEMBERS,
  MAX_OFFICIAL_ROOMS,
  type OfficialChatLine,
  PROTOCOL_VERSION,
  type RemoteRoom,
} from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import {
  HALL_ARRIVAL_MS,
  HALL_REFRESH_MS,
  HALL_REFRESH_PER_PLAYER_MS,
  SEEN_AFTER_MS,
} from '../../../src/relay/hall/board.js';
import { HALL_CHAT_BURST } from '../../../src/relay/hall/hall.js';
import { COMING_BACK_MS, EMPTY_LOBBY } from '../../../src/relay/hall/presence.js';
import { HALL_RECORD_VERSION } from '../../../src/relay/hall/record.js';
import {
  type Peer,
  recentOf,
  SEATS,
  SETTINGS,
  STAGE_EPOCH_MS,
  stage,
  startedRoom,
  TOKEN_A,
  TOKEN_B,
  TOKEN_C,
} from '../../support/message-stage.js';
import { FakeOfficialHost } from '../../support/official-host.js';

/** A client outside a room hears the rooms, who is online and the server chat; one inside does not. */
describe('relay hall', () => {
  it('shows an arriving client the whole hall, then only what changed', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    s.advance(1);
    expect(a.last('rooms')?.rooms).toEqual([]);
    expect(a.last('presence')?.online).toEqual([{ nick: 'Ania', room: null }]);
    expect(a.last('hallChatHistory')?.lines).toEqual([]);

    const b = s.introduce(TOKEN_B, 'Bartek');
    s.advance(HALL_REFRESH_MS);
    expect(a.last('presence')?.online.map((player) => player.nick)).toEqual(['Ania', 'Bartek']);
    const heard = a.sent.length;
    s.advance(HALL_REFRESH_MS);
    expect(a.sent.length).toBe(heard);

    b.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    s.advance(HALL_REFRESH_MS);
    expect(a.last('rooms')?.rooms).toMatchObject([
      { name: 'Zatoka', state: 'lobby', members: ['Bartek'], world: SETTINGS.world, playedMs: null },
    ]);
    expect(a.last('presence')?.online).toContainEqual({ nick: 'Bartek', room: b.last('room')?.room.id });
    expect(b.of('presence')).toHaveLength(1);
  });

  it('refreshes a crowd less often, but serves who arrives at once', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    const CROWD = 400;
    const online = Array.from({ length: CROWD }, (_, n) => ({ nick: `Gracz ${n}`, relay: 'na', room: null }));
    s.relay.hall.showRemote({ ...EMPTY_LOBBY, online });
    s.advance(HALL_REFRESH_MS);
    const b = s.introduce(TOKEN_B, 'Bartek');
    s.advance(HALL_ARRIVAL_MS);
    expect(b.last('presence')?.online).toHaveLength(CROWD + 2);
    s.advance(HALL_REFRESH_MS);
    expect(a.last('presence')?.online).toHaveLength(CROWD + 1);
    s.advance((CROWD + 1) * HALL_REFRESH_PER_PLAYER_MS);
    expect(a.last('presence')?.online).toHaveLength(CROWD + 2);
  });

  it('tells two connections of one nick apart, so each knows its own row and lines', () => {
    const s = stage();
    s.introduce(TOKEN_A, 'Ania');
    const twin = s.introduce(TOKEN_B, 'ANIA');
    expect(twin.last('welcome')?.nick).toBe('ANIA#2');
    s.advance(1);
    expect(twin.last('presence')?.online.map((player) => player.nick)).toEqual(['Ania', 'ANIA#2']);
    twin.send({ kind: 'hallChat', text: 'to ja' });
    expect(twin.last('hallChat')?.from).toBe('ANIA#2');
  });

  it.each([
    ['says a line', (twin: Peer) => twin.send({ kind: 'hallChat', text: 'to ja' })],
    ['opens a room', (twin: Peer) => twin.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS })],
    [
      'joins one',
      (twin: Peer, roomId: string | undefined) => twin.send({ kind: 'joinRoom', roomId: roomId ?? '' }),
    ],
  ])('takes the number off a nick once the other one is gone and its player %s', (_what, act) => {
    const s = stage();
    const first = s.introduce(TOKEN_A, 'Ania');
    const twin = s.introduce(TOKEN_B, 'ANIA');
    const other = s.introduce(TOKEN_C, 'Celina');
    other.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    s.advance(HALL_ARRIVAL_MS);
    s.relay.disconnect(first.handle);
    act(twin, other.last('room')?.room.id);
    expect(twin.last('welcome')?.nick).toBe('ANIA');
    const named = [
      ...twin.of('hallChat').map(({ from }) => from),
      ...twin.of('room').flatMap(({ room }) => room.members.map(({ nick }) => nick)),
    ];
    expect(named).toContain('ANIA');
    expect(named).not.toContain('ANIA#2');
  });

  it('holds the nick of a player who dropped out of a game for their return', () => {
    const s = startedRoom();
    s.relay.disconnect(s.b.handle);
    const stranger = s.introduce(TOKEN_C, 'Bartek');
    expect(stranger.last('welcome')?.nick).toBe('Bartek#2');
    const back = s.introduce('token-b-0123456789ab', 'Bartek');
    expect(back.last('welcome')?.nick).toBe('Bartek');
  });

  it('sends a change back to an earlier list to a client that arrived in between', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    s.advance(HALL_REFRESH_MS);
    const b = s.introduce(TOKEN_B, 'Bartek');
    b.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    const c = s.introduce(TOKEN_C, 'Celina');
    s.advance(HALL_ARRIVAL_MS);
    expect(c.last('rooms')?.rooms).toHaveLength(1);
    b.send({ kind: 'leaveRoom' });
    s.advance(HALL_REFRESH_MS);
    expect(c.last('rooms')?.rooms).toEqual([]);
    expect(a.last('rooms')?.rooms).toEqual([]);
  });

  it('broadcasts the server chat to the hall alone, and replays it to whoever arrives', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    const b = s.introduce(TOKEN_B, 'Bartek');
    s.advance(1);
    b.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    a.send({ kind: 'hallChat', text: 'ktoś gra?' });
    const line = { from: 'Ania', text: 'ktoś gra?', at: STAGE_EPOCH_MS + 1 };
    expect(a.last('hallChat')).toEqual({ kind: 'hallChat', ...line });
    expect(b.of('hallChat')).toEqual([]);

    b.send({ kind: 'hallChat', text: 'ja' });
    expect(b.last('rejected')?.reason).toEqual({ code: 'alreadyInRoom' });
    b.send({ kind: 'leaveRoom' });
    s.advance(HALL_ARRIVAL_MS);
    expect(b.last('hallChatHistory')).toEqual({ kind: 'hallChatHistory', lines: [line], replaces: false });
  });

  it('shows the flag a player said hello with beside their nick, in the hall and in a room', () => {
    const s = stage();
    const a = s.peer();
    a.send({ kind: 'hello', protocol: PROTOCOL_VERSION, token: TOKEN_A, nick: 'Ania', flag: 'PL' });
    s.advance(1);
    expect(a.last('presence')?.online).toEqual([{ nick: 'Ania', flag: 'PL', room: null }]);
    a.send({ kind: 'hallChat', text: 'cześć' });
    expect(a.last('hallChat')).toMatchObject({ from: 'Ania', flag: 'PL' });
    a.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    expect(a.last('room')?.room.members).toMatchObject([{ nick: 'Ania', flag: 'PL' }]);
    a.send({ kind: 'chat', text: 'gotowi?' });
    expect(a.last('chat')).toMatchObject({ from: 'Ania', flag: 'PL' });
  });

  it('replays to a player back from a room only what changed while they were away', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    a.send({ kind: 'hallChat', text: 'ktoś gra?' });
    s.advance(1);
    for (let visit = 0; visit < 3; visit++) {
      a.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
      a.send({ kind: 'leaveRoom' });
      s.advance(HALL_ARRIVAL_MS);
    }
    expect(a.of('hallChatHistory')).toHaveLength(1);
    expect(a.of('rooms')).toHaveLength(1);
    expect(a.of('presence')).toHaveLength(1);
  });

  it('names those seen lately again only once somebody else is among them', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    const b = s.introduce(TOKEN_B, 'Bartek');
    const c = s.introduce(TOKEN_C, 'Celina');
    s.advance(SEEN_AFTER_MS);
    b.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    s.advance(HALL_REFRESH_MS);
    s.relay.disconnect(c.handle);
    s.advance(HALL_REFRESH_MS);
    b.send({ kind: 'leaveRoom' });
    s.advance(HALL_REFRESH_MS);
    const heard = (peer: Peer) => peer.of('presence').map(({ recent }) => recent?.map(({ nick }) => nick));
    expect(heard(a)).toEqual([[], undefined, ['Celina'], undefined]);
    // He was in his room when she left.
    expect(heard(b)).toEqual([[], ['Celina']]);
  });

  it('takes a corrected clock of another relay for no news of those seen there', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    const hear = (at: number, online: readonly string[]): void => {
      s.relay.hall.showRemote({
        rooms: [],
        online: online.map((nick) => ({ nick, relay: 'ap', room: null })),
        recent: [{ nick: 'Mei', at }],
      });
      s.advance(HALL_REFRESH_MS);
    };
    hear(STAGE_EPOCH_MS, []);
    hear(STAGE_EPOCH_MS + 3, ['Jun']);
    hear(STAGE_EPOCH_MS + 60_000, ['Jun']);
    const heard = a.of('presence').map(({ online, recent }) => [online.length, recent?.[0]?.at]);
    expect(heard).toEqual([
      [1, STAGE_EPOCH_MS],
      [2, undefined],
      [2, STAGE_EPOCH_MS + 60_000],
    ]);
  });

  it('remembers a player whose link was replaced by the time they were online in all', () => {
    const s = stage();
    s.introduce(TOKEN_A, 'Ania');
    s.advance(SEEN_AFTER_MS);
    const again = s.introduce(TOKEN_A, 'Ania');
    s.relay.disconnect(again.handle);
    expect(s.relay.hall.record().seen.map((player) => player.nick)).toEqual(['Ania']);
  });

  it('shares one chat allowance among the connections of one address', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania', '203.0.113.7');
    const twin = s.introduce(TOKEN_B, 'Bartek', '203.0.113.7');
    const other = s.introduce(TOKEN_C, 'Celina', '198.51.100.2');
    s.advance(1);
    for (let i = 0; i < HALL_CHAT_BURST; i++) a.send({ kind: 'hallChat', text: `${i}` });
    twin.send({ kind: 'hallChat', text: 'jeszcze' });
    expect(twin.last('rejected')?.reason).toEqual({ code: 'retryTooSoon' });
    other.send({ kind: 'hallChat', text: 'ja mogę' });
    expect(other.last('hallChat')?.from).toBe('Celina');
    s.relay.disconnect(twin.handle);
    const again = s.introduce('token-d-0123456789ab', 'Dawid', '203.0.113.7');
    again.send({ kind: 'hallChat', text: 'nowe połączenie' });
    expect(again.last('rejected')?.reason).toEqual({ code: 'retryTooSoon' });
  });

  it('shares its chat with the other relays, each line told once and on its own relay limited', () => {
    const said: OfficialChatLine[] = [];
    const s = stage(true, undefined, { hallSaid: (line) => said.push(line) });
    const a = s.introduce(TOKEN_A, 'Ania');
    s.advance(1);
    const heard = Array.from({ length: 2 * HALL_CHAT_BURST }, (_, i) => ({
      id: `l${i}`,
      from: 'Mei',
      text: `${i}`,
      at: STAGE_EPOCH_MS,
      relay: 'ap',
    }));
    s.relay.hall.hear(heard);
    s.relay.hall.hear(heard);
    expect(a.of('hallChat')).toEqual(heard.map(({ id: _, ...line }) => ({ kind: 'hallChat', ...line })));
    a.send({ kind: 'hallChat', text: 'hej' });
    expect(said).toEqual([{ id: expect.any(String), from: 'Ania', text: 'hej', at: STAGE_EPOCH_MS + 1 }]);
    expect(s.relay.hall.ownLines()).toEqual(said);

    s.relay.hall.hear([
      { id: 'old', from: 'Mei', text: 'wczoraj', at: STAGE_EPOCH_MS - SEEN_AFTER_MS * 100, relay: 'ap' },
    ]);
    s.advance(HALL_ARRIVAL_MS);
    expect(a.last('hallChatHistory')).toMatchObject({ replaces: true, lines: { length: heard.length + 2 } });
    expect(a.last('hallChatHistory')?.lines[0]?.text).toBe('wczoraj');
  });

  describe('of players who proved their accounts', () => {
    const ACCOUNT = 'account-ania';

    /** Ania, who asked for a game in the hall, opened a ranked room and came back, and Celina watching. */
    const visited = () => {
      const said: OfficialChatLine[] = [];
      const host = new FakeOfficialHost();
      const s = stage(false, undefined, { official: host, hallSaid: (line) => said.push(line) });
      const watching = s.introduce(TOKEN_C, 'Celina');
      const a = s.introduce(TOKEN_A, 'Ania');
      s.advance(1);
      a.send({ kind: 'hallChat', text: 'ktoś gra?' });
      const enter = (): void => {
        a.send({ kind: 'createRankedRoom', name: 'x', ticket: host.ticket('Ania') });
      };
      enter();
      a.send({ kind: 'leaveRoom' });
      s.advance(HALL_REFRESH_MS);
      const speakers = () => watching.last('hallChatHistory')?.lines.map(({ from }) => from);
      return { ...s, a, watching, said, enter, speakers };
    };

    it('says a line again to the other relays once its speaker is known', () => {
      const { said, relay } = visited();
      expect(said.map(({ from, account }) => [from, account])).toEqual([
        ['Ania', undefined],
        ['Ania', ACCOUNT],
      ]);
      expect(new Set(said.map(({ id }) => id)).size).toBe(1);
      expect(relay.hall.accounts()).toEqual([ACCOUNT]);
    });

    it('knows a player by the ticket shown on the way in', () => {
      const host = new FakeOfficialHost();
      host.accounts = true;
      const s = stage(false, undefined, { official: host }, (nick) => host.ticket(nick));
      const a = s.introduce(TOKEN_A, 'Ania');
      s.advance(1);
      a.send({ kind: 'hallChat', text: 'ktoś gra?' });
      expect(s.relay.hall.ownLines().map(({ account }) => account)).toEqual([ACCOUNT]);
    });

    it('calls a renamed player by the new name, in the chat, online and among those seen lately', () => {
      const { a, watching, relay, advance, speakers } = visited();
      relay.learnNames([{ account: ACCOUNT, name: 'Zosia' }]);
      advance(HALL_REFRESH_MS);
      expect(speakers()).toEqual(['Zosia']);
      expect(a.last('welcome')?.nick).toBe('Zosia');
      expect(watching.last('presence')?.online).toContainEqual({ nick: 'Zosia', room: null });
      advance(SEEN_AFTER_MS);
      relay.disconnect(a.handle);
      advance(COMING_BACK_MS);
      expect(recentOf(watching).map(({ nick }) => nick)).toEqual(['Zosia']);
    });

    it('calls one renamed in a ranked room by the new name once out of it', () => {
      const { a, enter, relay, watching, advance } = visited();
      enter();
      relay.learnNames([{ account: ACCOUNT, name: 'Zosia' }]);
      expect(a.of('welcome')).toHaveLength(1);
      expect(relay.hall.record().seen).toEqual([]);
      advance(SEEN_AFTER_MS);
      expect(relay.hall.record().seen.map(({ nick }) => nick)).toEqual(['Celina', 'Zosia']);
      a.send({ kind: 'leaveRoom' });
      expect(a.last('welcome')?.nick).toBe('Zosia');
      relay.disconnect(a.handle);
      advance(COMING_BACK_MS);
      expect(recentOf(watching).map(({ nick }) => nick)).toEqual(['Zosia']);
    });

    it('forgets the name of a deleted account, though its player leaves the relay only later', () => {
      const { a, enter, watching, relay, advance, speakers } = visited();
      enter();
      relay.learnNames([{ account: ACCOUNT, name: null }]);
      advance(HALL_REFRESH_MS);
      expect(speakers()).toEqual([null]);
      advance(SEEN_AFTER_MS);
      relay.disconnect(a.handle);
      advance(HALL_REFRESH_MS);
      expect(recentOf(watching)).toEqual([]);
      expect(JSON.stringify(relay.hall.record())).not.toMatch(/Ania|account/);
    });
  });

  it('lists the rooms of the other relays, and tells of a change but not of a running clock', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    s.advance(HALL_REFRESH_MS);
    const remote = (playedMs: number | null): RemoteRoom => ({
      relay: 'ap',
      url: 'wss://ap.example.org/',
      room: {
        id: 'cafe',
        name: 'Evening',
        state: playedMs === null ? 'lobby' : 'running',
        members: ['Mei'],
        seats: 2,
        world: { kind: 'map', mapId: 'zatoka' },
        locked: false,
        playedMs,
      },
    });
    s.relay.hall.showRemote({ ...EMPTY_LOBBY, rooms: [remote(null)] });
    s.advance(HALL_REFRESH_MS);
    expect(a.last('rooms')).toMatchObject({ rooms: [], remote: [remote(null)] });
    s.relay.hall.showRemote({ ...EMPTY_LOBBY, rooms: [remote(1000)] });
    s.advance(HALL_REFRESH_MS);
    const told = a.of('rooms').length;
    s.relay.hall.showRemote({ ...EMPTY_LOBBY, rooms: [remote(3000)] });
    s.advance(HALL_REFRESH_MS);
    expect(a.of('rooms')).toHaveLength(told);
    // An arrival hears the clock as it stands by then.
    s.advance(HALL_REFRESH_MS);
    const late = s.introduce(TOKEN_B, 'Bartek');
    s.advance(HALL_ARRIVAL_MS);
    expect(late.last('rooms')?.remote).toEqual([remote(3000 + 2 * HALL_REFRESH_MS + HALL_ARRIVAL_MS)]);
    s.relay.hall.showRemote(EMPTY_LOBBY);
    s.advance(HALL_REFRESH_MS);
    expect(a.last('rooms')?.remote).toBeUndefined();
  });

  it('tells the other relays of its rooms and players, no more of either than a sync takes', () => {
    const count = MAX_OFFICIAL_ROOMS + 1;
    const s = stage(true, undefined, { maxRooms: count });
    const creators = Array.from({ length: count }, (_, i) => {
      const peer = s.introduce(`token-of-creator-${i}`, `Creator ${i}`);
      peer.send({ kind: 'createRoom', settings: { ...SETTINGS, name: `Room ${i}` }, seats: SEATS });
      return peer;
    });
    const crowded = creators[0]?.last('room')?.room.id;
    for (let i = 0; i < MAX_OFFICIAL_MEMBERS; i++)
      s.introduce(`token-of-watcher-${i}`, `Watcher ${i}`).send({ kind: 'joinRoom', roomId: crowded });
    // A room of a running game is the first to be left out.
    creators[1]?.send({ kind: 'claimSeat', player: 0 });
    creators[1]?.send({ kind: 'setReady', ready: true });
    creators[1]?.send({ kind: 'start' });
    const { rooms, players } = s.relay.hall.ownLobby();
    expect(rooms.map(({ name }) => name)).toEqual(creators.flatMap((_, i) => (i === 1 ? [] : [`Room ${i}`])));
    expect(rooms[0]?.members).toHaveLength(MAX_OFFICIAL_MEMBERS);
    expect(players.online).toHaveLength(count + MAX_OFFICIAL_MEMBERS);
    expect(players.online.filter(({ roomName }) => roomName !== undefined)).toMatchObject([
      { nick: 'Creator 1', roomName: 'Room 1' },
    ]);
  });

  it('takes no nick that shows the same as one online', () => {
    const s = stage();
    s.introduce(TOKEN_A, 'Ania');
    expect(s.introduce(TOKEN_B, 'Ania\uFE0F').last('welcome')?.nick).toBe('Ania\uFE0F#2');
    expect(s.introduce(TOKEN_C, 'Ani\u2800a').last('welcome')?.nick).toBe('Ani\u2800a#3');
  });

  it('refuses a flood of server chat lines', () => {
    const s = stage();
    const a = s.introduce(TOKEN_A, 'Ania');
    s.advance(1);
    for (let i = 0; i <= HALL_CHAT_BURST; i++) a.send({ kind: 'hallChat', text: `${i}` });
    expect(a.of('hallChat')).toHaveLength(HALL_CHAT_BURST);
    expect(a.last('rejected')).toEqual({
      kind: 'rejected',
      of: 'hallChat',
      reason: { code: 'retryTooSoon' },
    });
  });

  it('remembers who left, and starts from the hall the host kept', () => {
    let changes = 0;
    const kept = {
      version: HALL_RECORD_VERSION,
      chat: [{ id: 'l1', from: 'Celina', text: 'dobranoc', at: STAGE_EPOCH_MS - 1000 }],
      seen: [{ nick: 'Celina', at: STAGE_EPOCH_MS - 1000, by: 'b1' }],
    } as const;
    const s = stage(true, undefined, { hall: kept, hallChanged: () => changes++ });
    const passing = s.introduce(TOKEN_C, 'Dawid');
    s.relay.disconnect(passing.handle);
    const b = s.introduce(TOKEN_B, 'Bartek');
    s.advance(SEEN_AFTER_MS);
    s.relay.disconnect(b.handle);
    const a = s.introduce(TOKEN_A, 'Ania');
    s.advance(HALL_ARRIVAL_MS);
    expect(changes).toBe(1);
    expect(a.last('hallChatHistory')?.lines).toEqual([
      { from: 'Celina', text: 'dobranoc', at: STAGE_EPOCH_MS - 1000 },
    ]);
    expect(recentOf(a)).toEqual([
      { nick: 'Bartek', at: STAGE_EPOCH_MS + SEEN_AFTER_MS },
      { nick: 'Celina', at: STAGE_EPOCH_MS - 1000 },
    ]);
    expect(s.relay.hall.record().seen.map((player) => player.nick)).toEqual(['Celina', 'Bartek']);
    s.advance(SEEN_AFTER_MS);
    expect(s.relay.hall.record().seen.map((player) => player.nick)).toEqual(['Celina', 'Bartek', 'Ania']);
  });
});
