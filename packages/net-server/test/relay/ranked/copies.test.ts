import {
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_COUNTDOWN_MS,
  RANKED_LOADING_ALLOWANCE_MS,
  TICK_MS,
} from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { SILENT_AFTER_MS } from '../../../src/relay/member.js';
import {
  COPY_PATIENCE_MS,
  REPLAY_ALLOWANCE_MS,
  WORLD_OWED_MS,
} from '../../../src/relay/ranked/judge/limits.js';
import { SNAPSHOT_REFRESH_MS } from '../../../src/relay/snapshots/resync.js';
import { ackThrough, type MessageStage, type Peer, TOKEN_A, TOKEN_B } from '../../support/message-stage.js';
import { longMatch, play, startedMatch } from '../../support/ranked-match.js';

/** Copies of a world in a ranked match, message by message, between an honest client and one that lies about
 *  its own world or keeps back what it is asked for. */

const SECOND_MS = 1000;
const COPY = Buffer.from('the world of the other one').toString('base64');
/** A world later than any the relay will ever have a snapshot of. */
const FAR_WORLD = 1_000_000_000;
const WRONG_WORD = 2;
const GOOD_WORD = 1;

const tickOf = (peer: Peer): number => peer.last('frame')?.tick ?? 0;
const sendCopy = (peer: Peer, tick: number): void =>
  peer.send({ kind: 'blob', type: 'snapshot', world: 0, to: null, tick, bytes: COPY });

/** Time passes with the peers there and acknowledging nothing. */
function idle(s: Pick<MessageStage, 'advance'>, peers: readonly Peer[], ms: number): void {
  for (let elapsed = 0; elapsed < ms; elapsed += TICK_MS) {
    s.advance(TICK_MS);
    for (const peer of peers) peer.send({ kind: 'pong', t: peer.last('ping')?.t ?? 0 });
  }
}

type Match = ReturnType<typeof longMatch>;
const faults = ({ host }: Pick<Match, 'host'>): unknown[] =>
  host.lines.map(([, line]) => JSON.parse(line)).filter(({ kind }) => kind === 'fault');

/** Bjorn's link dropped and is back, with no world loaded yet. */
function relinked(match: Match = longMatch()) {
  match.relay.disconnect(match.b.handle);
  play(match, [match.a], SECOND_MS);
  return { ...match, back: match.introduce(TOKEN_B, 'Bjorn'), stoodAt: tickOf(match.a) };
}

describe('a client that lies about its own world', () => {
  it('cannot name one the relay never gave it, and so not have the honest player blamed', () => {
    const { a, back, stoodAt, ...s } = relinked();
    back.send({ kind: 'loaded', tick: stoodAt, world: FAR_WORLD });
    expect(back.last('rejected')).toMatchObject({ of: 'loaded', reason: { code: 'worldOutOfSync' } });
    back.send({ kind: 'loaded', tick: stoodAt, world: stoodAt });
    expect(back.of('rejected')).toHaveLength(2);
    idle(s, [a, back], RANKED_LOADING_ALLOWANCE_MS + SECOND_MS);
    a.send({ kind: 'claimWin' });
    expect(a.last('rankedDecided')).toMatchObject({ winner: 'Ania', reason: 'absent' });
    expect(faults(s)).toEqual([]);
  });

  it('cannot name one before the start either', () => {
    const { a, b, ...s } = startedMatch();
    b.send({ kind: 'loaded', tick: 0, world: FAR_WORLD });
    expect(b.last('rejected')).toMatchObject({ of: 'loaded', reason: { code: 'worldOutOfSync' } });
    for (const peer of [a, b]) peer.send({ kind: 'loaded', tick: 0, world: 0 });
    play(s, [a, b], RANKED_COUNTDOWN_MS + TICK_MS);
    expect(tickOf(a)).toBeGreaterThan(0);
  });

  it('may come back in every world it was given', () => {
    const { a, back, stoodAt, ...s } = relinked();
    back.send({ kind: 'loaded', tick: null });
    sendCopy(a, stoodAt);
    s.relay.disconnect(back.handle);
    for (const world of [stoodAt, 0]) {
      const again = s.introduce(TOKEN_B, 'Bjorn');
      again.send({ kind: 'loaded', tick: stoodAt, world });
      expect(again.of('rejected')).toEqual([]);
      s.relay.disconnect(again.handle);
    }
  });

  it('is handed the copy the relay took for it, and nobody is blamed for its absence', () => {
    const { a, b, ...s } = longMatch();
    const acked = tickOf(a);
    s.advance(TICK_MS);
    const tick = tickOf(a);
    ackThrough(a, acked + 1, tick, GOOD_WORD);
    ackThrough(b, acked + 1, tick, WRONG_WORD);
    const [asked, wronged] = a.of('snapshotRequest').length > 0 ? [a, b] : [b, a];
    sendCopy(asked, tick);
    expect(wronged.last('blob')).toMatchObject({ tick, bytes: COPY });
    idle(s, [a, b], RANKED_LOADING_ALLOWANCE_MS + TICK_MS);
    expect(faults(s)).not.toContainEqual(expect.objectContaining({ what: 'worldWithheld' }));
  });
});

