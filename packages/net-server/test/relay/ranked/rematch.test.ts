import { TICK_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { REMATCH_MS } from '../../../src/relay/ranked/lobby.js';
import { HALL_REFRESH_MS } from '../../../src/relay/relay.js';
import type { Peer } from '../../support/message-stage.js';
import { TOKEN_A, TOKEN_C } from '../../support/message-stage.js';
import { SARACEN, standing, VIKING } from '../../support/ranked-host.js';
import { matchUnderWay, runningMatch } from '../../support/ranked-match.js';
import { rankedRoom, rankedView, readyBoth, refusal, report } from '../../support/ranked-room.js';

/** After a decided match its two players may agree on another. */

const TOKEN_D = 'token-d-0123456789ab';

function decidedMatch(plan: Parameters<typeof matchUnderWay>[0] = { mapId: 'zatoka' }) {
  const s = matchUnderWay(plan);
  s.b.send({ kind: 'resign' });
  s.advance(TICK_MS);
  const again = (peer: Peer, name: string, change = {}) =>
    peer.send({ kind: 'rematch', yes: true, ticket: s.host.ticket(standing(name, change)) });
  return { ...s, again };
}

const wishes = (peer: Peer) => rankedView(peer).players.map(({ ready }) => ready);

describe('a rematch', () => {
  it('takes both to a new open room of the same kind, with the points of their new tickets', () => {
    const { a, b, roomId, again, advance, introduce, host, relay } = decidedMatch({
      mapId: 'zatoka',
      password: 'tajne',
      nations: [[VIKING, SARACEN], [SARACEN]],
    });
    again(b, 'Bjorn', { rating: 1410, games: 1, lost: 1 });
    advance(TICK_MS);
    expect(wishes(a)).toEqual([false, true]);
    expect(rankedRoom(a).id).toBe(roomId);
    again(a, 'Ania', { rating: 1590, games: 1, won: 1 });
    advance(TICK_MS);
    const room = rankedRoom(a);
    expect(room.id).not.toBe(roomId);
    expect(room).toMatchObject({
      state: 'lobby',
      creator: 'Ania',
      locked: true,
      settings: { name: 'Wieczorem', world: { mapId: 'zatoka' } },
      ranked: {
        phase: 'open',
        choice: { kind: 'map', mapId: 'zatoka' },
        players: [
          { nick: 'Ania', rating: 1590, ready: false, nations: [VIKING, SARACEN] },
          { nick: 'Bjorn', rating: 1410, ready: false, nationsChosen: true },
        ],
      },
    });
    for (const peer of [a, b]) expect(peer.of('left')).toEqual([]);
    // The tickets may be older than the result of the match before.
    host.stakesAsked.length = 0;
    relay.rankedResult(host.matches[0]?.matchId ?? '', { state: 'pending', changes: [] });
    expect(host.stakesAsked).toEqual([]);
    relay.rankedResult(host.matches[0]?.matchId ?? '', { state: 'unrated', changes: [] });
    expect(host.stakesAsked).toEqual([['account-ania', 'account-bjorn']]);
    introduce(TOKEN_C, 'Celina').send({
      kind: 'joinRoom',
      roomId: room.id,
      password: 'tajne',
      nations: [VIKING],
      ticket: host.ticket('Celina'),
    });
    expect(rankedRoom(a).members).toHaveLength(2);
    for (const peer of [a, b]) report(peer);
    readyBoth(a, b);
    expect(rankedView(b).phase).toBe('setup');
  });

  it('draws the map of a random room anew', () => {
    const { a, b, again, advance } = decidedMatch({});
    again(a, 'Ania');
    again(b, 'Bjorn');
    advance(TICK_MS);
    expect(rankedView(b)).toMatchObject({ phase: 'open', choice: { kind: 'random' }, mapId: null });
  });

  it('asks for a decided match, a fresh ticket and the same account', () => {
    const { a, b, host, again } = decidedMatch();
    const spent = host.ticket('Ania');
    host.verifyTicket(spent);
    a.send({ kind: 'rematch', yes: true, ticket: spent });
    expect(refusal(a)).toEqual({ code: 'ticketUsed' });
    again(a, 'Celina');
    expect(refusal(a)).toEqual({ code: 'ticketInvalid' });
    host.answering = false;
    again(b, 'Bjorn');
    expect(refusal(b)).toEqual({ code: 'rankedUnreachable' });

    const early = runningMatch();
    early.a.send({ kind: 'rematch', yes: true, ticket: early.host.ticket('Ania') });
    expect(refusal(early.a)).toEqual({ code: 'matchUndecided' });
  });

  it('is agreed on out of the hall’s sight, which lists the new room', () => {
    const { a, b, roomId, again, advance, introduce, relay } = decidedMatch();
    const watching = introduce(TOKEN_C, 'Cezary');
    advance(HALL_REFRESH_MS);
    expect([watching.last('rooms')?.rooms, relay.rankedRooms()]).toEqual([[], []]);
    // The list does not name the room its two players are still in.
    expect(watching.last('presence')?.online).toEqual([
      { nick: 'Ania', room: roomId, roomName: 'Wieczorem' },
      { nick: 'Bjorn', room: roomId, roomName: 'Wieczorem' },
      { nick: 'Cezary', room: null },
    ]);
    again(a, 'Ania');
    again(b, 'Bjorn');
    advance(HALL_REFRESH_MS);
    expect(watching.last('rooms')?.rooms).toMatchObject([{ id: rankedRoom(a).id, state: 'lobby' }]);
    expect(watching.last('presence')?.online).toContainEqual({ nick: 'Ania', room: rankedRoom(a).id });
  });

  it('waits for a player whose link is down, and is off once one takes the word back', () => {
    const { a, b, roomId, again, advance, relay, introduce } = decidedMatch();
    again(a, 'Ania');
    relay.disconnect(a.handle);
    again(b, 'Bjorn');
    advance(TICK_MS);
    expect(rankedRoom(b).id).toBe(roomId);
    b.send({ kind: 'rematch', yes: false });
    const back = introduce(TOKEN_A, 'Ania');
    advance(TICK_MS);
    expect(wishes(back)).toEqual([true, false]);
    again(b, 'Bjorn');
    advance(TICK_MS);
    expect(rankedRoom(back)).toMatchObject({ id: rankedRoom(b).id, state: 'lobby' });
  });

  it('is off once a player leaves, which the other one sees', () => {
    const { a, b, again } = decidedMatch();
    again(a, 'Ania');
    b.send({ kind: 'leaveRoom' });
    expect(rankedView(a).players).toMatchObject([
      { nick: 'Ania', inside: true, ready: false },
      { nick: 'Bjorn', inside: false },
    ]);
    again(a, 'Ania');
    expect(refusal(a)).toEqual({ code: 'opponentRequired' });
  });

  it('is off once one of them plays on from another client, connected here or not', () => {
    const { a, b, host, relay, again, advance, introduce, roomId } = decidedMatch();
    again(a, 'Ania');
    const elsewhere = introduce(TOKEN_C, 'Mewa');
    elsewhere.send({
      kind: 'createRankedRoom',
      name: 'Nowy',
      choice: { kind: 'random' },
      nations: [VIKING],
      ticket: host.ticket('Ania'),
    });
    expect(elsewhere.of('rejected')).toEqual([]);
    expect(rankedView(elsewhere).players).toMatchObject([{ account: 'account-ania' }]);
    expect(a.sent.map(({ kind }) => kind)).toContain('left');
    expect(rankedView(b).players).toMatchObject([
      { nick: 'Ania', inside: false },
      { nick: 'Bjorn', inside: true },
    ]);
    again(b, 'Bjorn');
    expect(refusal(b)).toEqual({ code: 'opponentRequired' });

    relay.disconnect(b.handle);
    advance(TICK_MS);
    introduce(TOKEN_D, 'Bjorn').send({
      kind: 'joinRoom',
      roomId: rankedRoom(elsewhere).id,
      nations: [SARACEN],
      ticket: host.ticket('Bjorn'),
    });
    expect(rankedView(elsewhere).players.map(({ account }) => account)).toEqual([
      'account-ania',
      'account-bjorn',
    ]);
    expect(relay.rankedRooms().map(({ id }) => id)).toEqual([rankedRoom(elsewhere).id]);
    expect(roomId).not.toBe(rankedRoom(elsewhere).id);
  });

  it('may be agreed on for some minutes, after which the room closes', () => {
    const { a, b, advance, relay } = decidedMatch();
    expect(rankedView(a).endsInMs).toBe(REMATCH_MS);
    advance(REMATCH_MS);
    for (const peer of [a, b]) {
      expect(peer.last('error')?.reason).toEqual({ code: 'rematchTimedOut' });
      expect(peer.sent.map(({ kind }) => kind)).toContain('left');
    }
    expect(relay.roomCount).toBe(0);
  });
});
