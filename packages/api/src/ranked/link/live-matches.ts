import type { Match, Matches } from '../matches.js';

/** How long a relay may leave a running match out before the match is over. */
export const MATCH_SILENCE_MS = 5 * 60_000;
/** More than all relays together play at once. */
const MOST_RUNNING = 5000;

/**
 * Ends the matches whose relay died with them, so none keeps its players from another game or a season from
 * its end. A relay that was only cut off brings the result later, and it counts then.
 */
export class LiveMatches {
  /** When its relay last named each match. */
  private heard = new Map<string, number>();
  private readonly startedAt: number;

  constructor(
    private readonly matches: Matches,
    /** A clock that never goes back, in milliseconds. */
    private readonly now: () => number,
  ) {
    this.startedAt = now();
  }

  hear(relay: string, ids: readonly string[]): void {
    for (const id of ids) this.heard.set(keyOf(relay, id), this.now());
  }

  /** Ends what nobody has spoken of for too long and returns it. The time before this server's own start
   *  counts for nothing. */
  sweep(): readonly Match[] {
    const now = this.now();
    const running = this.matches.list({ state: 'running' }, MOST_RUNNING);
    const heard = new Map<string, number>();
    const ended: Match[] = [];
    for (const match of running) {
      const key = keyOf(match.relay, match.id);
      const at = this.heard.get(key) ?? this.startedAt;
      if (now - at <= MATCH_SILENCE_MS) heard.set(key, at);
      else {
        const over = this.matches.decide(match.id, { state: 'noResult', ending: 'server' }, 'silence');
        if (over !== null) ended.push(over);
      }
    }
    this.heard = heard;
    return ended;
  }
}

function keyOf(relay: string, id: string): string {
  return `${relay} ${id}`;
}
