import { describe, expect, it } from 'vitest';
import { RESULT_KEPT_MS } from '../../../src/relay/ranked/results.js';
import { TOKEN_A, TOKEN_B } from '../../support/message-stage.js';
import { runningMatch } from '../../support/ranked-match.js';

const CHANGES = [
  { account: 'account-ania', before: 1500, after: 1590, bonus: 0, place: 1, placeBefore: null },
  { account: 'account-bjorn', before: 1500, after: 1410, bonus: 0, place: 2, placeBefore: null },
];

function decidedMatch() {
  const s = runningMatch();
  s.b.send({ kind: 'resign' });
  const matchId = s.host.matches[0]?.matchId ?? '';
  const rated = {
    kind: 'rankedResult',
    matchId,
    state: 'rated',
    changes: [
      { ...CHANGES[0], nick: 'Ania' },
      { ...CHANGES[1], nick: 'Bjorn' },
    ],
  };
  return { ...s, matchId, rated };
}

describe('the result of a ranked match', () => {
  it('reaches both players as the accounts server settles it, in the room or in the hall', () => {
    const { a, b, relay, matchId, rated } = decidedMatch();
    relay.rankedResult('another-match', { state: 'unrated', changes: [] });
    relay.rankedResult(matchId, { state: 'pending', changes: [] });
    expect(a.of('rankedResult')).toEqual([{ kind: 'rankedResult', matchId, state: 'pending' }]);
    b.send({ kind: 'leaveRoom' });
    relay.rankedResult(matchId, { state: 'rated', changes: CHANGES });
    for (const peer of [a, b]) expect(peer.last('rankedResult')).toEqual(rated);
  });

  it('waits some minutes for a player whose link was down, wherever it comes back to', () => {
    const { a, b, relay, matchId, rated, introduce, advance } = decidedMatch();
    b.send({ kind: 'leaveRoom' });
    for (const peer of [a, b]) relay.disconnect(peer.handle);
    relay.rankedResult(matchId, { state: 'rated', changes: CHANGES });
    const inRoom = introduce(TOKEN_A, 'Ania');
    expect(inRoom.last('room')?.room.ranked).toBeDefined();
    const inHall = introduce(TOKEN_B, 'Bjorn');
    expect(inHall.of('room')).toEqual([]);
    for (const peer of [inRoom, inHall]) {
      expect(peer.of('rankedDecided')).toMatchObject([{ matchId, winner: 'Ania' }]);
      expect(peer.of('rankedResult')).toEqual([rated]);
    }
    relay.disconnect(inHall.handle);
    advance(RESULT_KEPT_MS);
    expect(introduce(TOKEN_B, 'Bjorn').of('rankedDecided')).toEqual([]);
  });
});
