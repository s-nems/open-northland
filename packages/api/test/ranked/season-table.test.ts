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
        [1606.94, 1393.06],
        [1656.53, 1343.47],
        [1417.15, 1582.85],
        [1635.4, 1499.42],
        [1514.14, 1399.67],
        [1527.03, 1384.55],
        [1538.44, 1371.31],
        [1480.9, 1478.7],
      ].map((pair) => pair.map((rating) => expect.closeTo(rating, 2))),
    );
    expect(standings.map(({ account, deviation }) => [account, deviation])).toEqual([
      ['ann', expect.closeTo(166.81, 2)],
      ['bea', expect.closeTo(172.71, 2)],
      ['cid', expect.closeTo(199.95, 2)],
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
    expect(matches.map(({ weight }) => weight)).toEqual([1, 1, 1, 0.5, 0.25, 0.25, 1]);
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
