import { rankedRepeatWeight } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { afterGame, NEWCOMER, rested } from '../../src/ranked/rating.js';

const DAY_MS = 86_400_000;
const REGULAR = { rating: 1500, deviation: 60 };

describe('afterGame', () => {
  // By hand from Glickman's formulas: phi = 60 / 173.7178, g = 0.98235, E = 1/2.
  it('moves an even game of two regular players by ten points', () => {
    expect(afterGame(REGULAR, REGULAR, true, 1).rating).toBeCloseTo(1509.89, 2);
    expect(afterGame(REGULAR, REGULAR, false, 1).rating).toBeCloseTo(1490.11, 2);
    expect(afterGame(REGULAR, REGULAR, true, 1).deviation).toBe(REGULAR.deviation);
  });

  it('moves a newcomer far and makes the rating surer', () => {
    const won = afterGame(NEWCOMER, NEWCOMER, true, 1);
    expect(won.rating).toBeCloseTo(1606.94, 2);
    expect(won.deviation).toBeCloseTo(217.78, 2);
  });

  it('gives little for beating somebody far weaker and takes much for losing to them', () => {
    const weaker = { rating: 1000, deviation: 60 };
    const won = afterGame(REGULAR, weaker, true, 1).rating - REGULAR.rating;
    const lost = REGULAR.rating - afterGame(REGULAR, weaker, false, 1).rating;
    expect(won).toBeGreaterThan(0);
    expect(won).toBeLessThan(2);
    expect(lost).toBeGreaterThan(15);
  });

  it('counts a repeated game for its share, never for nothing', () => {
    expect([0, 1, 2, 3, 4, 40].map(rankedRepeatWeight)).toEqual([1, 1, 0.5, 0.25, 0.25, 0.25]);
    const quarter = afterGame(REGULAR, REGULAR, true, 0.25).rating - REGULAR.rating;
    expect(quarter).toBeCloseTo(2.53, 2);
  });
});

it('makes a rating less sure with time, not lower, and never takes a clock that went back', () => {
  // By hand: the variance grows by half of (0.06 * 173.7178) squared a day.
  expect(rested(REGULAR, 90 * DAY_MS).deviation).toBeCloseTo(92.13, 2);
  expect(rested(REGULAR, 90 * DAY_MS).rating).toBe(REGULAR.rating);
  expect(rested(REGULAR, -DAY_MS)).toEqual(REGULAR);
});
