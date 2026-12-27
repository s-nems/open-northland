import {
  type DuelEnd,
  RANKED_AUTO_CLAIM_MS,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_COUNTDOWN_MS,
  RANKED_LOADING_ALLOWANCE_MS,
  RANKED_LOST_TOGETHER_MS,
  RANKED_PAUSES,
  type WaitReason,
} from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import { Judge } from '../../../../src/relay/ranked/judge/judge.js';
import {
  COPY_PATIENCE_MS,
  LONE_REPORT_MS,
  REPLAY_ALLOWANCE_MS,
  WORLD_OWED_MS,
} from '../../../../src/relay/ranked/judge/limits.js';
import type {
  AbsenceNotice,
  JudgeNotice,
  JudgeRecord,
  Standing,
  Verdict,
} from '../../../../src/relay/ranked/judge/rulings.js';

/** Two seats of a map, neither its first. */
const ANIA = 2;
const BARTEK = 5;
const POLL_MS = 500;
const SECOND_MS = 1000;
const END_TICK = 900;
const HASH = '1234abcd';
const FINGERPRINT = 'c'.repeat(64);

const LOADING: Standing = { waitedFor: 'loading', crawls: false, ackedTick: 0, copyDue: null };

/** A match whose players the test moves, on a clock of its own. */
class Table {
  readonly judge = new Judge([ANIA, BARTEK]);
  readonly heard: JudgeNotice[] = [];
  private readonly standings = new Map<number, Standing>([
    [ANIA, LOADING],
    [BARTEK, LOADING],
  ]);
  private now = 0;

  constructor() {
    this.poll();
  }

  /** What the clock waits for the player for from now on; null once it does not. */
  waits(seat: number, waitedFor: WaitReason | null): this {
    return this.stands(seat, { waitedFor });
  }

  /** The clock crawls for the player's computer from now on, or no longer. */
  crawls(seat: number, crawls: boolean): this {
    return this.stands(seat, { crawls });
  }

  /** The player's world has run `tick`. */
  ran(seat: number, tick: number): this {
    return this.stands(seat, { ackedTick: tick });
  }

  private stands(seat: number, change: Partial<Standing>): this {
    this.standings.set(seat, { ...(this.standings.get(seat) ?? LOADING), ...change });
    this.poll();
    return this;
  }

  pass(ms: number): this {
    for (let left = ms; left > 0; left -= POLL_MS) {
      this.now += Math.min(POLL_MS, left);
      this.poll();
    }
    return this;
  }

  /** The next poll finds the player's link lost. */
  drops(seat: number): this {
    this.now += POLL_MS;
    return this.waits(seat, 'gone');
  }

  /** The relay's machine slept: one poll, this much later. */
  sleep(ms: number): this {
    this.now += ms;
    this.poll();
    return this;
  }

  /** The player's world ended with a win of `winner`. */
  reports(seat: number, winner: number | null, by: DuelEnd['by'] = 'map'): this {
    this.ran(seat, END_TICK);
    this.judge.report(seat, { tick: END_TICK, hash: HASH, winner, by });
    return this;
  }

  /** The player's world differed on `END_TICK`, and it waits for a copy of the other's. */
  diverges(seat: number): this {
    this.judge.diverged(seat, END_TICK);
    return this.stands(seat, { waitedFor: 'resync', copyDue: END_TICK });
  }

  /** The player is back without a world on `END_TICK`, and the relay asks the other one for a copy. */
  returns(seat: number): this {
    return this.stands(seat, { waitedFor: 'loading', copyDue: END_TICK });
  }

  /** The relay took the copy it wanted for the player, who does not play on yet. */
  came(seat: number): this {
    return this.stands(seat, { copyDue: null });
  }

  /** The player got a copy the other one sent, standing at `END_TICK`. */
  isGivenCopy(seat: number): this {
    this.judge.copyGiven(seat, { from: seat === ANIA ? BARTEK : ANIA, tick: END_TICK });
    return this.stands(seat, { ackedTick: END_TICK, waitedFor: null, copyDue: null });
  }

  /** What the relay holds against the players so far. */
  get faults(): JudgeRecord[] {
    return this.judge.takeRecords().filter(({ kind }) => kind === 'fault');
  }

  get verdict(): Verdict | null {
    return this.judge.verdict;
  }

  get countdowns(): number {
    return this.heard.filter(({ kind }) => kind === 'countdown').length;
  }

  lastAbsence(seat: number): AbsenceNotice | undefined {
    return this.heard.findLast(
      (said): said is AbsenceNotice => said.kind === 'absence' && said.seat === seat,
    );
  }

  private poll(): void {
    this.judge.advance(this.now, this.standings);
    this.heard.push(...this.judge.takeNotices());
  }
}

/** Both worlds loaded, the countdown over. */
function underWay(): Table {
  return new Table().waits(ANIA, null).waits(BARTEK, null).pass(RANKED_COUNTDOWN_MS);
}

function verdict(expected: Partial<Verdict>): Verdict {
  return { winner: null, reason: 'map', result: null, review: false, ...expected };
}

