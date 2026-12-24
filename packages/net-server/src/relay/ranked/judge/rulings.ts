import type {
  RankedReason,
  RecordedCopy,
  RecordedFault,
  RecordedReport,
  WaitReason,
} from '@open-northland/net-protocol';
import type { MatchResult } from '../../game/referee.js';

/** What the judge of a ranked match is told and what it says. Seats stand for the players. */

/** Where a player stands as the clock is polled. */
export interface Standing {
  /** Why the clock has to wait for the player; null when it need not. */
  readonly waitedFor: WaitReason | null;
  /** The clock runs, but only at a crawl, for the player's computer. */
  readonly crawls: boolean;
  readonly ackedTick: number;
  /** The tick the player was to get a fresh copy of the opponent's world on, which has not come; null when it
   *  needs none. */
  readonly copyDue: number | null;
}

export interface Verdict {
  readonly winner: number | null;
  readonly reason: RankedReason;
  /** The end the players' worlds reached; null for a match that ended another way. */
  readonly result: MatchResult | null;
  /** The relay cannot vouch for the result: the match has to be run again from its recording. */
  readonly review: boolean;
  /** Who walked out of an `aborted` match. */
  readonly exit: number | null;
}

export type JudgeRefusal =
  | 'gameNotStarted'
  | 'gamePaused'
  | 'pausesSpent'
  | 'winNotOffered'
  | 'matchDecided'
  | 'resultAlreadyReported';

export interface CountdownNotice {
  readonly kind: 'countdown';
  readonly ms: number;
  readonly cause: 'start' | 'resume';
}

export interface AbsenceNotice {
  readonly kind: 'absence';
  readonly seat: number;
  readonly allowanceMs: number;
  readonly claimable: boolean;
  readonly autoClaimMs: number | null;
  /** It ends the match without a result. */
  readonly early: boolean;
}

export type JudgeNotice = CountdownNotice | AbsenceNotice;

type Unstamped<T> = Omit<T, 'at' | 'tick'>;

/** What a re-run needs to know of what the players did, without the moment. */
export type JudgeRecord = Unstamped<RecordedCopy> | Unstamped<RecordedReport> | Unstamped<RecordedFault>;
