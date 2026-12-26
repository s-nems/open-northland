import { RANKED_LEAST_WIN, RANKED_START_RATING } from './points.js';

/**
 * Glicko-2 with one update per game and a fixed volatility. Every number is the simulated choice for a
 * ladder of a few dozen players, not a rule of the original game.
 */

/** How strong a player seems and how far off that may be. Their points hold the season's bonus as well. */
export interface RankedSkill {
  readonly rating: number;
  readonly deviation: number;
}

export const RANKED_NEWCOMER: RankedSkill = { rating: RANKED_START_RATING, deviation: 150 };
/** Where many games lead: it keeps a regular player's points moving, about 10 a game against an equal. */
export const RANKED_LEAST_DEVIATION = 60;
const MAX_DEVIATION = 350;
/** Rating points in one unit of Glicko-2's own scale. */
const SCALE = 173.7178;
const VOLATILITY = 0.06;
const PERIODS_PER_DAY = 0.5;
const DAY_MS = 86_400_000;
const VARIANCE_PER_MS = (PERIODS_PER_DAY * (VOLATILITY * SCALE) ** 2) / DAY_MS;

/** The skill after a time without games, which only makes it less certain. */
export function restedSkill({ rating, deviation }: RankedSkill, idleMs: number): RankedSkill {
  const grown = Math.sqrt(deviation ** 2 + Math.max(0, idleMs) * VARIANCE_PER_MS);
  return { rating, deviation: Math.min(MAX_DEVIATION, grown) };
}

/** `mine` after a game against `theirs`, both as rested at its end. */
export function skillAfterGame(
  mine: RankedSkill,
  theirs: RankedSkill,
  won: boolean,
  weight: number,
): RankedSkill {
  const own = mine.deviation / SCALE;
  const other = theirs.deviation / SCALE;
  const impact = 1 / Math.sqrt(1 + (3 * other ** 2) / Math.PI ** 2);
  const expected = 1 / (1 + Math.exp((-impact * (mine.rating - theirs.rating)) / SCALE));
  const information = weight * impact ** 2 * expected * (1 - expected);
  const variance = 1 / (1 / own ** 2 + information);
  const change = SCALE * variance * weight * impact * ((won ? 1 : 0) - expected);
  return {
    rating: mine.rating + (won ? Math.max(change, weight * RANKED_LEAST_WIN) : change),
    deviation: Math.max(RANKED_LEAST_DEVIATION, SCALE * Math.sqrt(variance)),
  };
}
