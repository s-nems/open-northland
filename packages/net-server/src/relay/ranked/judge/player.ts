import { RANKED_PAUSES, type WaitReason } from '@open-northland/net-protocol';
import type { MatchResult } from '../../game/referee.js';
import { ALLOWANCE_REFILL, AWAY_ALLOWANCE_MS, LOADING_ALLOWANCE_MS } from './limits.js';

/** The end of the match as one player's world reached it; `winner` is a seat, null for nobody's win. */
export interface EndReport extends MatchResult {
  readonly winner: number | null;
}

type AllowanceKind = 'away' | 'loading';

const ALLOWANCE_MS: Readonly<Record<AllowanceKind, number>> = {
  away: AWAY_ALLOWANCE_MS,
  loading: LOADING_ALLOWANCE_MS,
};
const ALLOWANCE_OF: Readonly<Record<WaitReason, AllowanceKind>> = {
  gone: 'away',
  silent: 'away',
  slow: 'away',
  loading: 'loading',
  resync: 'loading',
};

/** One stretch of time in which the match cannot go on for want of a player. */
export interface Absence {
  reason: WaitReason;
  /** It began before the clock started or while giving up still ended the match without a result. */
  readonly early: boolean;
  /** When the relay last lost the player, while nothing is heard of it since. */
  lostAt: number | null;
  /** When an allowance ran out, and for what; null while neither has. */
  ranOut: { readonly at: number; readonly reason: WaitReason } | null;
  /** The opponent chose to wait on past that. */
  opponentWaits: boolean;
  /** How long the opponent has been asked and not answered. */
  unansweredMs: number;
}

/** One of the two players as the judge sees them. Times are the judge's own. */
export class JudgedPlayer {
  pausesLeft = RANKED_PAUSES;
  absence: Absence | null = null;
  /** The last tick the player's world acknowledged. */
  ackedTick = 0;
  report: EndReport | null = null;
  /** The player resigned or left; `early` ends the match without a result. */
  givenUp: { readonly how: 'resigned' | 'left'; readonly early: boolean } | null = null;
  inRoom = true;
  private readonly spentMs: Record<AllowanceKind, number> = { away: 0, loading: 0 };

  constructor(readonly seat: number) {}

  /** What is left of the allowance the absence spends, as one began now would when there is none. */
  get allowanceMs(): number {
    const kind = this.allowanceKind;
    return ALLOWANCE_MS[kind] - this.spentMs[kind];
  }

  get allowanceKind(): AllowanceKind {
    return ALLOWANCE_OF[this.absence?.reason ?? 'gone'];
  }

  /** Spend `ms` of absence, from `from` on. */
  spend(ms: number, from: number): void {
    const { absence } = this;
    if (absence === null) return;
    const left = this.allowanceMs;
    if (ms >= left) absence.ranOut ??= { at: from + left, reason: absence.reason };
    this.spentMs[this.allowanceKind] += Math.min(ms, left);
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