describe('the start of a ranked match', () => {
  it('counts down once both have loaded, and only then lets the clock run', () => {
    const t = new Table().waits(ANIA, null).pass(SECOND_MS);
    expect(t.heard).toEqual([]);
    t.waits(BARTEK, null);
    expect(t.heard).toEqual([{ kind: 'countdown', ms: RANKED_COUNTDOWN_MS, cause: 'start' }]);
    t.pass(RANKED_COUNTDOWN_MS - POLL_MS);
    expect(t.judge.clockRuns).toBe(false);
    t.pass(POLL_MS);
    expect(t.judge.clockRuns).toBe(true);
  });

  it('stops the countdown for a player who drops out of it, and goes on with what was left', () => {
    const t = new Table()
      .waits(ANIA, null)
      .waits(BARTEK, null)
      .pass(RANKED_COUNTDOWN_MS - SECOND_MS);
    t.waits(ANIA, 'gone').pass(RANKED_COUNTDOWN_MS).waits(ANIA, null);
    expect(t.heard.at(-1)).toEqual({ kind: 'countdown', ms: SECOND_MS, cause: 'start' });
    t.pass(SECOND_MS - POLL_MS);
    expect(t.judge.clockRuns).toBe(false);
    t.pass(POLL_MS);
    expect(t.judge.clockRuns).toBe(true);
  });

  it('has ended its countdown for a player who drops out as it runs out', () => {
    const t = new Table()
      .waits(ANIA, null)
      .waits(BARTEK, null)
      .pass(RANKED_COUNTDOWN_MS - POLL_MS);
    t.drops(ANIA);
    expect(t.judge.started).toBe(true);
    // No new one is owed for a wait as short as this, and no other word would end the one they saw.
    expect(t.waits(ANIA, null).judge.clockRuns).toBe(true);
    expect(t.countdowns).toBe(1);
  });

  it('is not put off for ever by one short silence after another', () => {
    const t = new Table().waits(ANIA, null).waits(BARTEK, null);
    for (let blips = 0; blips < (2 * RANKED_COUNTDOWN_MS) / POLL_MS && !t.judge.clockRuns; blips++)
      t.waits(ANIA, 'silent').pass(POLL_MS).waits(ANIA, null).pass(POLL_MS);
    expect(t.judge.clockRuns).toBe(true);
  });

  it('ends without a result when a world keeps loading', () => {
    // One that keeps the machine from answering is still a load.
    const t = new Table()
      .waits(ANIA, null)
      .waits(BARTEK, 'silent')
      .pass(RANKED_LOADING_ALLOWANCE_MS - POLL_MS);
    expect(t.verdict).toBeNull();
    t.pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ reason: 'aborted' }));
    // Nobody hears of it before, as of an absence.
    expect(t.heard).toEqual([]);
    expect(new Table().pass(RANKED_LOADING_ALLOWANCE_MS).verdict).toEqual(verdict({ reason: 'aborted' }));
  });

  it('is lost by whoever gives up, from the first moment on', () => {
    const loading = new Table();
    loading.judge.leave(ANIA);
    expect(loading.verdict).toEqual(verdict({ winner: BARTEK, reason: 'left' }));
    const loaded = new Table().waits(ANIA, null).waits(BARTEK, 'silent');
    loaded.judge.resign(ANIA);
    expect(loaded.verdict).toEqual(verdict({ winner: BARTEK, reason: 'resigned' }));
    const countedDown = new Table().waits(ANIA, null).waits(BARTEK, null).pass(SECOND_MS);
    countedDown.judge.leave(BARTEK);
    expect(countedDown.verdict).toEqual(verdict({ winner: ANIA, reason: 'left' }));
  });

  it('is lost by a player whose link broke off the load and did not come back', () => {
    const t = new Table().pass(SECOND_MS).waits(BARTEK, 'gone');
    expect(t.lastAbsence(BARTEK)).toMatchObject({ allowanceMs: RANKED_AWAY_ALLOWANCE_MS, claimable: false });
    t.pass(RANKED_AWAY_ALLOWANCE_MS - POLL_MS);
    expect(t.judge.claimWin(ANIA)).toBe('winNotOffered');
    t.pass(POLL_MS);
    // Ania's own world is still on the way.
    expect(t.judge.claimWin(ANIA)).toBeNull();
    expect(t.verdict).toEqual(verdict({ winner: ANIA, reason: 'absent' }));
    // Without an answer the win comes by itself, or once Ania's own load would end the match.
    const unasked = new Table().waits(ANIA, null).waits(BARTEK, 'gone');
    unasked.pass(RANKED_AWAY_ALLOWANCE_MS + RANKED_AUTO_CLAIM_MS);
    expect(unasked.verdict).toEqual(verdict({ winner: ANIA, reason: 'absent' }));
    const slow = new Table().waits(BARTEK, 'gone').pass(RANKED_LOADING_ALLOWANCE_MS - POLL_MS);
    expect(slow.verdict).toBeNull();
    expect(slow.pass(POLL_MS).verdict).toEqual(verdict({ winner: ANIA, reason: 'absent' }));
  });

  it('gives a player back from a broken load the allowances of any return, and no way out', () => {
    const t = new Table()
      .waits(ANIA, null)
      .pass(RANKED_LOADING_ALLOWANCE_MS - SECOND_MS)
      .waits(BARTEK, 'gone')
      .pass(SECOND_MS)
      .waits(BARTEK, 'loading');
    // What the first load took is not held against it.
    expect(t.lastAbsence(BARTEK)?.allowanceMs).toBe(RANKED_LOADING_ALLOWANCE_MS);
    t.judge.stalled([BARTEK]);
    expect(t.verdict).toBeNull();
    t.pass(RANKED_LOADING_ALLOWANCE_MS);
    expect(t.verdict).toBeNull();
    expect(t.judge.claimWin(ANIA)).toBeNull();
    expect(t.verdict).toEqual(verdict({ winner: ANIA, reason: 'absent' }));
  });

  it('leaves open who left whom while the other one is gone', () => {
    const alone = () => {
      const t = new Table().waits(ANIA, null).waits(BARTEK, 'gone');
      t.judge.leave(ANIA);
      expect(t.verdict).toBeNull();
      return t;
    };
    expect(alone().pass(RANKED_AWAY_ALLOWANCE_MS).verdict).toEqual(
      verdict({ winner: ANIA, reason: 'absent' }),
    );
    const back = alone().waits(BARTEK, 'loading').pass(SECOND_MS);
    expect(back.verdict).toBeNull();
    expect(back.waits(BARTEK, null).verdict).toEqual(verdict({ winner: BARTEK, reason: 'left' }));
    // The load of one who gave up ends nothing, however long it would have gone on.
    const gaveUp = new Table().pass(RANKED_LOADING_ALLOWANCE_MS - SECOND_MS).waits(BARTEK, 'gone');
    gaveUp.judge.resign(ANIA);
    gaveUp.pass(2 * SECOND_MS).judge.stalled([ANIA]);
    expect(gaveUp.verdict).toBeNull();
    expect(gaveUp.waits(BARTEK, null).verdict).toEqual(verdict({ winner: BARTEK, reason: 'resigned' }));
  });

  it('is nobody’s when both vanish together from the loading', () => {
    const t = new Table().waits(ANIA, 'gone').waits(BARTEK, 'gone').pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ reason: 'absent' }));
  });

  it('ends without a result when a first load stands still, unless the other one is out of time', () => {
    const t = new Table().waits(ANIA, null);
    t.judge.stalled([BARTEK]);
    expect(t.verdict).toEqual(verdict({ reason: 'aborted' }));
    const deserted = new Table().waits(ANIA, 'gone').pass(RANKED_AWAY_ALLOWANCE_MS);
    deserted.judge.stalled([BARTEK]);
    expect(deserted.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('has no end in the worlds yet', () => {
    const t = new Table().waits(ANIA, null).waits(BARTEK, null);
    expect(t.judge.report(ANIA, { tick: 0, hash: HASH, winner: ANIA, by: 'map' })).toBe('gameNotStarted');
  });

  it('ends without a word against either when their fresh worlds are not the same', () => {
    const t = new Table();
    t.judge.builtApart();
    expect(t.verdict).toEqual(verdict({ reason: 'aborted' }));
  });

  it('holds the time of the first load against nobody', () => {
    const t = new Table().waits(ANIA, null).pass(RANKED_LOADING_ALLOWANCE_MS - SECOND_MS);
    t.waits(BARTEK, null).pass(RANKED_COUNTDOWN_MS).waits(BARTEK, 'loading');
    expect(t.lastAbsence(BARTEK)?.allowanceMs).toBe(RANKED_LOADING_ALLOWANCE_MS);
  });
});

describe('a pause', () => {
  it('lasts until either player ends it, and the clock runs on after a countdown', () => {
    const t = underWay();
    expect(t.judge.pause(ANIA)).toBeNull();
    t.pass(2 * RANKED_AUTO_CLAIM_MS);
    expect(t.verdict).toBeNull();
    expect(t.judge.clockRuns).toBe(false);
    expect(t.judge.resume(BARTEK)).toBeNull();
    t.pass(RANKED_COUNTDOWN_MS);
    expect(t.heard.at(-1)).toEqual({ kind: 'countdown', ms: RANKED_COUNTDOWN_MS, cause: 'resume' });
    expect(t.judge.clockRuns).toBe(false);
    t.pass(POLL_MS);
    expect(t.judge.clockRuns).toBe(true);
  });

  it('can stop the countdown after the last one, and is refused once a player has called all of theirs', () => {
    const t = underWay();
    for (let called = 0; called < RANKED_PAUSES; called++) {
      expect(t.judge.pause(ANIA)).toBeNull();
      t.judge.resume(ANIA);
      t.pass(SECOND_MS);
    }
    // One before the start, and a whole one after each pause.
    expect(t.countdowns).toBe(1 + RANKED_PAUSES);
    expect(t.judge.pause(ANIA)).toBe('pausesSpent');
    expect(t.judge.pausesLeft(ANIA)).toBe(0);
    expect(t.judge.pause(BARTEK)).toBeNull();
  });

  it('is refused before the start and to the player the match waits for', () => {
    expect(new Table().judge.pause(ANIA)).toBe('gameNotStarted');
    const t = underWay().waits(ANIA, 'slow');
    expect(t.judge.pause(ANIA)).toBe('gamePaused');
    expect(t.judge.pause(BARTEK)).toBeNull();
  });

  it('stops the time of a player who drops during it, until somebody ends it', () => {
    const t = underWay();
    t.judge.pause(ANIA);
    t.waits(ANIA, 'gone').pass(2 * RANKED_AWAY_ALLOWANCE_MS);
    expect(t.judge.claimWin(BARTEK)).toBe('winNotOffered');
    t.judge.resume(BARTEK);
    t.pass(RANKED_AWAY_ALLOWANCE_MS + POLL_MS);
    expect(t.judge.claimWin(BARTEK)).toBeNull();
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });
});

describe('an absent player', () => {
  it('spends one allowance on every way of being away, kept across returns', () => {
    const t = underWay()
      .waits(ANIA, 'silent')
      .pass(RANKED_AWAY_ALLOWANCE_MS / 2);
    t.waits(ANIA, null)
      .waits(ANIA, 'slow')
      .pass(RANKED_AWAY_ALLOWANCE_MS / 2 - POLL_MS);
    expect(t.lastAbsence(ANIA)?.claimable).toBe(false);
    t.pass(POLL_MS);
    expect(t.lastAbsence(ANIA)).toEqual({
      kind: 'absence',
      seat: ANIA,
      allowanceMs: 0,
      claimable: true,
      autoClaimMs: RANKED_AUTO_CLAIM_MS,
    });
  });

  it('gets a tenth of the time the clock runs back', () => {
    const t = underWay()
      .waits(ANIA, 'gone')
      .pass(RANKED_AWAY_ALLOWANCE_MS / 2);
    t.waits(ANIA, null)
      .pass(RANKED_COUNTDOWN_MS + 100 * SECOND_MS)
      .waits(ANIA, 'gone');
    expect(t.lastAbsence(ANIA)?.allowanceMs).toBeCloseTo(RANKED_AWAY_ALLOWANCE_MS / 2 + 10 * SECOND_MS, -1);
  });

  it('loads a world on return in an allowance of its own', () => {
    const t = underWay()
      .waits(ANIA, 'gone')
      .pass(RANKED_AWAY_ALLOWANCE_MS - SECOND_MS);
    t.waits(ANIA, 'loading').pass(RANKED_LOADING_ALLOWANCE_MS - POLL_MS);
    expect(t.judge.awayLeftMs(ANIA)).toBe(SECOND_MS);
    expect(t.judge.claimWin(BARTEK)).toBe('winNotOffered');
    t.pass(POLL_MS);
    expect(t.judge.claimWin(BARTEK)).toBeNull();
  });

  it('is counted back in, unless the match waited no longer than a blink or for a slow computer', () => {
    const t = underWay().waits(ANIA, 'gone').pass(SECOND_MS).waits(ANIA, null);
    t.waits(ANIA, 'slow')
      .pass(2 * SECOND_MS)
      .waits(ANIA, null);
    expect(t.judge.clockRuns).toBe(true);
    const counted = t.countdowns;
    t.waits(ANIA, 'gone').pass(SECOND_MS).waits(ANIA, 'loading').pass(SECOND_MS).waits(ANIA, null);
    expect(t.heard.at(-1)).toEqual({ kind: 'countdown', ms: RANKED_COUNTDOWN_MS, cause: 'resume' });
    expect(t.countdowns).toBe(counted + 1);
    t.pass(RANKED_COUNTDOWN_MS - POLL_MS);
    expect(t.judge.clockRuns).toBe(false);
    t.pass(POLL_MS);
    expect(t.judge.clockRuns).toBe(true);
  });

  it('pays for the countdown after a return, and gets none once it has nothing left to pay with', () => {
    const t = underWay()
      .waits(ANIA, 'loading')
      .pass(RANKED_LOADING_ALLOWANCE_MS - 2 * SECOND_MS);
    t.waits(ANIA, null);
    expect(t.heard.at(-1)).toMatchObject({ kind: 'countdown', ms: 2 * SECOND_MS });
    t.pass(2 * SECOND_MS);
    expect(t.judge.clockRuns).toBe(true);
    t.waits(ANIA, 'gone')
      .pass(2 * SECOND_MS)
      .waits(ANIA, null);
    expect(t.judge.clockRuns).toBe(true);
  });

  it('takes the offered win away by coming back', () => {
    const t = underWay()
      .waits(ANIA, 'slow')
      .pass(RANKED_AWAY_ALLOWANCE_MS + SECOND_MS)
      .waits(ANIA, null);
    expect(t.judge.claimWin(BARTEK)).toBe('winNotOffered');
    expect(t.judge.clockRuns).toBe(true);
  });

  it('loses by itself when the offer stays unanswered', () => {
    const t = underWay()
      .waits(ANIA, 'gone')
      .pass(RANKED_AWAY_ALLOWANCE_MS + RANKED_AUTO_CLAIM_MS - POLL_MS);
    expect(t.verdict).toBeNull();
    t.pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('is waited for without a limit by an opponent who chose to, who may still claim', () => {
    const t = underWay().waits(ANIA, 'gone');
    expect(t.judge.keepWaiting(BARTEK)).toBe('winNotOffered');
    t.pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(t.judge.keepWaiting(BARTEK)).toBeNull();
    t.pass(2 * RANKED_AUTO_CLAIM_MS);
    expect(t.lastAbsence(ANIA)).toMatchObject({ claimable: true, autoClaimMs: null });
    expect(t.verdict).toBeNull();
    expect(t.judge.claimWin(BARTEK)).toBeNull();
  });

  it('cannot put the win off by coming back again and again', () => {
    const t = underWay().waits(ANIA, 'gone').pass(RANKED_AWAY_ALLOWANCE_MS);
    for (let asked = 0; asked < 2 * RANKED_AUTO_CLAIM_MS && t.verdict === null; asked += SECOND_MS)
      t.waits(ANIA, 'gone').pass(SECOND_MS).waits(ANIA, null).pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('is one, too, while the clock crawls for its computer, and gets nothing back meanwhile', () => {
    const t = underWay()
      .crawls(ANIA, true)
      .pass(RANKED_AWAY_ALLOWANCE_MS - SECOND_MS);
    expect(t.judge.clockRuns).toBe(true);
    expect(t.judge.awayLeftMs(ANIA)).toBe(SECOND_MS);
    expect(t.judge.claimWin(BARTEK)).toBe('winNotOffered');
    t.pass(SECOND_MS);
    expect(t.lastAbsence(ANIA)).toMatchObject({ claimable: true });
    expect(t.judge.claimWin(BARTEK)).toBeNull();
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('that only slows the clock is there: nobody pays while it stands, and leaving loses to it', () => {
    const t = underWay().crawls(ANIA, true);
    t.judge.pause(BARTEK);
    t.pass(SECOND_MS).judge.resume(BARTEK);
    t.pass(RANKED_COUNTDOWN_MS);
    expect(t.judge.awayLeftMs(ANIA)).toBe(RANKED_AWAY_ALLOWANCE_MS);
    t.waits(BARTEK, 'gone').pass(SECOND_MS);
    expect(t.judge.awayLeftMs(ANIA)).toBe(RANKED_AWAY_ALLOWANCE_MS);
    t.judge.leave(BARTEK);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, reason: 'left' }));
  });

  it('is not charged for a gap in which the relay itself did not run', () => {
    const t = underWay().waits(ANIA, 'silent').waits(BARTEK, 'silent').sleep(RANKED_AUTO_CLAIM_MS);
    expect(t.verdict).toBeNull();
    t.waits(ANIA, null).waits(BARTEK, null);
    expect(t.judge.clockRuns).toBe(true);
  });
});

describe('giving up', () => {
  it('loses, by leaving and by resigning', () => {
    const left = underWay();
    left.judge.leave(ANIA);
    expect(left.verdict).toEqual(verdict({ winner: BARTEK, reason: 'left' }));
    const resigned = underWay();
    expect(resigned.judge.resign(BARTEK)).toBeNull();
    expect(resigned.verdict).toEqual(verdict({ winner: ANIA, reason: 'resigned' }));
    expect(resigned.judge.resign(ANIA)).toBe('matchDecided');
  });

  it('while the opponent is away wins when the opponent does not return in time', () => {
    const t = underWay().waits(ANIA, 'gone').pass(SECOND_MS);
    t.judge.leave(BARTEK);
    t.pass(RANKED_AWAY_ALLOWANCE_MS - SECOND_MS - POLL_MS);
    expect(t.verdict).toBeNull();
    t.pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('while the opponent is away makes only the opponent run out of time', () => {
    const t = underWay().waits(ANIA, 'loading');
    t.judge.resign(BARTEK);
    t.waits(BARTEK, 'gone').pass(RANKED_LOADING_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('while the opponent is away loses when the opponent returns in time', () => {
    const t = underWay().waits(ANIA, 'gone');
    t.judge.leave(BARTEK);
    t.waits(ANIA, 'loading').pass(SECOND_MS);
    expect(t.verdict).toBeNull();
    t.waits(ANIA, null);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, reason: 'left' }));
  });

  it('wins at once once the win could have been claimed', () => {
    const t = underWay().waits(ANIA, 'gone').pass(RANKED_AWAY_ALLOWANCE_MS);
    t.judge.resign(BARTEK);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('ends a pause nobody else could end, and leaves the other one none to call', () => {
    const t = underWay();
    t.judge.pause(ANIA);
    t.waits(ANIA, 'gone');
    t.judge.leave(BARTEK);
    expect(t.judge.pausedBy).toBeNull();
    // Between the return and the next poll.
    expect(t.judge.pause(ANIA)).not.toBeNull();
    t.pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it.each(['resign', 'leave'] as const)('loses in a pause and in the countdown after it, by a %s', (how) => {
    const paused = underWay();
    paused.judge.pause(BARTEK);
    const counting = underWay();
    counting.judge.pause(BARTEK);
    counting.judge.resume(ANIA);
    counting.pass(SECOND_MS);
    for (const t of [paused, counting]) {
      t.judge[how](ANIA);
      expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: how === 'leave' ? 'left' : 'resigned' }));
    }
  });

  it('loses while the clock crawls for the opponent, and wins with a report the opponent has to answer', () => {
    const lost = underWay().crawls(BARTEK, true);
    lost.judge.leave(ANIA);
    expect(lost.verdict).toEqual(verdict({ winner: BARTEK, reason: 'left' }));
    const won = underWay().crawls(BARTEK, true).reports(ANIA, ANIA);
    won.judge.leave(ANIA);
    expect([won.verdict, won.judge.clockRuns]).toEqual([null, true]);
    won.ran(BARTEK, END_TICK).pass(LONE_REPORT_MS);
    expect(won.verdict).toEqual(
      verdict({ winner: ANIA, result: { tick: END_TICK, hash: HASH }, review: true }),
    );
  });

  it('goes against whoever gives up last when both do', () => {
    const t = underWay().waits(ANIA, 'loading');
    t.judge.leave(BARTEK);
    t.judge.leave(ANIA);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'left' }));
  });
});

describe('two absent players', () => {
  it('decide it by whose allowance runs out first', () => {
    const t = underWay()
      .waits(ANIA, 'gone')
      .pass(RANKED_LOST_TOGETHER_MS + POLL_MS)
      .waits(BARTEK, 'gone');
    t.pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
    // Also when both run out between two polls.
    const close = underWay()
      .waits(BARTEK, 'slow')
      .pass(POLL_MS / 5)
      .waits(ANIA, 'gone')
      .pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(close.verdict).toEqual(verdict({ winner: ANIA, reason: 'absent' }));
  });

  it('end it without a result when they vanished together and neither came back', () => {
    const t = underWay().waits(ANIA, 'silent').pass(RANKED_LOST_TOGETHER_MS).waits(BARTEK, 'gone');
    t.waits(ANIA, 'gone').pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ reason: 'absent' }));
    const oneBack = underWay().waits(ANIA, 'gone').waits(BARTEK, 'gone').waits(BARTEK, 'loading');
    oneBack.pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(oneBack.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('leave the win to the one who chose to wait and then dropped too', () => {
    const t = underWay().waits(ANIA, 'gone').pass(RANKED_AWAY_ALLOWANCE_MS);
    t.judge.keepWaiting(BARTEK);
    t.waits(BARTEK, 'silent').pass(RANKED_AWAY_ALLOWANCE_MS - POLL_MS);
    expect(t.verdict).toBeNull();
    t.pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });
});

describe('the end the worlds reach', () => {
  const result = { tick: END_TICK, hash: HASH };

  it('counts once both report the same, a match nobody won included', () => {
    const t = underWay().reports(ANIA, BARTEK);
    expect(t.verdict).toBeNull();
    t.reports(BARTEK, BARTEK);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, result }));
    expect(underWay().reports(ANIA, null).reports(BARTEK, null).verdict).toEqual(verdict({ result }));
  });

  it('names a defeat in the worlds as one', () => {
    const t = underWay().reports(ANIA, ANIA, 'defeat').reports(BARTEK, ANIA, 'defeat');
    expect(t.verdict).toEqual(verdict({ winner: ANIA, reason: 'defeat', result }));
  });

  it('is left to a re-run when the reports name different winners', () => {
    const t = underWay().reports(BARTEK, BARTEK).reports(ANIA, ANIA);
    expect(t.verdict).toEqual(verdict({ reason: 'review', review: true }));
  });

  it('keeps the winner both name, whatever else they say differently', () => {
    const t = underWay().reports(BARTEK, ANIA, 'defeat').reports(ANIA, ANIA);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, review: true }));
  });

  it('stands on one report when the other world got there and says nothing', () => {
    const t = underWay()
      .reports(ANIA, ANIA)
      .pass(2 * LONE_REPORT_MS);
    expect(t.verdict).toBeNull();
    t.ran(BARTEK, END_TICK).pass(LONE_REPORT_MS - POLL_MS);
    expect(t.verdict).toBeNull();
    t.pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, result, review: true }));
    expect(t.faults).toEqual([{ kind: 'fault', seat: BARTEK, what: 'reportWithheld', of: END_TICK }]);
    // Naming the other the winner is no lie worth telling.
    const others = underWay().reports(ANIA, BARTEK).ran(BARTEK, END_TICK).pass(LONE_REPORT_MS);
    expect(others.verdict).toEqual(verdict({ winner: BARTEK, result }));
  });

  it('gives a lone report no time of its own while the clock stands', () => {
    const t = underWay().ran(BARTEK, END_TICK).waits(BARTEK, 'loading').reports(ANIA, ANIA);
    t.pass(2 * LONE_REPORT_MS);
    expect(t.verdict).toBeNull();
    t.waits(BARTEK, null).pass(RANKED_COUNTDOWN_MS + POLL_MS);
    expect([t.verdict, t.judge.clockRuns]).toEqual([null, true]);
  });

  it('cannot be put off with a pause: a report ends one, and none is called while it stands', () => {
    const t = underWay().ran(BARTEK, END_TICK);
    t.judge.pause(BARTEK);
    t.reports(ANIA, ANIA);
    expect(t.judge.pausedBy).toBeNull();
    expect(t.judge.pause(BARTEK)).toBe('matchDecided');
    expect(t.judge.pausesLeft(BARTEK)).toBe(RANKED_PAUSES - 1);
    t.pass(RANKED_COUNTDOWN_MS + LONE_REPORT_MS + POLL_MS);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, result, review: true }));
    // A report the other world went past stops nobody.
    const lie = underWay()
      .reports(ANIA, ANIA)
      .ran(BARTEK, END_TICK + 1);
    expect(lie.judge.pause(BARTEK)).toBeNull();
  });

  it('leaves an absent opponent its whole allowance, then stands or falls with who won', () => {
    const absent = (winner: number) =>
      underWay()
        .ran(BARTEK, END_TICK)
        .reports(ANIA, winner)
        .waits(BARTEK, 'gone')
        .pass(RANKED_AWAY_ALLOWANCE_MS - POLL_MS);
    const own = absent(ANIA);
    expect(own.verdict).toBeNull();
    own.pass(POLL_MS);
    expect(own.verdict).toEqual(verdict({ winner: ANIA, reason: 'absent' }));
    expect(absent(BARTEK).pass(POLL_MS).verdict).toEqual(verdict({ winner: BARTEK, result }));
    // A reporter who went away as well has only its word.
    const bothAway = absent(ANIA).waits(ANIA, 'gone').pass(POLL_MS);
    expect(bothAway.verdict).toEqual(verdict({ winner: ANIA, result, review: true }));
  });

  it('is dropped when a world runs on past it, and the match goes on', () => {
    const t = underWay()
      .reports(ANIA, ANIA)
      .ran(BARTEK, END_TICK + 1)
      .ran(ANIA, END_TICK + 1)
      .pass(2 * LONE_REPORT_MS);
    expect([t.verdict, t.judge.clockRuns]).toEqual([null, true]);
    expect(t.faults).toEqual([{ kind: 'fault', seat: ANIA, what: 'reportRefuted', of: END_TICK }]);
    t.judge.resign(BARTEK);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, reason: 'resigned', review: true }));
  });

  it('is left to a re-run when the reporter stays at it against the other world', () => {
    // An honest world stops at the end; only a lie can acknowledge more.
    const t = underWay()
      .reports(ANIA, ANIA)
      .ran(BARTEK, END_TICK + 1)
      .pass(LONE_REPORT_MS - POLL_MS);
    expect(t.verdict).toBeNull();
    t.pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ reason: 'review', review: true }));
    const gaveUp = underWay().reports(ANIA, ANIA);
    gaveUp.judge.leave(ANIA);
    expect(gaveUp.judge.clockRuns).toBe(true);
    gaveUp.ran(BARTEK, END_TICK + 1);
    expect(gaveUp.verdict).toEqual(verdict({ winner: BARTEK, reason: 'left', review: true }));
  });

  it('is no catching up for a player who returns to an end the other world went past', () => {
    const t = underWay()
      .reports(ANIA, BARTEK)
      .ran(BARTEK, END_TICK + 1);
    t.waits(ANIA, 'gone').pass(SECOND_MS).waits(ANIA, 'loading').pass(LONE_REPORT_MS);
    expect(t.verdict).toEqual(verdict({ reason: 'review', review: true }));
  });

  it('is not lost by leaving right after it', () => {
    const t = underWay().reports(ANIA, ANIA);
    t.judge.leave(ANIA);
    t.reports(BARTEK, ANIA);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, result }));
  });

  it('is accepted at once by an opponent who gives up after it was reported', () => {
    const t = underWay().reports(ANIA, ANIA);
    t.judge.leave(BARTEK);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, result }));
    const bothLeft = underWay().reports(ANIA, ANIA);
    bothLeft.judge.leave(ANIA);
    bothLeft.judge.leave(BARTEK);
    expect(bothLeft.verdict).toEqual(verdict({ winner: ANIA, result }));
  });

  it('keeps the first word of each player', () => {
    const t = underWay().reports(ANIA, BARTEK);
    expect(t.judge.report(ANIA, { ...result, winner: ANIA, by: 'map' })).toBe('resultAlreadyReported');
    expect(t.judge.report(ANIA, { ...result, winner: BARTEK, by: 'map' })).toBeNull();
  });
});

