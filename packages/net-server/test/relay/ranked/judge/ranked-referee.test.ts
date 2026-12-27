import {
  MAX_REPORTED_TICK_MS,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_COUNTDOWN_MS,
  TICK_MS,
} from '@open-northland/net-protocol';
import { describe, expect, it, vi } from 'vitest';
import { Judge } from '../../../../src/relay/ranked/judge/judge.js';
import { SLOW_AT_ONCE_MS } from '../../../../src/relay/timing/governor.js';
import {
  ackThrough,
  digest,
  type Peer,
  STAGE_EPOCH_MS,
  seatCommand,
  TOKEN_A,
  TOKEN_B,
} from '../../../support/message-stage.js';
import {
  endWorld,
  longMatch,
  play,
  runningMatch,
  startedMatch,
  tickOf,
} from '../../../support/ranked-match.js';
import { rankedStage, refusal } from '../../../support/ranked-room.js';

/** What the judge is told of a running match, and what the players, the recording and the host hear of it. */

const ANIA = 0;
const BJORN = 1;
/** A seat of the map's own. */
const CAMP = 4;
const SECOND_MS = 1000;
const RIGHT_WORD = 1;
const WRONG_WORD = 2;
/** More lines of one kind than the recording takes about one player. */
const MANY_LINES = 40;

type Match = ReturnType<typeof runningMatch>;
type Line = Record<string, unknown>;

const outcomesOf = ({ host }: Pick<Match, 'host'>) => host.outcomes.map(([, outcome]) => outcome);
const linesOf = ({ host }: Pick<Match, 'host'>): Line[] => host.lines.map(([, line]) => JSON.parse(line));
const ackedBy = (peer: Peer): number => peer.handle.member?.ackedTick ?? 0;

/** A running match whose log is kept. */
function loggedMatch() {
  const events: string[] = [];
  return {
    ...runningMatch(
      undefined,
      rankedStage(undefined, (event) => events.push(event)),
    ),
    events,
  };
}

/** The clock's next ticks end in another world for Bjorn than for Ania. */
function diverge({ a, b, advance }: Match): void {
  advance(TICK_MS);
  ackThrough(a, ackedBy(a) + 1, tickOf(a), RIGHT_WORD);
  ackThrough(b, ackedBy(b) + 1, tickOf(b), WRONG_WORD, b.handle.member?.world);
}

/** Ania sends the copy of her world that she was asked for. */
function sendCopy({ a }: Match): number {
  const tick = ackedBy(a);
  a.send({ kind: 'blob', type: 'snapshot', world: 0, to: null, tick, bytes: 'AAAA' });
  return tick;
}

/** Time passes with a computer of Ania's that needs `tickMs` for every tick. */
function playSlowed(s: Match, tickMs: number, ms: number): void {
  for (let elapsed = 0; elapsed < ms; elapsed += TICK_MS) {
    play(s, [s.b], TICK_MS, [s.a]);
    for (let tick = ackedBy(s.a) + 1; tick <= tickOf(s.a); tick++)
      s.a.send({ kind: 'ack', tick, digest: digest(RIGHT_WORD), world: 0, load: { tickMs, buffered: 0 } });
  }
}

