import { SNAPSHOT_REFRESH_MS, SNAPSHOT_RETRY_MS } from '../../snapshots/resync.js';

/** The judge's own bounds. The times a player reads about too are `RANKED_*` in the protocol's limits. */

/** A wait for a player no longer than this has hardly stopped the match, which runs on without a countdown. */
export const BLINK_MS = 1000;
/** The time an opponent who is there has to send a copy of its world, enough to export and upload a large one. After
 *  it the opponent has let the waiting player down. */
export const WORLD_OWED_MS = 60_000;
/** How long a returned player waits for a copy at its own cost. A longer wait, and the replay from an old copy, are
 *  the opponent's fault and spend `REPLAY_ALLOWANCE_MS` first. */
export const COPY_PATIENCE_MS = SNAPSHOT_RETRY_MS;
/** The allowance for those returns, over the whole match. An old copy is hardly older than the refresh cadence, and
 *  a computer that kept up with the match replays those minutes in less time. */
export const REPLAY_ALLOWANCE_MS = SNAPSHOT_REFRESH_MS;
/** How long a player's report of the end waits for the opponent's, and how long the reporter's world may stay at an
 *  end that the opponent's world went past. Only time in which the clock runs counts. */
export const LONE_REPORT_MS = 15_000;
/** The most one step of the judge's time may last. The relay polls every few milliseconds: a longer gap
 *  is its own machine asleep or starved, which is no player's absence. */
export const MAX_STEP_MS = 1000;
