import { describe, expect, it } from 'vitest';
import { type CountedMatch, rateSeason } from '../../src/ranked/season-table.js';

const DAY_MS = 86_400_000;
const START = 1500;

/** Matches as [day, winner, loser]. */
const played = (...games: readonly (readonly [number, string, string])[]): CountedMatch[] =>
  games.map(([day, winner, loser], index) => ({
    id: `m${index}`,
    endedAt: day * DAY_MS,
    winner,
    loser,
  }));

describe('rateSeason', () => {
  // The values come from the ladder simulator the numbers were chosen with, run on these games.
  it('rates a season as the simulator did, repeated games and idle weeks included', () => {
    const { matches, standings } = rateSeason(
      played(
        [0, 'ann', 'bea'],
        [1, 'ann', 'bea'],
        [2, 'bea', 'ann'],
        [3, 'cid', 'ann'],
        [4, 'ann', 'bea'],
        [5, 'ann', 'bea'],
        [8, 'ann', 'bea'],
        [40, 'bea', 'cid'],
      ),
    );
    expect(matches.map(({ winner, loser }) => [winner.after, loser.after])).toEqual(
      [
        [1600.76, 1499.24],
        [1684.57, 1515.43],
        [1625.19, 1674.81],
        [1605.27, 1685.09],
        [1752.92, 1655.45],
        [1768.29, 1688.55],
        [1781.76, 1673.84],
        [1723.2, 1587.78],
      ].map((pair) => pair.map((rating) => expect.closeTo(rating, 2))),
    );
    expect(standings.map(({ account, deviation }) => [account, deviation])).toEqual([
      ['ann', expect.closeTo(112.72, 2)],
      ['bea', expect.closeTo(119.23, 2)],
      ['cid', expect.closeTo(137.29, 2)],
    ]);
  });

  it('counts the games of a pair, not of a player, within the last seven days', () => {
    const { matches } = rateSeason(
      played(
        [0, 'ann', 'bea'],
        [1, 'bea', 'ann'],
        [1, 'ann', 'cid'],
        [2, 'ann', 'bea'],
        [6, 'ann', 'bea'],
        [7, 'ann', 'bea'],
        [20, 'ann', 'bea'],
      ),
    );
    expect(matches.map(({ weight }) => weight)).toEqual([1, 1, 1, 1, 0.5, 0.5, 1]);
  });

  it('adds the bonus of the first five games won or lost, and leaves it out of the forecast', () => {
    const { matches } = rateSeason(
      played(...Array.from({ length: 6 }, (_, day) => [day, `foe${day}`, 'ann'] as const)),
    );
    expect(matches.map(({ loser }) => loser.bonus)).toEqual([50, 50, 50, 50, 50, 0]);
    expect(matches.map(({ winner }) => winner.bonus)).toEqual(Array(6).fill(50));
    // Ann's strength falls with every loss, so each next newcomer wins less by beating her, whatever her points.
    const gains = matches.map(({ winner }) => winner.after);
    expect(gains).toEqual([...gains].sort((a, b) => b - a));
    expect(matches[4]?.loser.after).toBeGreaterThan(START);
  });

  it('gives a place from the first game and says how each match moved it', () => {
    const { matches, standings } = rateSeason(
      played([0, 'ann', 'bea'], [1, 'cid', 'ann'], [2, 'bea', 'cid']),
    );
    expect(matches[0]?.winner).toMatchObject({ before: START, placeBefore: null, placeAfter: 1 });
    expect(matches[0]?.loser).toMatchObject({ placeBefore: null, placeAfter: 2 });
    expect(matches[1]?.winner).toMatchObject({ placeBefore: null, placeAfter: 1 });
    expect(matches[1]?.loser).toMatchObject({ placeBefore: 1, placeAfter: 2 });
    expect(standings.map(({ place, won, lost }) => [place, won, lost])).toEqual([
      [1, 1, 1],
      [2, 1, 1],
      [3, 1, 1],
    ]);
  });

  it('puts the one who reached a rating first above the other with the same games won', () => {
    const { standings } = rateSeason(played([1, 'dan', 'eve'], [2, 'ann', 'bea']));
    expect(standings.map(({ account }) => account)).toEqual(['dan', 'ann', 'eve', 'bea']);
  });
});
