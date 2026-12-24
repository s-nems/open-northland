import { RANKED_COUNTDOWN_MS, RANKED_LOADING_ALLOWANCE_MS, TICK_MS } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { framesIn, GOVERN_RELEASE_MS } from '../../../src/relay/timing/governor.js';
import { ackThrough, type MessageStage, type Peer, TOKEN_B } from '../../support/message-stage.js';
import { matchUnderWay, play } from '../../support/ranked-match.js';
import { rankedView } from '../../support/ranked-room.js';

/** A player comes back to a running ranked match, message by message: nothing of it is played until that
 *  player is there again. */

const SECOND_MS = 1000;
const RANKED_SPEED = 3;
const COPY = Buffer.from('the world of the other one').toString('base64');

const tickOf = (peer: Peer): number => peer.last('frame')?.tick ?? 0;

/** Time passes with the peers there and acknowledging nothing. */
function idle(s: Pick<MessageStage, 'advance'>, peers: readonly Peer[], ms: number): void {
  for (let elapsed = 0; elapsed < ms; elapsed += TICK_MS) {
    s.advance(TICK_MS);
    for (const peer of peers) peer.send({ kind: 'pong', t: peer.last('ping')?.t ?? 0 });
  }
}

/** Bjorn's client held frames back for two seconds of play as its link dropped, and is linked again. */
function relinked() {
  const s = matchUnderWay();
  const held = tickOf(s.b);
  for (let elapsed = 0; elapsed < 2 * SECOND_MS; elapsed += TICK_MS) {
    play(s, [s.a], TICK_MS);
    s.b.send({ kind: 'pong', t: 0 });
  }
  s.relay.disconnect(s.b.handle);
  play(s, [s.a], SECOND_MS);
  return { ...s, held, stoodAt: tickOf(s.a), back: s.introduce(TOKEN_B, 'Bjorn') };
}

describe('a player back in a ranked match', () => {
  it('is waited for until its own world has caught up, then counted back in', () => {
    const { a, back, held, stoodAt, ...s } = relinked();
    back.send({ kind: 'loaded', tick: held, world: 0 });
    idle(s, [a, back], 2 * SECOND_MS);
    expect(a.last('waiting')?.for).toMatchObject([{ nick: 'Bjorn', reason: 'loading' }]);
    expect(back.last('absence')).toMatchObject({ nick: 'Bjorn', claimable: false });
    ackThrough(back, held + 1, stoodAt);
    s.advance(TICK_MS);
    expect(a.last('waiting')?.for).toEqual([]);
    expect(a.last('countdown')).toEqual({ kind: 'countdown', ms: RANKED_COUNTDOWN_MS, cause: 'resume' });
    play(s, [a, back], RANKED_COUNTDOWN_MS - TICK_MS);
    expect(tickOf(a)).toBe(stoodAt);
    play(s, [a, back], SECOND_MS);
    expect(tickOf(a)).toBeGreaterThan(stoodAt);
  });

  it('without a world gets a copy of the opponent’s, and is waited for until that one stands', () => {
    const { a, back, stoodAt, ...s } = relinked();
    back.send({ kind: 'loaded', tick: null });
    expect(a.of('snapshotRequest')).toHaveLength(1);
    a.send({ kind: 'blob', type: 'snapshot', world: 0, to: null, tick: stoodAt, bytes: COPY });
    expect(back.last('blob')).toMatchObject({ tick: stoodAt, bytes: COPY });
    expect(back.of('frame')).toEqual([]);
    idle(s, [a, back], 10 * SECOND_MS);
    expect(a.last('waiting')?.for).toMatchObject([{ nick: 'Bjorn', reason: 'loading' }]);
    back.send({ kind: 'loaded', tick: stoodAt, world: stoodAt });
    s.advance(TICK_MS);
    expect(a.last('countdown')).toEqual({ kind: 'countdown', ms: RANKED_COUNTDOWN_MS, cause: 'resume' });
    expect(tickOf(a)).toBe(stoodAt);
    expect(back.of('rejected')).toEqual([]);
  });

  it('has won against an opponent who left meanwhile as soon as a world of its own is loaded', () => {
    const { a, back, held, ...s } = relinked();
    a.send({ kind: 'leaveRoom' });
    s.advance(TICK_MS);
    expect(back.last('rankedDecided')).toBeUndefined();
    expect(rankedView(back).players).toMatchObject([
      { nick: 'Ania', inside: false, gaveUp: true },
      { nick: 'Bjorn', gaveUp: false },
    ]);
    back.send({ kind: 'loaded', tick: held, world: 0 });
    expect(back.last('rankedDecided')).toMatchObject({ winner: 'Bjorn', reason: 'left' });
  });

  it('hears of an opponent who resigned meanwhile and stays in the room', () => {
    const { a, back } = relinked();
    a.send({ kind: 'resign' });
    expect(back.last('rankedDecided')).toBeUndefined();
    expect(rankedView(back).players).toMatchObject([
      { nick: 'Ania', inside: true, gaveUp: true },
      { nick: 'Bjorn', gaveUp: false },
    ]);
  });

  it('runs out of time when it stays a little behind for ever', () => {
    const { a, back, held, stoodAt, ...s } = relinked();
    back.send({ kind: 'loaded', tick: held, world: 0 });
    ackThrough(back, held + 1, stoodAt - framesIn(GOVERN_RELEASE_MS, RANKED_SPEED) - 1);
    idle(s, [a, back], RANKED_LOADING_ALLOWANCE_MS + TICK_MS);
    expect(tickOf(a)).toBe(stoodAt);
    a.send({ kind: 'claimWin' });
    expect(a.last('rankedDecided')).toMatchObject({ winner: 'Ania', reason: 'absent' });
  });
});
