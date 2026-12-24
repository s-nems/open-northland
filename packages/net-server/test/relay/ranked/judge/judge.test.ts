import { type DuelEnd, RANKED_PAUSES, type WaitReason } from '@open-northland/net-protocol';
import { describe, expect, it } from 'vitest';
import {
  type AbsenceNotice,
  Judge,
  type JudgeNotice,
  type Standing,
  type Verdict,
} from '../../../../src/relay/ranked/judge/judge.js';
import {
  AUTO_CLAIM_MS,
  AWAY_ALLOWANCE_MS,
  COUNTDOWN_MS,
  EARLY_EXIT_MS,
  LOADING_ALLOWANCE_MS,
  LONE_REPORT_MS,
  LOST_TOGETHER_MS,
} from '../../../../src/relay/ranked/judge/limits.js';

/** Two seats of a map, neither its first. */
const ANIA = 2;
const BARTEK = 5;
const POLL_MS = 500;
const SECOND_MS = 1000;
const END_TICK = 900;
const HASH = '1234abcd';

/** A match whose players the test moves, on a clock of its own. */
class Table {
  readonly judge = new Judge([ANIA, BARTEK]);
  readonly heard: JudgeNotice[] = [];
  private readonly standings = new Map<number, Standing>([
    [ANIA, { waitedFor: 'loading', ackedTick: 0 }],
    [BARTEK, { waitedFor: 'loading', ackedTick: 0 }],
  ]);
  private now = 0;

  constructor() {
    this.poll();
  }

  /** What the clock waits for the player for from now on; null once it does not. */
  waits(seat: number, waitedFor: WaitReason | null): this {
    this.standings.set(seat, { ackedTick: this.standings.get(seat)?.ackedTick ?? 0, waitedFor });
    this.poll();
    return this;
  }

  /** The player's world has run `tick`. */
  ran(seat: number, tick: number): this {
    this.standings.set(seat, { waitedFor: this.standings.get(seat)?.waitedFor ?? null, ackedTick: tick });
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
function started(): Table {
  return new Table().waits(ANIA, null).waits(BARTEK, null).pass(COUNTDOWN_MS);
}

/** A match past the minutes in which giving up ends it without a result. */
function underWay(): Table {
  return started().pass(EARLY_EXIT_MS);
}

function verdict(expected: Partial<Verdict>): Verdict {
  return { winner: null, reason: 'map', result: null, review: false, exit: null, ...expected };
}

describe('the start of a ranked match', () => {
  it('counts down once both have loaded, and only then lets the clock run', () => {
    const t = new Table().waits(ANIA, null).pass(SECOND_MS);
    expect(t.heard).toEqual([]);
    t.waits(BARTEK, null);
    expect(t.heard).toEqual([{ kind: 'countdown', ms: COUNTDOWN_MS, cause: 'start' }]);
    t.pass(COUNTDOWN_MS - POLL_MS);
    expect(t.judge.clockRuns).toBe(false);
    expect(t.judge.takesOrders).toBe(false);
    t.pass(POLL_MS);
    expect(t.judge.clockRuns).toBe(true);
    expect(t.judge.takesOrders).toBe(true);
  });

  it('stops the countdown for a player who drops out of it, and begins it again on the return', () => {
    const t = new Table()
      .waits(ANIA, null)
      .waits(BARTEK, null)
      .pass(COUNTDOWN_MS - POLL_MS);
    t.waits(ANIA, 'gone').pass(COUNTDOWN_MS).waits(ANIA, null);
    expect(t.countdowns).toBe(2);
    t.pass(COUNTDOWN_MS - POLL_MS);
    expect(t.judge.clockRuns).toBe(false);
    t.pass(POLL_MS);
    expect(t.judge.clockRuns).toBe(true);
  });

  it('ends without a result when a world keeps loading', () => {
    // One that keeps the machine from answering is still a load.
    const t = new Table()
      .waits(ANIA, null)
      .waits(BARTEK, 'silent')
      .pass(LOADING_ALLOWANCE_MS - POLL_MS);
    expect(t.verdict).toBeNull();
    t.pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ reason: 'aborted', exit: BARTEK }));
    const both = new Table().pass(LOADING_ALLOWANCE_MS);
    expect(both.verdict).toEqual(verdict({ reason: 'aborted' }));
  });

