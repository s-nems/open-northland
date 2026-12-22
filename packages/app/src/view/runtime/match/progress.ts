import type { SessionHost } from '@open-northland/world/session/index';

/** Who plays the match and how far it is decided, for what the HUD may show of it. */
export interface MatchProgress {
  /** The seats that play the match, which its summary lists. */
  seats(): readonly number[];
  /** Whether every seat's statistics may show: no person still plays the match on whom another seat's
   *  figures could help. A game on one machine has only its own player; a shared one waits for every
   *  seat's verdict or every person's. Once over, it stays over. */
  over(): boolean;
  /** Whether a local spectator's result is due at `tick`: every seat has its verdict, or the watched
   *  recording reached its end. True once, and asked of the world once a tick until then. */
  watchEnds(tick: number): boolean;
}

export function createMatchProgress(deps: {
  readonly host: Pick<SessionHost, 'matchOutcome' | 'matchRanking'>;
  readonly localPlayer: number;
  /** Absent, the ranked seats and the local one. */
  readonly participants: readonly number[] | undefined;
  readonly sharedClock: boolean;
  /** A shared session's word that the match is over for its people while the others play on. */
  readonly playersDecided: (() => boolean) | undefined;
  /** A spectator's session of this machine alone. */
  readonly localWatcher: boolean;
  readonly replayUntilTick: number | undefined;
}): MatchProgress {
  const { host, localPlayer, participants, playersDecided, localWatcher, replayUntilTick } = deps;
  const seats = (): readonly number[] =>
    participants ??
    [...new Set([...host.matchRanking().map((rank) => rank.player), localPlayer])].sort((a, b) => a - b);
  const allDecided = (): boolean => {
    const playing = seats();
    return playing.length > 0 && playing.every((seat) => host.matchOutcome(seat) !== 'undecided');
  };
  let over = !deps.sharedClock;
  let watchEnded = !localWatcher;
  let askedAt = -1;
  return {
    seats,
    over() {
      over ||= playersDecided?.() === true || allDecided();
      return over;
    },
    watchEnds(tick) {
      if (watchEnded || tick === askedAt) return false;
      askedAt = tick;
      watchEnded = (replayUntilTick !== undefined && tick >= replayUntilTick) || allDecided();
      return watchEnded;
    },
  };
}
