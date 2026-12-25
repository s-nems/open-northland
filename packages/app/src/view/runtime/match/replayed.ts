import { formatMessage, messages } from '@open-northland/i18n';
import type { MatchOutcome } from '@open-northland/sim';

/** The ranked match a recording being watched is of. Its world knows of nobody who gave up or stayed away,
 *  and what the relay said of the end may not have stood. */
export interface ReplayedMatch {
  readonly id: string;
  /** The speed it was played at; the recording may be watched at another. */
  readonly speed: number;
  /** How it ended as the accounts server has it now; null when that cannot be learned in good time. */
  readonly ending: () => Promise<ReplayedEnding | null>;
}

export interface ReplayedEnding {
  /** Who won and how. */
  readonly sentence: string;
  /** `undecided` for both seats of a match without a winner. */
  readonly outcomeOf: (seat: number) => MatchOutcome;
}

/** Names the speed of the match, which the bar's own segments leave as the watcher picks another. */
export function replayedSpeedTitle(match: ReplayedMatch | undefined): string | undefined {
  return match === undefined
    ? undefined
    : formatMessage(messages().rankedGame.playedAt, { speed: match.speed });
}
