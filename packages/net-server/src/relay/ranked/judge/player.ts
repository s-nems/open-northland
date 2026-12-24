import {
  type DuelEnd,
  RANKED_AWAY_ALLOWANCE_MS,
  RANKED_LOADING_ALLOWANCE_MS,
  RANKED_PAUSES,
  type WaitReason,
} from '@open-northland/net-protocol';
import type { MatchResult } from '../../game/referee.js';
import { ALLOWANCE_REFILL } from './limits.js';

/** The end of the match as one player's world reached it. */
export type EndReport = MatchResult & DuelEnd;

type AllowanceKind = 'away' | 'loading';

const ALLOWANCE_MS: Readonly<Record<AllowanceKind, number>> = {
  away: RANKED_AWAY_ALLOWANCE_MS,
  loading: RANKED_LOADING_ALLOWANCE_MS,
};
const ALLOWANCE_OF: Readonly<Record<WaitReason, AllowanceKind>> = {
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
  /** It began before the clock started or while giving up still ended the match without a result. */
  readonly early: boolean;
  readonly since: number;
  /** When the relay last lost the player, while nothing is heard of it since. */
  lostAt: number | null;
  /** When an allowance ran out, and for what; null while neither has. */
  ranOut: { readonly at: number; readonly reason: WaitReason } | null;
  /** The opponent chose to wait on past that. */
  opponentWaits: boolean;
  /** How long the opponent has owed a copy of its world, up to now without a break. */
  owedMs: number;
}

/** A player's word that the match ended, which nobody has confirmed yet. */
export interface Report {
  readonly end: EndReport;
  /** How long it has stood while the clock ran and the other one could have said something. */
  stoodMs: number;
  /** A world went on past that tick. */
  refuted: boolean;
}

/** The copy of a world a player was given, until its own goes on from there. */
export interface GivenCopy {
  readonly from: number;
  readonly tick: number;
  /** It was to end a divergence, and not asked for by a player who came back without a world. */
  readonly mends: boolean;
}

/** One of the two players as the judge sees them. Times are the judge's own. */
export class JudgedPlayer {
  pausesLeft = RANKED_PAUSES;
  absence: Absence | null = null;
  /** The last tick the player's world acknowledged. */
  ackedTick = 0;
  report: Report | null = null;
  /** Its world went on past an end it had reported, which no honest one does. */
  tookBack = false;
  copy: GivenCopy | null = null;
  /** The tick its world last differed on, and whether it still needs a copy of the other's for that. */
  differedOn = 0;
  wantsWorld = false;
  /** How long the opponent has been asked whether to wait on and not answered, over all absences. */
  unansweredMs = 0;
  /** The player resigned or left; `early` ends the match without a result. */
  givenUp: { readonly how: 'resigned' | 'left'; readonly early: boolean } | null = null;
  inRoom = true;
  private readonly spentMs: Record<AllowanceKind, number> = { away: 0, loading: 0 };

  constructor(readonly seat: number) {}

  /** The end the player's world reached, as long as nothing speaks against it. */
  get word(): EndReport | null {
    return this.report === null || this.report.refuted ? null : this.report.end;
  }

  /** What is left of the allowance the absence spends, as one began now would when there is none. */
  get allowanceMs(): number {
    return this.leftOf(this.allowanceKind);
  }

  leftOf(kind: AllowanceKind): number {
    return ALLOWANCE_MS[kind] - this.spentMs[kind];
  }

  get allowanceKind(): AllowanceKind {
    return ALLOWANCE_OF[this.absence?.reason ?? 'gone'];
  }

  /** Spend `ms` of absence, from `from` on. */
  spend(ms: number, from: number): void {
    const { absence } = this;
    if (absence === null) return;
    if (absence.reason === 'resync') absence.owedMs += ms;
    const left = this.allowanceMs;
    if (!absence.opponentWaits) this.unansweredMs += absence.ranOut === null ? Math.max(0, ms - left) : ms;
    if (ms >= left) absence.ranOut ??= { at: from + left, reason: absence.reason };
    this.spentMs[this.allowanceKind] += Math.min(ms, left);
  }

  /** The match counts down for `ms` after the player's return. */
  payCountdown(ms: number): void {
    this.spentMs.loading += Math.min(ms, this.leftOf('loading'));
  }

  /** The clock ran for `ms`. */
  refill(ms: number): void {
    this.spentMs.away = Math.max(0, this.spentMs.away - ms * ALLOWANCE_REFILL);
    this.spentMs.loading = Math.max(0, this.spentMs.loading - ms * ALLOWANCE_REFILL);
  }

  /** The time everybody took to load before the clock started counts against nobody. */
  settleLoading(): void {
    this.spentMs.away = 0;
    this.spentMs.loading = 0;
  }
}