describe('a present opponent who sends no copy to a player who came back without a world', () => {
  const comesBack = (match?: Match) => {
    const s = relinked(match);
    s.back.send({ kind: 'loaded', tick: null });
    expect(s.a.of('snapshotRequest').length).toBeGreaterThan(0);
    return s;
  };

  it('stays named when the link of the one who waited breaks for good', () => {
    const { a, back, ...s } = comesBack();
    idle(s, [a, back], COPY_PATIENCE_MS + SECOND_MS);
    back.send({ kind: 'loaded', tick: 0, world: 0 });
    idle(s, [a, back], WORLD_OWED_MS);
    expect(faults(s)).toMatchObject([{ what: 'worldWithheld' }]);
    s.relay.disconnect(back.handle);
    idle(s, [a], RANKED_AWAY_ALLOWANCE_MS + SECOND_MS);
    a.send({ kind: 'claimWin' });
    expect(s.host.outcomes.at(-1)?.[1]).toMatchObject({ reason: 'absent', review: true });
  });

  it('pays for the longer way back, and is named to whoever judges the match', () => {
    const { a, back, ...s } = comesBack();
    idle(s, [a, back], COPY_PATIENCE_MS + SECOND_MS);
    expect(back.last('rejected')).toMatchObject({ reason: { code: 'noSnapshot' } });
    back.send({ kind: 'loaded', tick: 0, world: 0 });
    idle(s, [a, back], WORLD_OWED_MS);
    expect(faults(s)).toMatchObject([{ what: 'worldWithheld' }]);
    idle(s, [a, back], RANKED_LOADING_ALLOWANCE_MS);
    a.send({ kind: 'claimWin' });
    expect(a.last('rejected')).toMatchObject({ reason: { code: 'winNotOffered' } });
    idle(s, [a, back], REPLAY_ALLOWANCE_MS);
    a.send({ kind: 'claimWin' });
    expect(a.last('rankedDecided')).toMatchObject({ winner: 'Ania', reason: 'absent' });
    expect(s.host.outcomes.at(-1)?.[1]).toMatchObject({ review: true });
  });

  it('cannot answer with a world as old as he likes', () => {
    const { a, back, stoodAt } = comesBack();
    sendCopy(a, 1);
    expect(back.of('blob')).toEqual([]);
    sendCopy(a, stoodAt);
    expect(back.last('blob')).toMatchObject({ tick: stoodAt });
  });

  it('still helps with a late one', () => {
    const { a, back, stoodAt, ...s } = comesBack();
    idle(s, [a, back], COPY_PATIENCE_MS + SECOND_MS);
    back.send({ kind: 'loaded', tick: 0, world: 0 });
    idle(s, [a, back], SECOND_MS);
    sendCopy(a, stoodAt);
    expect(back.last('blob')).toMatchObject({ tick: stoodAt });
    back.send({ kind: 'loaded', tick: stoodAt, world: stoodAt });
    s.advance(TICK_MS);
    expect(a.last('countdown')).toMatchObject({ cause: 'resume' });
    idle(s, [a, back], WORLD_OWED_MS);
    expect(faults(s)).toEqual([]);
  });

  /** The relay had one from long before, which the player is back with. */
  const comesBackToOld = () => {
    const match = longMatch();
    play(match, [match.a, match.b], SNAPSHOT_REFRESH_MS);
    const [donor, other] = match.a.of('snapshotRequest').length > 0 ? [match.a, match.b] : [match.b, match.a];
    const old = tickOf(donor);
    sendCopy(donor, old);
    play(match, [match.a, match.b], SNAPSHOT_REFRESH_MS / 2);
    match.relay.disconnect(other.handle);
    play(match, [donor], SECOND_MS);
    const back = match.introduce(other === match.a ? TOKEN_A : TOKEN_B, other === match.a ? 'Ania' : 'Bjorn');
    back.send({ kind: 'loaded', tick: null });
    idle(match, [donor, back], COPY_PATIENCE_MS + SECOND_MS);
    expect(back.last('blob')).toMatchObject({ tick: old });
    return { match, donor, back, old };
  };

  it('is asked again when the only copy left is an old one', () => {
    const { match, donor, back, old } = comesBackToOld();
    back.send({ kind: 'loaded', tick: old, world: old });
    const asked = donor.of('snapshotRequest').length;
    idle(match, [donor, back], WORLD_OWED_MS);
    expect(donor.of('snapshotRequest').length).toBeGreaterThan(asked);
    expect(faults(match)).toMatchObject([{ what: 'worldWithheld' }]);
  });

  it('is one only while the relay asks: it took his copy when its receiver was away', () => {
    const { a, back, stoodAt, ...s } = relinked();
    back.send({ kind: 'loaded', tick: 0, world: 0 });
    s.advance(TICK_MS);
    expect(a.of('snapshotRequest')).toHaveLength(1);
    s.relay.disconnect(back.handle);
    sendCopy(a, stoodAt);
    const mute = s.introduce(TOKEN_B, 'Bjorn');
    idle(s, [a, mute], WORLD_OWED_MS + SECOND_MS);
    expect(faults(s)).toEqual([]);
    idle(s, [a, mute], RANKED_LOADING_ALLOWANCE_MS);
    a.send({ kind: 'claimWin' });
    expect(s.host.outcomes.at(-1)?.[1]).toMatchObject({
      winner: 'account-ania',
      reason: 'absent',
      review: false,
    });
  });

  it('is one no longer once he sent it, though its receiver has caught up and never says so', () => {
    const { match, donor, back, old } = comesBackToOld();
    ackThrough(back, old + 1, tickOf(donor), GOOD_WORD, old);
    idle(match, [donor, back], COPY_PATIENCE_MS);
    sendCopy(donor, tickOf(donor));
    const asked = donor.of('snapshotRequest').length;
    idle(match, [donor, back], WORLD_OWED_MS + SECOND_MS);
    expect(donor.of('snapshotRequest')).toHaveLength(asked);
    expect(faults(match)).toEqual([]);
  });

  it('is asked again for a player who came back once more while nobody could send one', () => {
    const { a, back, ...s } = relinked();
    back.send({ kind: 'loaded', tick: 0, world: 0 });
    s.relay.disconnect(back.handle);
    s.relay.disconnect(a.handle);
    const again = s.introduce(TOKEN_B, 'Bjorn');
    again.send({ kind: 'loaded', tick: null });
    expect(again.last('rejected')).toMatchObject({ reason: { code: 'noSnapshot' } });
    const donor = s.introduce(TOKEN_A, 'Ania');
    donor.send({ kind: 'loaded', tick: a.handle.member?.ackedTick ?? tickOf(a), world: 0 });
    s.advance(TICK_MS);
    expect(donor.of('snapshotRequest')).toHaveLength(1);
  });

  it('is no cheat for being silent while his computer writes one', () => {
    const { a, back, stoodAt, ...s } = comesBack();
    idle(s, [back], SILENT_AFTER_MS + 2 * SECOND_MS);
    expect(back.last('waiting')?.for).toMatchObject([{ nick: 'Bjorn', reason: 'loading' }]);
    expect(back.of('rejected')).toEqual([]);
    sendCopy(a, stoodAt);
    expect(back.last('blob')).toMatchObject({ tick: stoodAt });
    expect(faults(s)).toEqual([]);
  });
});