  it('ends without a result when a player leaves during the loading, and names who walked out', () => {
    const t = new Table().waits(ANIA, null);
    t.judge.leave(ANIA);
    expect(t.verdict).toEqual(verdict({ reason: 'aborted', exit: ANIA }));
    const deserted = new Table().waits(ANIA, null).waits(BARTEK, 'gone');
    deserted.judge.leave(ANIA);
    expect(deserted.verdict).toEqual(verdict({ reason: 'aborted', exit: BARTEK }));
  });

  it('holds the time of the first load against nobody', () => {
    const t = new Table().waits(ANIA, null).pass(LOADING_ALLOWANCE_MS - SECOND_MS);
    t.waits(BARTEK, null)
      .pass(COUNTDOWN_MS + EARLY_EXIT_MS)
      .waits(BARTEK, 'loading');
    expect(t.lastAbsence(BARTEK)?.allowanceMs).toBe(LOADING_ALLOWANCE_MS);
  });
});

describe('a pause', () => {
  it('lasts until either player ends it, and the clock runs on after a countdown', () => {
    const t = underWay();
    expect(t.judge.pause(ANIA)).toBeNull();
    t.pass(2 * AUTO_CLAIM_MS);
    expect(t.verdict).toBeNull();
    expect(t.judge.takesOrders).toBe(false);
    expect(t.judge.resume()).toBeNull();
    t.pass(COUNTDOWN_MS);
    expect(t.heard.at(-1)).toEqual({ kind: 'countdown', ms: COUNTDOWN_MS, cause: 'resume' });
    expect(t.judge.takesOrders).toBe(false);
    t.pass(POLL_MS);
    expect(t.judge.clockRuns).toBe(true);
  });

  it('can stop the countdown after the last one, and is refused once a player has called all of theirs', () => {
    const t = underWay();
    for (let called = 0; called < RANKED_PAUSES; called++) {
      expect(t.judge.pause(ANIA)).toBeNull();
      t.judge.resume();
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
    t.waits(ANIA, 'gone').pass(2 * AWAY_ALLOWANCE_MS);
    expect(t.judge.claimWin(BARTEK)).toBe('winNotOffered');
    t.judge.resume();
    t.pass(AWAY_ALLOWANCE_MS + POLL_MS);
    expect(t.judge.claimWin(BARTEK)).toBeNull();
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });
});

describe('an absent player', () => {
  it('spends one allowance on every way of being away, kept across returns', () => {
    const t = underWay()
      .waits(ANIA, 'silent')
      .pass(AWAY_ALLOWANCE_MS / 2);
    t.waits(ANIA, null)
      .waits(ANIA, 'slow')
      .pass(AWAY_ALLOWANCE_MS / 2 - POLL_MS);
    expect(t.lastAbsence(ANIA)?.claimable).toBe(false);
    t.pass(POLL_MS);
    expect(t.lastAbsence(ANIA)).toEqual({
      kind: 'absence',
      seat: ANIA,
      allowanceMs: 0,
      claimable: true,
      autoClaimMs: AUTO_CLAIM_MS,
      early: false,
    });
  });

  it('gets a tenth of the time the clock runs back', () => {
    const t = underWay()
      .waits(ANIA, 'gone')
      .pass(AWAY_ALLOWANCE_MS / 2);
    t.waits(ANIA, null)
      .pass(100 * SECOND_MS)
      .waits(ANIA, 'gone');
    expect(t.lastAbsence(ANIA)?.allowanceMs).toBeCloseTo(AWAY_ALLOWANCE_MS / 2 + 10 * SECOND_MS, -1);
  });

  it('loads a world on return in an allowance of its own', () => {
    const t = underWay()
      .waits(ANIA, 'gone')
      .pass(AWAY_ALLOWANCE_MS - SECOND_MS);
    t.waits(ANIA, 'loading').pass(LOADING_ALLOWANCE_MS - POLL_MS);
    expect(t.judge.awayLeftMs(ANIA)).toBe(SECOND_MS);
    expect(t.judge.claimWin(BARTEK)).toBe('winNotOffered');
    t.pass(POLL_MS);
    expect(t.judge.claimWin(BARTEK)).toBeNull();
  });

  it('takes the offered win away by coming back', () => {
    const t = underWay()
      .waits(ANIA, 'slow')
      .pass(AWAY_ALLOWANCE_MS + SECOND_MS)
      .waits(ANIA, null);
    expect(t.judge.claimWin(BARTEK)).toBe('winNotOffered');
    expect(t.judge.clockRuns).toBe(true);
  });

  it('loses by itself when the offer stays unanswered', () => {
    const t = underWay()
      .waits(ANIA, 'gone')
      .pass(AWAY_ALLOWANCE_MS + AUTO_CLAIM_MS - POLL_MS);
    expect(t.verdict).toBeNull();
    t.pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('is waited for without a limit by an opponent who chose to, who may still claim', () => {
    const t = underWay().waits(ANIA, 'gone');
    expect(t.judge.keepWaiting(BARTEK)).toBe('winNotOffered');
    t.pass(AWAY_ALLOWANCE_MS);
    expect(t.judge.keepWaiting(BARTEK)).toBeNull();
    t.pass(2 * AUTO_CLAIM_MS);
    expect(t.lastAbsence(ANIA)).toMatchObject({ claimable: true, autoClaimMs: null });
    expect(t.verdict).toBeNull();
    expect(t.judge.claimWin(BARTEK)).toBeNull();
  });

  it('is not charged for a gap in which the relay itself did not run', () => {
    const t = underWay().waits(ANIA, 'silent').waits(BARTEK, 'silent').sleep(AUTO_CLAIM_MS);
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

  it('ends the first minutes without a result, whoever leaves, resigns or stays away', () => {
    const left = started().pass(EARLY_EXIT_MS - POLL_MS);
    expect(left.judge.earlyExitMs).toBe(POLL_MS);
    left.judge.leave(ANIA);
    expect(left.verdict).toEqual(verdict({ reason: 'aborted', exit: ANIA }));
    // The absence counts from its beginning, and there is no win to claim.
    const away = started()
      .pass(EARLY_EXIT_MS - POLL_MS)
      .waits(ANIA, 'gone')
      .pass(AWAY_ALLOWANCE_MS);
    expect(away.lastAbsence(ANIA)).toMatchObject({ claimable: false, early: true });
    expect(away.verdict).toEqual(verdict({ reason: 'aborted', exit: ANIA }));
  });

  it('while the opponent is away wins when the opponent does not return in time', () => {
    const t = underWay().waits(ANIA, 'gone').pass(SECOND_MS);
    t.judge.leave(BARTEK);
    t.pass(AWAY_ALLOWANCE_MS - SECOND_MS - POLL_MS);
    expect(t.verdict).toBeNull();
    t.pass(POLL_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('while the opponent is away makes only the opponent run out of time', () => {
    const t = underWay().waits(ANIA, 'loading');
    t.judge.resign(BARTEK);
    t.waits(BARTEK, 'gone').pass(LOADING_ALLOWANCE_MS);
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
    const t = underWay().waits(ANIA, 'gone').pass(AWAY_ALLOWANCE_MS);
    t.judge.resign(BARTEK);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('ends a pause nobody else could end', () => {
    const t = underWay();
    t.judge.pause(ANIA);
    t.waits(ANIA, 'gone');
    t.judge.leave(BARTEK);
    t.pass(AWAY_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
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
      .pass(LOST_TOGETHER_MS + POLL_MS)
      .waits(BARTEK, 'gone');
    t.pass(AWAY_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
    // Also when both run out between two polls.
    const close = underWay()
      .waits(BARTEK, 'slow')
      .pass(POLL_MS / 5)
      .waits(ANIA, 'gone')
      .pass(AWAY_ALLOWANCE_MS);
    expect(close.verdict).toEqual(verdict({ winner: ANIA, reason: 'absent' }));
  });

  it('end it without a result when they vanished together and neither came back', () => {
    const t = underWay().waits(ANIA, 'silent').pass(LOST_TOGETHER_MS).waits(BARTEK, 'gone');
    t.waits(ANIA, 'gone').pass(AWAY_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ reason: 'absent' }));
    const oneBack = underWay().waits(ANIA, 'gone').waits(BARTEK, 'gone').waits(BARTEK, 'loading');
    oneBack.pass(AWAY_ALLOWANCE_MS);
    expect(oneBack.verdict).toEqual(verdict({ winner: BARTEK, reason: 'absent' }));
  });

  it('leave the win to the one who chose to wait and then dropped too', () => {
    const t = underWay().waits(ANIA, 'gone').pass(AWAY_ALLOWANCE_MS);
    t.judge.keepWaiting(BARTEK);
    t.waits(BARTEK, 'silent').pass(AWAY_ALLOWANCE_MS - POLL_MS);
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

  it('is left to a re-run when the reports differ', () => {
    for (const other of [underWay().reports(BARTEK, BARTEK), underWay().reports(BARTEK, ANIA, 'defeat')])
      expect(other.reports(ANIA, ANIA).verdict).toEqual(verdict({ reason: 'review', review: true }));
  });

  it('stands on one report once the other player is away, checked when the reporter gains by it', () => {
    const own = underWay()
      .reports(ANIA, ANIA)
      .waits(BARTEK, 'gone')
      .pass(LONE_REPORT_MS - POLL_MS);
    expect(own.verdict).toBeNull();
    own.pass(POLL_MS);
    expect(own.verdict).toEqual(verdict({ winner: ANIA, result, review: true }));
    const others = underWay().reports(ANIA, BARTEK).waits(BARTEK, 'gone').pass(LONE_REPORT_MS);
    expect(others.verdict).toEqual(verdict({ winner: BARTEK, result }));
  });

  it('stands on one report when the other world got there and says nothing', () => {
    const t = underWay()
      .reports(ANIA, ANIA)
      .pass(2 * LONE_REPORT_MS);
    expect(t.verdict).toBeNull();
    t.ran(BARTEK, END_TICK).pass(LONE_REPORT_MS);
    expect(t.verdict).toEqual(verdict({ winner: ANIA, result, review: true }));
  });

  it('is no end when the other world runs on past it', () => {
    const t = underWay()
      .reports(ANIA, ANIA)
      .ran(BARTEK, END_TICK + 1);
    expect(t.verdict).toEqual(verdict({ reason: 'review', review: true }));
    const gaveUp = underWay().reports(ANIA, ANIA);
    gaveUp.judge.leave(ANIA);
    expect(gaveUp.judge.clockRuns).toBe(true);
    gaveUp.ran(BARTEK, END_TICK + 1);
    expect(gaveUp.verdict).toEqual(verdict({ winner: BARTEK, reason: 'left', review: true }));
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
  it('waits for a re-run once the worlds differed, and one of them alone settles nothing', () => {
    const agreed = underWay();
    agreed.judge.diverged(BARTEK);
    agreed.reports(ANIA, ANIA).reports(BARTEK, ANIA);
    expect(agreed.verdict).toMatchObject({ winner: ANIA, reason: 'map', review: true });
    const alone = underWay().reports(ANIA, ANIA);
    alone.judge.diverged(BARTEK);
    alone.waits(BARTEK, 'gone').pass(LONE_REPORT_MS);
    expect(alone.verdict).toEqual(verdict({ reason: 'review', review: true }));
  });

  it('waits for a re-run once a player went on in a world from the other', () => {
    const t = underWay();
    t.judge.restored();
    t.judge.resign(ANIA);
    expect(t.verdict).toEqual(verdict({ winner: BARTEK, reason: 'resigned', review: true }));
  });

  it('gives no win against a player whose replacement world never came', () => {
    const t = underWay().waits(BARTEK, 'resync').pass(LOADING_ALLOWANCE_MS);
    expect(t.verdict).toEqual(verdict({ reason: 'review', review: true }));
    // Nor does leaving count as leaving an empty table.
    const left = underWay().waits(BARTEK, 'resync');
    left.judge.leave(ANIA);
    expect(left.verdict).toEqual(verdict({ winner: BARTEK, reason: 'left' }));
  });

  it('charges a diverged player nothing while the one to send the world is away', () => {
    const t = underWay().waits(BARTEK, 'resync').waits(ANIA, 'gone').pass(AWAY_ALLOWANCE_MS);
    expect(t.judge.keepWaiting(BARTEK)).toBeNull();
    t.pass(LOADING_ALLOWANCE_MS).waits(ANIA, null).pass(SECOND_MS);
    expect(t.verdict).toBeNull();
  });
});

describe('a match ended from outside', () => {
  it('has no result, whatever was pending', () => {
    const loading = new Table();
    loading.judge.close();
    expect(loading.verdict).toEqual(verdict({ reason: 'aborted' }));
    const t = underWay().waits(ANIA, 'gone').pass(AWAY_ALLOWANCE_MS);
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
