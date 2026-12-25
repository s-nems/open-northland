import { TICK_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { DECIDED_ROOM_MS } from '../../../src/relay/ranked/lobby.js';
import { HALL_REFRESH_MS } from '../../../src/relay/relay.js';
import { TOKEN_A, TOKEN_C } from '../../support/message-stage.js';
import { VIKING } from '../../support/ranked-host.js';
import { runningMatch } from '../../support/ranked-match.js';
import { rankedRoom, rankedView, refusal, report } from '../../support/ranked-room.js';

/** After a decided match its room stays for the two players' chat, and for nothing else. */

function decidedMatch() {
  const s = runningMatch();
  s.b.send({ kind: 'resign' });
  s.advance(TICK_MS);
  return s;
}

describe('the room of a decided match', () => {
  it('takes chat and nothing that would lead to another game', () => {
    const { a, b, host, introduce, roomId } = decidedMatch();
    b.send({ kind: 'chat', text: 'gg' });
    expect(a.last('chat')).toMatchObject({ from: 'Bjorn', text: 'gg' });
    b.send({ kind: 'setReady', ready: true });
    expect(refusal(b)).toEqual({ code: 'gameStarted' });
    a.send({ kind: 'setRankedMap', choice: { kind: 'random' } });
    expect(refusal(a)).toEqual({ code: 'gameStarted' });
    for (const peer of [a, b]) report(peer);
    expect(rankedView(a).phase).toBe('decided');
    const c = introduce(TOKEN_C, 'Celina');
    c.send({ kind: 'joinRoom', roomId, nations: [VIKING], ticket: host.ticket('Celina') });
    expect(refusal(c)).toEqual({ code: 'gameStarted' });
  });

  it('is out of the hall’s sight, which still says where its players are', () => {
    const { advance, introduce, relay, roomId } = decidedMatch();
    const watching = introduce(TOKEN_C, 'Cezary');
    advance(HALL_REFRESH_MS);
    expect([watching.last('rooms')?.rooms, relay.rankedRooms()]).toEqual([[], []]);
    expect(watching.last('presence')?.online).toEqual([
      { nick: 'Ania', room: roomId, roomName: 'Wieczorem' },
      { nick: 'Bjorn', room: roomId, roomName: 'Wieczorem' },
      { nick: 'Cezary', room: null },
    ]);
  });

  it('shows who left it, and goes with the last one', () => {
    const { a, b, advance, relay } = decidedMatch();
    b.send({ kind: 'leaveRoom' });
    expect(rankedView(a).players).toMatchObject([
      { nick: 'Ania', inside: true },
      { nick: 'Bjorn', inside: false },
    ]);
    advance(TICK_MS);
    expect([rankedView(a).phase, relay.roomCount]).toEqual(['decided', 1]);
    a.send({ kind: 'leaveRoom' });
    advance(TICK_MS);
    expect(relay.roomCount).toBe(0);
  });

  it('takes back a player whose link was down', () => {
    const { a, relay, introduce, roomId } = decidedMatch();
    relay.disconnect(a.handle);
    const back = introduce(TOKEN_A, 'Ania');
    expect(rankedRoom(back)).toMatchObject({ id: roomId, ranked: { phase: 'decided' } });
  });

  it('is left by an account that plays on from another client', () => {
    const { a, b, host, introduce, relay } = decidedMatch();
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
    expect(a.of('left')).toHaveLength(1);
    expect(rankedView(b).players).toMatchObject([
      { nick: 'Ania', inside: false },
      { nick: 'Bjorn', inside: true },
    ]);
    expect(relay.rankedRooms().map(({ id }) => id)).toEqual([rankedRoom(elsewhere).id]);
  });

  it('closes after some minutes, which its view does not count down', () => {
    const { a, b, advance, relay } = decidedMatch();
    expect(rankedView(a).endsInMs).toBeNull();
    advance(DECIDED_ROOM_MS - TICK_MS);
    expect(a.of('left')).toEqual([]);
    advance(TICK_MS);
    for (const peer of [a, b]) {
      expect(peer.last('error')?.reason).toEqual({ code: 'matchRoomClosed' });
      expect(peer.of('left')).toHaveLength(1);
    }
    expect(relay.roomCount).toBe(0);
  });
});