describe('a match the relay cannot vouch for', () => {
  it('waits for a re-run once the worlds differed, with the winner a lone report names', () => {
    const agreed = underWay().diverges(BARTEK).isGivenCopy(BARTEK);
    agreed.reports(ANIA, ANIA).reports(BARTEK, ANIA);
    expect(agreed.verdict).toMatchObject({ winner: ANIA, reason: 'map', review: true });
    const alone = underWay().diverges(BARTEK).isGivenCopy(BARTEK).reports(ANIA, BARTEK).pass(LONE_REPORT_MS);
    expect(alone.verdict).toEqual(
      verdict({ winner: BARTEK, result: { tick: END_TICK, hash: HASH }, review: true }),
    );
  });

  it('waits for a re-run once a player went on in a world from the other', () => {
    const t = underWay().isGivenCopy(ANIA);
    const copy = { kind: 'copy', from: BARTEK, to: ANIA, of: END_TICK };
    expect(t.judge.takeRecords()).toEqual([{ ...copy, state: 'sent' }]);
    t.judge.stands(ANIA, END_TICK, FINGERPRINT);
    t.ran(ANIA, END_TICK + 1).ran(ANIA, END_TICK + 2);
    expect(t.judge.takeRecords()).toEqual([{ ...copy, state: 'run', fingerprint: FINGERPRINT }]);
    t.judge.resign(ANIA);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'resigned', review: true }));
  });

  it('takes no word on an older world for one on the copy', () => {
    const t = underWay().isGivenCopy(ANIA);
    t.judge.takeRecords();
    t.judge.stands(ANIA, END_TICK - 1, FINGERPRINT);
    const run = { kind: 'copy', from: BARTEK, to: ANIA, of: END_TICK, state: 'run' };
    expect(t.judge.takeRecords()).toEqual([run]);
  });

  it('names the player whose replacement world never came the winner', () => {
    const t = underWay().diverges(BARTEK).pass(RANKED_LOADING_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'review', review: true }));
    expect(t.faults).toEqual([{ kind: 'fault', seat: ANIA, what: 'worldWithheld', of: END_TICK }]);
    // Nor does leaving count as leaving an empty table.
    const left = underWay().diverges(BARTEK);
    left.judge.leave(ANIA);
    expect(left.verdict).toEqual(verdict({ winner: BARTEK, reason: 'left', review: true }));
  });

  it('names nobody when the worlds kept differing though every copy came', () => {
    const t = underWay();
    for (let copies = 0; copies < RANKED_LOADING_ALLOWANCE_MS / SECOND_MS && t.verdict === null; copies++) {
      t.diverges(BARTEK).pass(WORLD_OWED_MS / 2);
      if (t.verdict === null) t.isGivenCopy(BARTEK).ran(BARTEK, END_TICK + 1);
    }
    expect(t.verdict).toEqual(verdict({ reason: 'review', review: true }));
  });

  it('names nobody when a player never goes on from the copy the other one sent', () => {
    const stuck = () => underWay().diverges(BARTEK).isGivenCopy(BARTEK).waits(BARTEK, 'slow');
    const unused = { kind: 'fault', seat: BARTEK, what: 'worldUnused', of: END_TICK };
    const waited = stuck().pass(RANKED_LOADING_ALLOWANCE_MS);
    expect(waited.verdict).toEqual(verdict({ reason: 'review', review: true }));
    expect(waited.faults).toEqual([unused]);
    // Nor does silence at an end the sender of the copy reports say anything.
    const silent = underWay().diverges(BARTEK).isGivenCopy(BARTEK).reports(ANIA, ANIA).pass(LONE_REPORT_MS);
    expect(silent.verdict).toEqual(verdict({ reason: 'review', review: true }));
    expect(silent.faults).toEqual([unused]);
    const returned = underWay().isGivenCopy(BARTEK).waits(BARTEK, 'loading');
    returned.pass(RANKED_LOADING_ALLOWANCE_MS);
    expect(returned.verdict).toEqual(verdict({ reason: 'review', review: true }));
    expect(returned.faults).toEqual([unused]);
  });

  it('has a player who never goes on from an earlier copy of his own lose', () => {
    const t = underWay();
    t.judge.copyGiven(BARTEK, { from: BARTEK, tick: END_TICK });
    t.waits(BARTEK, 'loading').pass(RANKED_LOADING_ALLOWANCE_MS);
    t.judge.claimWin(ANIA);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, reason: 'absent', review: true }));
  });

  it('names nobody when the relay took a copy and the diverged player says it still waits', () => {
    const t = underWay().diverges(BARTEK).came(BARTEK).pass(RANKED_LOADING_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ reason: 'review', review: true }));
    expect(t.faults).toEqual([]);
  });

  it('charges a diverged player nothing while the one to send the world is away', () => {
    const t = underWay().diverges(BARTEK).waits(ANIA, 'gone').pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(t.judge.keepWaiting(BARTEK)).toBeNull();
    t.pass(RANKED_LOADING_ALLOWANCE_MS).waits(ANIA, null).pass(SECOND_MS);
    expect(t.verdict).toBeNull();
  });
});

