/** The parts of the rating rule that the game tells its players too. Like the rest of it, these are choices
 *  tried in a simulation of a ladder of 10 to 40 players. A late verdict rates its whole season anew, so once a
 *  season was played by this rule, a change needs the rule of each season kept beside it (`seasons`). */

/** Where every player starts a season. */
export const RANKED_START_RATING = 1500;
/** A win gives at least this, or its share for a repeated game, so that the best have a reason to play anybody. */
export const RANKED_LEAST_WIN = 3;
/** What each of a player's first games of a season adds, won or lost. */
export const RANKED_BONUS = 50;
export const RANKED_BONUS_GAMES = 5;

/** The part of a player's points that came from the bonus, after `games` of the season. It says nothing of
 *  their strength, so no forecast of a game counts it. */
export function rankedBonus(games: number): number {
  return RANKED_BONUS * Math.min(games, RANKED_BONUS_GAMES);
}

/** Games against the same person within `RANKED_REPEAT_WINDOW_MS` that count in full, and what later ones do. */
export const RANKED_FULL_REPEATS = 3;
export const RANKED_LATER_REPEAT = 0.5;
export const RANKED_REPEAT_WINDOW_MS = 7 * 86_400_000;

/** What a game counts for after `earlier` ones against the same person in the window before it. */
export function rankedRepeatWeight(earlier: number): number {
  return earlier < RANKED_FULL_REPEATS ? 1 : RANKED_LATER_REPEAT;
}