describe('a match under the ranked referee', () => {
  it('takes no order in a pause or while it waits for a player, until the countdown after it is over', () => {
    const { a, b, ...s } = runningMatch();
    const refusedToBjorn = () => {
      const before = b.of('rejected').length;
      b.send(seatCommand(BJORN));
      return b.of('rejected').slice(before);
    };
    const paused = [expect.objectContaining({ reason: { code: 'gamePaused' } })];
    a.send({ kind: 'clock', paused: true });
    play(s, [a, b], RANKED_COUNTDOWN_MS);
    expect(refusedToBjorn()).toEqual(paused);
    b.send({ kind: 'clock', paused: false });
    expect(b.last('clock')).toMatchObject({ paused: false, by: 'Bjorn' });
    play(s, [a, b], RANKED_COUNTDOWN_MS - TICK_MS);
    expect(refusedToBjorn()).toEqual(paused);
    play(s, [a, b], 2 * TICK_MS);
    expect(refusedToBjorn()).toEqual([]);

    s.relay.disconnect(a.handle);
    play(s, [b], 2 * SECOND_MS);
    expect(refusedToBjorn()).toEqual(paused);
    const back = s.introduce(TOKEN_A, 'Ania');
    back.send({ kind: 'loaded', tick: ackedBy(a), world: 0 });
    play(s, [back, b], RANKED_COUNTDOWN_MS - TICK_MS);
    expect(refusedToBjorn()).toEqual(paused);
    play(s, [back, b], SECOND_MS);
    expect(refusedToBjorn()).toEqual([]);
  });

  it('tells how long it waits for an absent player, and whoever returns meanwhile as well', () => {
    const s = runningMatch();
    s.relay.disconnect(s.a.handle);
    play(s, [s.b], TICK_MS);
    expect(s.b.last('waiting')?.for).toEqual([
      { nick: 'Ania', reason: 'gone', voteAfterMs: RANKED_AWAY_ALLOWANCE_MS },
    ]);
    const absence = { kind: 'absence', nick: 'Ania', claimable: false, autoClaimMs: null };
    expect(s.b.of('absence')).toEqual([{ ...absence, allowanceMs: RANKED_AWAY_ALLOWANCE_MS }]);
    const tick = ackedBy(s.b);
    s.relay.disconnect(s.b.handle);
    s.advance(TICK_MS);
    const back = s.introduce(TOKEN_B, 'Bjorn');
    back.send({ kind: 'loaded', tick, world: 0 });
    expect(back.of('absence')).toContainEqual({
      ...absence,
      allowanceMs: Math.ceil(RANKED_AWAY_ALLOWANCE_MS - TICK_MS),
    });
  });

  it('says that it waits for nobody while it runs on past a player whose world is over', () => {
    const s = runningMatch();
    const tick = endWorld(s.a, ANIA);
    play(s, [s.b], SECOND_MS, [s.a]);
    s.relay.disconnect(s.a.handle);
    play(s, [s.b], TICK_MS);
    expect(s.b.last('waiting')?.for).toMatchObject([{ nick: 'Ania', reason: 'gone' }]);
    const back = s.introduce(TOKEN_A, 'Ania');
    back.send({ kind: 'loaded', tick, world: 0 });
    play(s, [s.b], SECOND_MS, [back]);
    const before = tickOf(s.b);
    play(s, [s.b], SECOND_MS, [back]);
    expect(tickOf(s.b)).toBeGreaterThan(before);
    s.b.send(seatCommand(BJORN));
    expect(s.b.of('rejected')).toEqual([]);
    expect(s.b.last('waiting')?.for).toEqual([]);
  });

  it('ends on tick 0 before its clock runs, wherever its fresh worlds stand', () => {
    const s = startedMatch();
    for (const peer of [s.a, s.b]) peer.send({ kind: 'loaded', tick: 2, world: 0 });
    s.advance(SECOND_MS);
    s.a.send({ kind: 'resign' });
    expect(outcomesOf(s)).toEqual([expect.objectContaining({ winner: 'account-bjorn', tick: 0 })]);
    expect(linesOf(s).at(-1)).toMatchObject({ kind: 'footer', tick: 0 });
  });

  it('takes no word of its end without the winner, or with one who plays no part in it', () => {
    const { a } = runningMatch();
    const end = { kind: 'finish', tick: ackedBy(a), hash: 'abcd1234', world: 0 };
    a.send(end);
    expect(refusal(a)).toEqual({ code: 'winnerMissing' });
    a.send({ ...end, duel: { winner: CAMP, by: 'defeat' } });
    expect(refusal(a)).toEqual({ code: 'noSeat', player: CAMP });
  });

  it('asks for a re-run after the worlds differed', () => {
    const s = runningMatch();
    diverge(s);
    s.a.send({ kind: 'resign' });
    expect(outcomesOf(s)).toEqual([expect.objectContaining({ winner: 'account-bjorn', review: true })]);
  });

  it('charges a player whose reported load holds the clock to a crawl', () => {
    const s = runningMatch();
    // One real lag, then every frame acknowledged in time, by a computer said to need a minute for each.
    play(s, [s.b], SLOW_AT_ONCE_MS + 2 * SECOND_MS, [s.a]);
    playSlowed(s, MAX_REPORTED_TICK_MS, RANKED_AWAY_ALLOWANCE_MS / 2);
    expect(s.b.last('clock')?.governed).toMatchObject({ nick: 'Ania', cause: 'load' });
    expect(s.b.last('waiting')?.for).toEqual([
      { nick: 'Ania', reason: 'slow', crawls: true, voteAfterMs: expect.any(Number) },
    ]);
    expect(s.b.last('absence')).toMatchObject({ nick: 'Ania', claimable: false });
    s.a.send(seatCommand(ANIA));
    expect(s.a.of('rejected')).toEqual([]);
    const before = tickOf(s.b);
    playSlowed(s, MAX_REPORTED_TICK_MS, RANKED_AWAY_ALLOWANCE_MS);
    // The clock went on all the while: a better load would have ended it.
    expect(tickOf(s.b)).toBeGreaterThan(before);
    s.b.send({ kind: 'claimWin' });
    expect(outcomesOf(s)).toEqual([expect.objectContaining({ winner: 'account-bjorn', reason: 'absent' })]);
  });

  it('charges nobody for a computer that keeps the clock at normal speed or above', () => {
    const s = runningMatch();
    play(s, [s.b], SLOW_AT_ONCE_MS + SECOND_MS, [s.a]);
    playSlowed(s, TICK_MS / 2, SECOND_MS);
    expect(s.b.last('clock')?.governed?.speed).toBeGreaterThan(1);
    expect(s.b.of('absence')).toEqual([]);
  });

  it('hands the outcome over even when its players cannot be told how it stands', () => {
    const s = runningMatch();
    vi.spyOn(Judge.prototype, 'takeNotices').mockImplementationOnce(() => {
      throw new Error('no notice');
    });
    s.relay.stop();
    expect(s.a.of('rankedDecided')).toEqual([]);
    expect(outcomesOf(s)).toEqual([expect.objectContaining({ winner: null, reason: 'server' })]);
  });

  it('outlives a host that fails to take the outcome', () => {
    const s = loggedMatch();
    vi.spyOn(s.host, 'ended').mockImplementationOnce(() => {
      throw new Error('queue full');
    });
    s.a.send({ kind: 'resign' });
    expect(s.a.of('rejected')).toEqual([]);
    expect(s.events).toContain('ranked host fault');
    expect(s.b.of('rankedDecided')).toHaveLength(1);
  });
});

