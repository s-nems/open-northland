/** How long everybody has between the word that the clock starts or runs on and its first tick. */
export const COUNTDOWN_MS = 5000;
/** The time a player may keep the match waiting while away from it: gone, silent, or on a computer too
 *  slow to follow. One allowance for the whole match. */
export const AWAY_ALLOWANCE_MS = 60_000;
/** The same while the player's client builds or replaces its world. */
export const LOADING_ALLOWANCE_MS = 3 * 60_000;
/** What an allowance gets back for each millisecond the clock runs. */
export const ALLOWANCE_REFILL = 0.1;
/** The win goes to the player who waits once the other's allowance is spent and no answer came for this
 *  long. */
export const AUTO_CLAIM_MS = 5 * 60_000;
/** Two connections lost within this of each other were most likely lost to one cause. */
export const LOST_TOGETHER_MS = 10_000;
/** Whoever gives a match up this soon after its clock started ends it without a result. */
export const EARLY_EXIT_MS = 3 * 60_000;
/** How long one player's report of the end waits for the other's. */
export const LONE_REPORT_MS = 15_000;
/** The most one step of the judge's time may last. The relay polls every few milliseconds: a longer gap
 *  is its own machine asleep or starved, which is no player's absence. */
export const MAX_STEP_MS = 1000;
