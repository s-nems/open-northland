import {
  type DuelEnd,
  RANKED_ALLOWANCE_REFILL,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_LOADING_ALLOWANCE_MS,
  RANKED_PAUSES,
  type WaitReason,
} from '@open-northland/net-protocol';
import type { MatchResult } from '../../game/referee.js';
import { COPY_PATIENCE_MS, REPLAY_ALLOWANCE_MS } from './limits.js';

/** The end of the match as one player's world reached it. */
export type EndReport = MatchResult & DuelEnd;

/** `replay` goes before `loading` where the opponent is to blame that the player has so much to load. */
type AllowanceKind = 'away' | 'loading' | 'replay';

const ALLOWANCE_MS: Readonly<Record<AllowanceKind, number>> = {
  away: RANKED_AWAY_ALLOWANCE_MS,
  loading: RANKED_LOADING_ALLOWANCE_MS,
  replay: REPLAY_ALLOWANCE_MS,
};
const ALLOWANCE_OF: Readonly<Record<WaitReason, 'away' | 'loading'>> = {
  gone: 'away',
  silent: 'away',
  slow: 'away',
  loading: 'loading',
  resync: 'loading',
};

/** One stretch of time in which the match cannot go on as it should for want of a player. */
export interface Absence {
  reason: WaitReason;
  /** The clock runs all the same, at a crawl. */
  crawls: boolean;
  readonly since: number;
  /** When the relay last lost the player, while nothing is heard of it since. */
  lostAt: number | null;
  /** When an allowance ran out, and for what; null while neither has. */
  ranOut: { readonly at: number; readonly reason: WaitReason } | null;
  /** The opponent chose to wait on although the allowance ran out. */
  opponentWaits: boolean;
  /** As in `Standing`. */
  copyDue: number | null;
  /** How long the copy has been due, and for how much of that time the opponent was there to send it. */
  dueMs: number;
  owedMs: number;
  /** The opponent was there for `WORLD_OWED_MS` and sent no copy. */
  letDown: boolean;
}

/** A player's word that the match ended, which nobody has confirmed yet. */
export interface Report {
  readonly end: EndReport;
  /** How long the report has stood while the clock ran and the opponent could have answered it. */
  stoodMs: number;
  /** A world went on past the reported tick. */
  refuted: boolean;
}

/** The copy of a world a player was given, until its own goes on from there. */
export interface GivenCopy {
  readonly from: number;
  readonly tick: number;
  /** The opponent sent it, or it was to end a divergence. A player who never goes on from such a copy may be unable
   *  to. */
  readonly mayBeFalse: boolean;
}

/** One of the two players as the judge sees them. Times are the judge's own. */
export class JudgedPlayer {
  pausesLeft = RANKED_PAUSES;
  absence: Absence | null = null;
  /** Its first world is still on the way, over a link that never broke. The match waits for that at nobody's
   *  cost, and ends without a result when it takes too long. */
  loadsFirst = true;
  /** The last tick the player's world acknowledged. */
  ackedTick = 0;
  report: Report | null = null;
  /** Its world went on past an end it had reported, which no honest world does. */
  tookBack = false;
  copy: GivenCopy | null = null;
  /** The tick its world last differed from the opponent's on, and whether it still needs a copy of the opponent's
   *  world for that. */
  differedOn = 0;
  wantsWorld = false;
  /** How long the opponent has been asked whether to wait on and not answered, over all absences. */
  unansweredMs = 0;
  givenUp: 'resigned' | 'left' | null = null;
  inRoom = true;
  private readonly spentMs: Record<AllowanceKind, number> = { away: 0, loading: 0, replay: 0 };

  constructor(readonly seat: number) {}

  /** The end the player's world reached, as long as nothing speaks against it. */
  get word(): EndReport | null {
    return this.report === null || this.report.refuted ? null : this.report.end;
  }

  /** What is left for the absence to spend; the time away for a player who is not absent. */
  get allowanceMs(): number {
    return this.leftOf(this.allowanceKind) + (this.replaysForWant ? this.leftOf('replay') : 0);
  }

  /** No copy came in time for the player's return, so the player waits longer and has more ticks to run. */
  get replaysForWant(): boolean {
    const { absence } = this;
    return absence?.reason === 'loading' && absence.copyDue !== null && absence.dueMs >= COPY_PATIENCE_MS;
  }

  leftOf(kind: AllowanceKind): number {
    return ALLOWANCE_MS[kind] - this.spentMs[kind];
  }

  get allowanceKind(): 'away' | 'loading' {
    return ALLOWANCE_OF[this.absence?.reason ?? 'gone'];
  }

  /** Spend `absentMs` of absence, from `since` on. */
  spend(absentMs: number, since: number): void {
    const { absence } = this;
    if (absence === null) return;
    const free = this.replaysForWant ? Math.min(absentMs, this.leftOf('replay')) : 0;
    this.spentMs.replay += free;
    if (free === absentMs) return;
    const ms = absentMs - free;
    const from = since + free;
    const left = this.leftOf(this.allowanceKind);
    if (!absence.opponentWaits) this.unansweredMs += absence.ranOut === null ? Math.max(0, ms - left) : ms;
    if (ms >= left) absence.ranOut ??= { at: from + left, reason: absence.reason };
    this.spentMs[this.allowanceKind] += Math.min(ms, left);
  }

  /** The match counts down for `ms` after the player's return. */
  payCountdown(ms: number): void {
    this.spentMs.loading += Math.min(ms, this.leftOf('loading'));
  }

  /** A copy came. The wait past `COPY_PATIENCE_MS` in which the opponent could have sent it moves from the loading
   *  allowance to the replay one. */
  settleWait(): void {
    if (this.absence === null) return;
    const late = Math.min(
      Math.max(0, this.absence.owedMs - COPY_PATIENCE_MS),
      this.leftOf('replay'),
      this.spentMs.loading,
    );
    this.absence.owedMs = 0;
    this.spentMs.loading -= late;
    this.spentMs.replay += late;
  }

  /** The clock ran for `ms`. */
  refill(ms: number): void {
    for (const kind of ['away', 'loading', 'replay'] as const)
      this.spentMs[kind] = Math.max(0, this.spentMs[kind] - ms * RANKED_ALLOWANCE_REFILL);
  }

  /** The first world stands, or is waited for no longer. From here on the player's absences are its own. */
  endFirstLoad(): void {
    if (!this.loadsFirst) return;
    this.loadsFirst = false;
    this.absence = null;
    this.spentMs.loading = 0;
  }
}
