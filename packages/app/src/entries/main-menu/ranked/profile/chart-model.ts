import { RANKED_START_RATING, type RankedProfileAnswer } from '@open-northland/data';

/** The rating chart's numbers: a point for each game of the season, laid out evenly. */

export interface RatingPoint {
  /** The how-manieth game of the season; 0 is its start. */
  readonly game: number;
  readonly rating: number;
  /** When the game ended; null for the start. */
  readonly at: string | null;
}

/** The points of a season of `games` games. A server that kept back the oldest ones leaves out the
 *  start too, so the line never jumps from it to a later game. */
export function ratingPoints(history: RankedProfileAnswer['history'], games: number): readonly RatingPoint[] {
  const missing = Math.max(0, games - history.length);
  const points = history.map(({ at, rating }, index) => ({ game: missing + index + 1, rating, at }));
  return missing > 0 || points.length === 0
    ? points
    : [{ game: 0, rating: RANKED_START_RATING, at: null }, ...points];
}

export interface RatingScale {
  readonly low: number;
  readonly high: number;
  /** Round values with a line across the chart, rising. */
  readonly levels: readonly number[];
}

const STEPS = [10, 20, 50, 100, 200, 500];
const MOST_LEVELS = 5;

/** Round bounds around the points, so a season of small changes still shows them. */
export function ratingScale(points: readonly Pick<RatingPoint, 'rating'>[]): RatingScale {
  const ratings = points.map(({ rating }) => rating);
  const least = Math.min(...ratings);
  const most = Math.max(...ratings);
  const bounds = (step: number) => ({
    low: Math.floor(least / step) * step,
    high: Math.max(Math.ceil(most / step), Math.floor(least / step) + 1) * step,
  });
  const levelsBy = (step: number): number => (bounds(step).high - bounds(step).low) / step + 1;
  const step = STEPS.find((each) => levelsBy(each) <= MOST_LEVELS) ?? 1000;
  const { low, high } = bounds(step);
  const levels: number[] = [];
  for (let level = low; level <= high; level += step) levels.push(level);
  return { low, high, levels };
}

/** The point nearest to `share` of the chart's width, 0 to 1. */
export function nearestPoint(share: number, count: number): number {
  return Math.min(count - 1, Math.max(0, Math.round(share * (count - 1))));
}