describe('the recording of a ranked match', () => {
  it('tells a re-run who said what of the worlds that differed, and whose copy was passed on', () => {
    const s = longMatch();
    diverge(s);
    expect(linesOf(s).at(-1)).toEqual({
      kind: 'divergence',
      of: ackedBy(s.b),
      reference: { seat: ANIA, digest: digest(RIGHT_WORD) },
      other: { seat: BJORN, digest: digest(WRONG_WORD) },
      at: STAGE_EPOCH_MS + s.now(),
      tick: tickOf(s.a) + 1,
    });
    const of = sendCopy(s);
    // Its first word is lost with the link.
    s.relay.disconnect(s.b.handle);
    const back = s.introduce(TOKEN_B, 'Bjorn');
    const fingerprint = 'c'.repeat(64);
    back.send({ kind: 'loaded', tick: of, world: of, fingerprint });
    play(s, [s.a, back], RANKED_COUNTDOWN_MS + 2 * TICK_MS);
    const copy = { kind: 'copy', from: ANIA, to: BJORN, of };
    expect(linesOf(s).filter(({ kind }) => kind === 'copy')).toEqual([
      expect.objectContaining({ ...copy, state: 'sent' }),
      expect.objectContaining({ ...copy, state: 'run', fingerprint }),
    ]);
  });

  it('tells a re-run every end reported and how it fared, up to a limit', () => {
    const s = runningMatch();
    const before = linesOf(s).length;
    const reports = 2 * MANY_LINES;
    const [of] = Array.from({ length: reports }, () => {
      const tick = endWorld(s.a, ANIA);
      play(s, [s.a, s.b], TICK_MS);
      return tick;
    });
    expect(s.a.of('rejected')).toEqual([]);
    const told = linesOf(s).slice(before);
    expect(told[0]).toMatchObject({ kind: 'report', seat: ANIA, of, winner: ANIA, by: 'defeat' });
    expect(told[1]).toMatchObject({ kind: 'fault', seat: ANIA, what: 'reportRefuted', of });
    expect(told.length).toBeLessThan(reports);
    s.b.send({ kind: 'resign' });
    expect(outcomesOf(s)).toEqual([expect.objectContaining({ winner: 'account-ania', review: true })]);
  });

  it('is not whole without the copies past the limit, any of which may be a false one', () => {
    const s = runningMatch();
    // The recording tells of each copy twice: as it is passed on, and when its world stands.
    for (let copies = 0; copies < MANY_LINES / 2; copies++) {
      diverge(s);
      const tick = sendCopy(s);
      s.b.send({ kind: 'loaded', tick, world: tick });
      play(s, [s.a, s.b], TICK_MS);
    }
    s.b.send({ kind: 'resign' });
    expect(outcomesOf(s)).toEqual([
      expect.objectContaining({ winner: 'account-ania', review: true, recorded: false }),
    ]);
  });

  it('that fails leaves the game running and is named with the outcome', () => {
    const s = loggedMatch();
    const before = linesOf(s).length;
    vi.spyOn(s.host, 'record').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    s.a.send({ kind: 'chat', text: 'gg' });
    const stood = tickOf(s.b);
    play(s, [s.a, s.b], 2 * TICK_MS);
    expect(tickOf(s.b)).toBeGreaterThan(stood);
    s.a.send({ kind: 'resign' });
    expect(s.events).toContain('recording fault');
    expect(linesOf(s)).toHaveLength(before);
    expect(outcomesOf(s)).toEqual([expect.objectContaining({ recorded: false })]);
  });
});
