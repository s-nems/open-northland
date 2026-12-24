import { SNAPSHOT_REFRESH_MS, SNAPSHOT_RETRY_MS } from '../../snapshots/resync.js';

/** The judge's own bounds. The times a player reads about too are `RANKED_*` in the protocol's limits. */

/** A wait for a player no longer than this has hardly stopped the match, which runs on without a countdown. */
export const BLINK_MS = 1000;
/** What an allowance for being away or loading gets back for each millisecond the clock runs. */
export const ALLOWANCE_REFILL = 0.1;
/** Two connections lost within this of each other were most likely lost to one cause. */
export const LOST_TOGETHER_MS = 10_000;
/** A player gone this long from the loading has left the other one, who may leave without an early exit. */
export const DESERTED_AFTER_MS = 10_000;
/** The time a present opponent has to send a copy of its world before a player in want of one is let down
 *  by it: enough to export and upload a large one. */
export const WORLD_OWED_MS = 60_000;
/** What a copy may take at the cost of the player who came back for it. From then on that one waits for it, or
 *  plays the match again from an old one, at the opponent's fault and in an allowance apart. */
export const COPY_PATIENCE_MS = SNAPSHOT_RETRY_MS;
/** That allowance, for the whole match. The old copy is hardly older than the refresh cadence, and a computer
 *  that kept up with the match plays those minutes again in less. */
export const REPLAY_ALLOWANCE_MS = SNAPSHOT_REFRESH_MS;
/** A clock governed to less than this speed for a player's computer costs that player its allowance. */
export const CRAWL_BELOW_SPEED = 1;
/** How long one player's report of the end waits for the other's, and how long a reporter may stay at an
 *  end the other's world went past. Only time in which the clock runs counts. */
export const LONE_REPORT_MS = 15_000;
/** The most one step of the judge's time may last. The relay polls every few milliseconds: a longer gap
 *  is its own machine asleep or starved, which is no player's absence. */
export const MAX_STEP_MS = 1000;
