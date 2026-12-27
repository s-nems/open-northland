import { UNDRAWN_MAP_ID } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { HALL_REFRESH_MS } from '../../../src/relay/hall/board.js';
import { JOIN_PASSWORD_BURST } from '../../../src/relay/relay.js';
import { SEATS, SETTINGS, STAGE_EPOCH_MS, stage, TOKEN_B, TOKEN_C } from '../../support/message-stage.js';
import { FakeOfficialHost, RANKED_SETTINGS, standing } from '../../support/official-host.js';
import {
  openedRoom,
  pairedRoom,
  rankedRoom,
  rankedStage,
  rankedView,
  readiedRoom,
  readyBoth,
  refusal,
  report,
  sendSetup,
} from '../../support/ranked-room.js';

/** Who comes into a ranked room, and what the relay asks of them. */

const PASSWORD = 'tajne hasło';

const creation = (ticket: string) => ({ kind: 'createRankedRoom', name: 'Wieczorem', ticket });

describe('opening a ranked room', () => {
  it('needs a relay that plays ranked games, which its welcome says', () => {
    const casual = stage().introduce(TOKEN_B, 'Bjorn');
    casual.send(creation('a.b'));
    expect(refusal(casual)).toEqual({ code: 'rankedUnavailable' });
    expect(casual.last('welcome')?.ranked).toBeUndefined();
    expect(rankedStage().introduce(TOKEN_B, 'Bjorn').last('welcome')?.ranked).toBe(true);
  });

  it.each([
    ['no settings reached the relay', null],
    ['no new match is taken', { ...RANKED_SETTINGS, accepting: false }],
    ['the closing time has come', { ...RANKED_SETTINGS, closesAt: STAGE_EPOCH_MS }],
  ])('is refused while %s, and keeps the ticket good', (_why, current) => {
    const host = new FakeOfficialHost();
    host.current = current;
    const { introduce } = rankedStage(host);
    const a = introduce(TOKEN_B, 'Ania');
    expect(a.last('welcome')?.ranked).toBeUndefined();
    const ticket = host.ticket('Ania');
    a.send(creation(ticket));
    expect(refusal(a)).toEqual({ code: 'rankedClosed' });
    host.current = RANKED_SETTINGS;
    a.send(creation(ticket));
    expect(rankedView(a).phase).toBe('open');
  });

  it('is refused with a reason of its own while the accounts server does not answer', () => {
    const { a, host, introduce } = pairedRoom();
    host.answering = false;
    const c = introduce(TOKEN_C, 'Celina');
    expect(c.last('welcome')?.ranked).toBeUndefined();
    c.send(creation(host.ticket('Celina')));
    expect(refusal(c)).toEqual({ code: 'rankedUnreachable' });
    readyBoth(a);
    expect(refusal(a)).toEqual({ code: 'rankedUnreachable' });
    host.answering = true;
    readyBoth(a);
    expect(rankedView(a).players[0]?.ready).toBe(true);
  });

  it('starts on the map by veto, the first speed, every nation of the pool and no strike, for either player', () => {
    const { introduce, host } = rankedStage();
    const a = introduce(TOKEN_B, 'Ania');
    a.send(creation(host.ticket('Ania')));
    const { nations } = RANKED_SETTINGS;
    expect(rankedRoom(a)).toMatchObject({
      settings: { world: { mapId: UNDRAWN_MAP_ID }, speed: 3 },
      ranked: { choice: { kind: 'veto' }, mapId: null, speeds: [3, 2], players: [{ nations, struck: [] }] },
    });
    const b = introduce(TOKEN_C, 'Bjorn');
    b.send({ kind: 'joinRoom', roomId: rankedRoom(a).id, ticket: host.ticket('Bjorn') });
    expect(rankedView(b).players[1]).toMatchObject({ nations, struck: [] });
  });

  it('calls its creator by the account’s name and shows its standing', () => {
    const { introduce, host } = rankedStage();
    const a = introduce(TOKEN_B, 'pseudonim');
    a.send(creation(host.ticket(standing('Ania', { rating: 1612, games: 14, won: 9, lost: 5 }))));
    expect(a.last('welcome')?.nick).toBe('Ania');
    expect(rankedRoom(a).creator).toBe('Ania');
    expect(rankedView(a).players).toMatchObject([
      { nick: 'Ania', name: 'Ania', account: 'account-ania', rating: 1612, games: 14, won: 9, lost: 5 },
    ]);
  });
});