describe('a player back in a match whose opponent sends no copy of its world', () => {
  const withheld = { kind: 'fault', seat: ANIA, what: 'worldWithheld', of: END_TICK };

  it('has time of its own for the longer replay, and loses only by the operator’s word', () => {
    const t = underWay().returns(BARTEK);
    expect(t.lastAbsence(BARTEK)?.allowanceMs).toBe(RANKED_LOADING_ALLOWANCE_MS);
    t.pass(COPY_PATIENCE_MS);
    expect(t.lastAbsence(BARTEK)?.allowanceMs).toBe(
      RANKED_LOADING_ALLOWANCE_MS - COPY_PATIENCE_MS + REPLAY_ALLOWANCE_MS,
    );
    t.pass(REPLAY_ALLOWANCE_MS + RANKED_LOADING_ALLOWANCE_MS - COPY_PATIENCE_MS - POLL_MS);
    expect(t.judge.claimWin(ANIA)).toBe('winNotOffered');
    expect(t.faults).toEqual([withheld]);
    t.pass(POLL_MS);
    expect(t.judge.claimWin(ANIA)).toBeNull();
    expect(t.verdict).toEqual(verdict({ winner: ANIA, reason: 'absent', review: true }));
    const gaveUp = underWay().returns(BARTEK).pass(WORLD_OWED_MS);
    gaveUp.judge.resign(BARTEK);
    expect(gaveUp.verdict).toEqual(verdict({ winner: ANIA, reason: 'resigned', review: true }));
  });

  it('that comes back all the same plays on, and what was withheld decides nothing later', () => {
    const t = underWay().returns(BARTEK).pass(WORLD_OWED_MS).came(BARTEK).waits(BARTEK, null);
    expect(t.faults).toEqual([withheld]);
    t.pass(RANKED_COUNTDOWN_MS).judge.resign(BARTEK);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, reason: 'resigned' }));
  });

  it('gets that time once in the match', () => {
    const t = underWay();
    const spent = () => t.returns(BARTEK).pass(COPY_PATIENCE_MS + REPLAY_ALLOWANCE_MS / 2);
    spent().came(BARTEK).waits(BARTEK, null);
    spent();
    expect(t.lastAbsence(BARTEK)?.allowanceMs).toBeLessThan(
      RANKED_LOADING_ALLOWANCE_MS + REPLAY_ALLOWANCE_MS / 2,
    );
  });

  it('has no fault to name in one who sent it in time, or was not there to', () => {
    const late = underWay()
      .returns(BARTEK)
      .pass(WORLD_OWED_MS - POLL_MS)
      .came(BARTEK)
      .pass(WORLD_OWED_MS);
    expect(late.faults).toEqual([]);
    const away = underWay().returns(BARTEK).waits(ANIA, 'silent').pass(RANKED_AWAY_ALLOWANCE_MS);
    expect(away.faults).toEqual([]);
  });
});

describe('a match ended from outside', () => {
  it('has no result, whatever was pending', () => {
    const loading = new Table();
    loading.judge.close();
    expect(loading.verdict).toEqual(verdict({ reason: 'server' }));
    const t = underWay().waits(ANIA, 'gone').pass(RANKED_AWAY_ALLOWANCE_MS);
    t.judge.close();
    expect(t.verdict).toEqual(verdict({ reason: 'server' }));
    const deserted = underWay();
    deserted.judge.pause(ANIA);
    deserted.waits(ANIA, 'gone').waits(BARTEK, 'gone').judge.close();
    expect(deserted.verdict).toEqual(verdict({ reason: 'absent' }));
  });

  it('keeps the verdict it already had', () => {
    const t = underWay();
    t.judge.resign(ANIA);
    t.judge.close();
    t.judge.leave(BARTEK);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'resigned' }));
  });
});
