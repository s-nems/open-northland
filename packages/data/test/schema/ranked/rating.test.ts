import { describe, expect, it } from 'vitest';
import { rankedRepeatWeight } from '../../../src/schema/ranked/points.js';
import { RANKED_NEWCOMER, restedSkill, skillAfterGame } from '../../../src/schema/ranked/rating.js';

const DAY_MS = 86_400_000;
const REGULAR = { rating: 1500, deviation: 60 };

describe('skillAfterGame', () => {
  // By hand from Glickman's formulas: phi = 60 / 173.7178, g = 0.98235, E = 1/2.
  it('moves an even game of two regular players by ten points', () => {
    expect(skillAfterGame(REGULAR, REGULAR, true, 1).rating).toBeCloseTo(1509.89, 2);
    expect(skillAfterGame(REGULAR, REGULAR, false, 1).rating).toBeCloseTo(1490.11, 2);
    expect(skillAfterGame(REGULAR, REGULAR, true, 1).deviation).toBe(REGULAR.deviation);
  });

  it('moves a newcomer far and makes the rating surer', () => {
    const won = skillAfterGame(RANKED_NEWCOMER, RANKED_NEWCOMER, true, 1);
    expect(won.rating).toBeCloseTo(1550.76, 2);
    expect(won.deviation).toBeCloseTo(139.76, 2);
  });

  it('gives three points at least for beating somebody far weaker, and takes much for losing to them', () => {
    const weaker = { rating: 900, deviation: 60 };
    expect(skillAfterGame(REGULAR, weaker, true, 1).rating).toBe(REGULAR.rating + 3);
    expect(skillAfterGame(REGULAR, weaker, true, 0.5).rating).toBe(REGULAR.rating + 1.5);
    expect(skillAfterGame(REGULAR, weaker, false, 1).rating).toBeCloseTo(1480.38, 2);
    expect(skillAfterGame(weaker, REGULAR, false, 1).rating).toBeCloseTo(899.34, 2);
  });

  it('counts a repeated game for its share, never for nothing', () => {
    expect([0, 1, 2, 3, 4, 40].map(rankedRepeatWeight)).toEqual([1, 1, 1, 0.5, 0.5, 0.5]);
    const half = skillAfterGame(REGULAR, REGULAR, true, 0.5).rating - REGULAR.rating;
    expect(half).toBeCloseTo(5.02, 2);
  });
});

it('makes a rating less sure with time, not lower, and never takes a clock that went back', () => {
  // By hand: the variance grows by half of (0.06 * 173.7178) squared a day.
  expect(restedSkill(REGULAR, 90 * DAY_MS).deviation).toBeCloseTo(92.13, 2);
  expect(restedSkill(REGULAR, 90 * DAY_MS).rating).toBe(REGULAR.rating);
  expect(restedSkill(REGULAR, -DAY_MS)).toEqual(REGULAR);
});