describe('joining a ranked room', () => {
  it('calls a player who came by a nick alone by the account from then on', () => {
    const { introduce, host, advance } = rankedStage();
    const a = introduce(TOKEN_B, 'Mewa');
    a.send(creation(host.ticket('Ania')));
    expect(a.last('welcome')?.nick).toBe('Ania');
    a.send({ kind: 'leaveRoom' });
    advance(HALL_REFRESH_MS);
    expect(a.last('presence')?.online).toEqual([{ nick: 'Ania', room: null }]);
  });

  it('needs a ticket', () => {
    const { introduce, host, roomId } = openedRoom();
    const b = introduce(TOKEN_B, 'Bjorn');
    b.send({ kind: 'joinRoom', roomId });
    expect(refusal(b)).toEqual({ code: 'ticketRequired' });
    expect(b.of('room')).toEqual([]);
    b.send({ kind: 'joinRoom', roomId, ticket: host.ticket('Bjorn') });
    expect(rankedView(b).players).toHaveLength(2);
  });

  it('refuses a third account', () => {
    const { introduce, host, roomId } = pairedRoom();
    const c = introduce(TOKEN_C, 'Cezary');
    c.send({ kind: 'joinRoom', roomId, ticket: host.ticket('Cezary') });
    expect(refusal(c)).toEqual({ code: 'rankedFull' });
  });

  it('refuses the account already inside, in this room or another', () => {
    const { a, introduce, host, roomId } = openedRoom();
    const twin = introduce(TOKEN_B, 'Bjorn');
    twin.send({ kind: 'joinRoom', roomId, ticket: host.ticket('Ania') });
    expect(refusal(twin)).toEqual({ code: 'accountInRoom' });
    twin.send(creation(host.ticket('Ania')));
    expect(twin.of('rejected').map(({ reason }) => reason.code)).toEqual(['accountInRoom', 'accountInRoom']);
    a.send({ kind: 'leaveRoom' });
    twin.send(creation(host.ticket('Ania')));
    expect(rankedView(twin).players).toHaveLength(1);
  });

  it('refuses a ticket used before', () => {
    const { a, introduce, host, roomId } = openedRoom();
    const ticket = host.ticket('Bjorn');
    const join = { kind: 'joinRoom', roomId, ticket };
    const b = introduce(TOKEN_B, 'Bjorn');
    b.send(join);
    b.send({ kind: 'leaveRoom' });
    b.send(join);
    expect(refusal(b)).toEqual({ code: 'ticketUsed' });
    expect(rankedView(a).players).toHaveLength(1);
  });

  it('asks the password first, within its allowance, and spends no ticket on a wrong one', () => {
    const { introduce, host, roomId } = openedRoom({ password: PASSWORD });
    const ticket = host.ticket('Bjorn');
    const join = (password: string) => ({ kind: 'joinRoom', roomId, ticket, password });
    const b = introduce(TOKEN_B, 'Bjorn', '10.0.0.7');
    b.send(join('zgaduję'));
    expect(refusal(b)).toEqual({ code: 'wrongPassword' });
    b.send(join(PASSWORD));
    expect(rankedRoom(b).locked).toBe(true);

    const guesser = introduce(TOKEN_C, 'Cezary', '10.0.0.8');
    for (let guess = 0; guess <= JOIN_PASSWORD_BURST; guess++) guesser.send(join('zgaduję'));
    expect(refusal(guesser)).toEqual({ code: 'retryTooSoon' });
  });

  it('leaves an ordinary room as it is, whatever ticket is sent to it', () => {
    const { introduce, host } = rankedStage();
    const a = introduce(TOKEN_B, 'Ania');
    a.send({ kind: 'createRoom', settings: SETTINGS, seats: SEATS });
    const roomId = a.last('room')?.room.id ?? '';
    const c = introduce(TOKEN_C, 'Cezary');
    const ticket = host.ticket('Cezary');
    c.send({ kind: 'joinRoom', roomId, ticket });
    expect(c.last('room')?.room.members.map((member) => member.nick)).toEqual(['Ania', 'Cezary']);
    c.send({ kind: 'veto', maps: [] });
    expect(refusal(c)).toEqual({ code: 'notRanked' });
    c.send({ kind: 'leaveRoom' });
    c.send(creation(ticket));
    expect(rankedView(c).players).toHaveLength(1);
  });
});

describe('ranked games in the hall', () => {
  it('tell whoever is there when they open and close', () => {
    const host = new FakeOfficialHost();
    host.current = null;
    const { introduce, advance } = rankedStage(host);
    const watching = introduce(TOKEN_C, 'Cezary');
    advance(HALL_REFRESH_MS);
    host.current = RANKED_SETTINGS;
    advance(HALL_REFRESH_MS);
    host.current = { ...RANKED_SETTINGS, accepting: false };
    advance(HALL_REFRESH_MS);
    expect(watching.of('rooms').map(({ ranked }) => ranked)).toEqual([undefined, true, undefined]);
  });

  it('list a room with its creator’s rating, how its map is chosen, its speed and two seats', () => {
    const { introduce, host, advance } = rankedStage();
    const watching = introduce(TOKEN_C, 'Cezary');
    const a = introduce(TOKEN_B, 'Ania');
    a.send(creation(host.ticket(standing('Ania', { rating: 1612 }))));
    a.send({ kind: 'setRankedRules', choice: { kind: 'map', mapId: 'brody' }, speed: 2 });
    advance(HALL_REFRESH_MS);
    const listed = () => watching.last('rooms')?.rooms[0];
    const ranked = {
      choice: { kind: 'map', mapId: 'brody' },
      speed: 2,
      rating: 1612,
      account: 'account-ania',
    };
    expect(listed()).toMatchObject({ name: 'Wieczorem', seats: 2, members: ['Ania'], ranked });
    a.send({ kind: 'setRankedRules', choice: { kind: 'veto' }, speed: 3 });
    advance(HALL_REFRESH_MS);
    expect(listed()?.ranked).toEqual({ ...ranked, choice: { kind: 'veto' }, speed: 3 });
  });

  it('list a room under no map until the match on the drawn one starts', () => {
    const stage = rankedStage();
    const watching = stage.introduce(TOKEN_C, 'Cezary');
    const { a, b, advance } = readiedRoom({}, stage);
    const world = () => {
      advance(HALL_REFRESH_MS);
      return watching.last('rooms')?.rooms[0]?.world;
    };
    expect(rankedRoom(a).settings.world).toEqual({ kind: 'map', mapId: 'zatoka' });
    expect(world()).toEqual({ kind: 'map', mapId: UNDRAWN_MAP_ID });
    for (const peer of [a, b]) {
      report(peer);
      sendSetup(peer);
    }
    expect(world()).toEqual({ kind: 'map', mapId: 'zatoka' });
  });
});
