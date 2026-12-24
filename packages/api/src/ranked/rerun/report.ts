import type { MatchSeat } from '../matches.js';

/** What the re-run's process is asked to do. */
export interface RerunJob {
  readonly match: string;
  readonly map: string;
  readonly players: readonly Pick<MatchSeat, 'account' | 'seat'>[];
  /** Absolute path of the recording, gzipped. */
  readonly recording: string;
  /** The game's web host, without a trailing slash. */
  readonly contentUrl: string;
  /** Absolute path of the directory that keeps what was read from it. */
  readonly cacheDir: string;
  /** The process gives up past this much memory, whatever part of it V8 holds to its own limit. */
  readonly memoryMb: number;
}

/** How the match went when it was run again. Seats stand for the players. */
export interface PlayedAgain {
  readonly kind: 'played';
  /** The last tick that ran whole: the recording's end, unless the world broke before. */
  readonly tick: number;
  /** The state there; null for a world that broke. */
  readonly hash: string | null;
  /** The duel's end in this world; null while it was still open. */
  readonly ending: {
    readonly tick: number;
    readonly winner: number | null;
    readonly cause: 'map' | 'defeat';
  } | null;
  /** Why the world broke on the tick after `tick`; null when it did not. */
  readonly failure: string | null;
  /** The end the recording itself tells of; null for one cut short. */
  readonly footer: { readonly tick: number; readonly hash: string | null } | null;
  /** Orders this game refuses and its own client never sends; null without any. */
  readonly strange: { readonly count: number; readonly seat: number | null; readonly tick: number } | null;
  readonly memoryMb: number;
}

/** What a re-run brought. */
export type RerunReport =
  | PlayedAgain
  /** The recording cannot be played here, however often it is tried. */
  | { readonly kind: 'refused'; readonly note: string }
  /** It broke off: too long, too large, or the process died. */
  | { readonly kind: 'unfinished'; readonly note: string }
  /** Something outside the match was missing, so another try may do. */
  | { readonly kind: 'later'; readonly note: string }
  /** The server is closing. */
  | { readonly kind: 'stopped' };
