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
}

export type JudgeNotice = CountdownNotice | AbsenceNotice;

type Unstamped<T> = Omit<T, 'at' | 'tick'>;

interface PauseRecord {
  readonly kind: 'pause';
  readonly seat: number;
  readonly paused: boolean;
}

/** What the recording has to say of what the players did, without the moment. */
export type JudgeRecord =
  | PauseRecord
  | Unstamped<RecordedCopy>
  | Unstamped<RecordedReport>
  | Unstamped<RecordedFault>;
