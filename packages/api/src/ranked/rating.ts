import { RANKED_START_RATING } from '@open-northland/data';

/**
 * Glicko-2 with one update per game and a fixed volatility. Every number is the simulated choice for a
 * ladder of a few dozen players, not a rule of the original game.
 */

/** A rating and how far off it may be. */
export interface Skill {
  readonly rating: number;
  readonly deviation: number;
}

export const NEWCOMER: Skill = { rating: RANKED_START_RATING, deviation: 250 };
/** Keeps a regular player's points moving: about 10 a game against an equal. */
const MIN_DEVIATION = 60;
const MAX_DEVIATION = 350;
/** Rating points in one unit of Glicko-2's own scale. */
const SCALE = 173.7178;
const VOLATILITY = 0.06;
const PERIODS_PER_DAY = 0.5;
const DAY_MS = 86_400_000;
const VARIANCE_PER_MS = (PERIODS_PER_DAY * (VOLATILITY * SCALE) ** 2) / DAY_MS;

/** What games against the same person within `REPEAT_WINDOW_MS` count for, in order; the last stays. */
const REPEAT_WEIGHTS = [1, 1, 0.5] as const;
const LATER_REPEAT_WEIGHT = 0.25;
export const REPEAT_WINDOW_MS = 7 * DAY_MS;

/** What a game counts for after `earlier` ones against the same person in the window before it. */
export function repeatWeight(earlier: number): number {
  return REPEAT_WEIGHTS[earlier] ?? LATER_REPEAT_WEIGHT;
}

/** The skill after a time without games, which only makes it less certain. */
export function rested({ rating, deviation }: Skill, idleMs: number): Skill {
  const grown = Math.sqrt(deviation ** 2 + Math.max(0, idleMs) * VARIANCE_PER_MS);
  return { rating, deviation: Math.min(MAX_DEVIATION, grown) };
}

/** `mine` after a game against `theirs`, both as rested at its end. */
export function afterGame(mine: Skill, theirs: Skill, won: boolean, weight: number): Skill {
  const own = mine.deviation / SCALE;
  const other = theirs.deviation / SCALE;
  const impact = 1 / Math.sqrt(1 + (3 * other ** 2) / Math.PI ** 2);
  const expected = 1 / (1 + Math.exp((-impact * (mine.rating - theirs.rating)) / SCALE));
  const information = weight * impact ** 2 * expected * (1 - expected);
  const variance = 1 / (1 / own ** 2 + information);
  return {
    rating: mine.rating + SCALE * variance * weight * impact * ((won ? 1 : 0) - expected),
    deviation: Math.max(MIN_DEVIATION, SCALE * Math.sqrt(variance)),
  };
}
