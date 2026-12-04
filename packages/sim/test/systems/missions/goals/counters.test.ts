import { describe, expect, it } from 'vitest';
import { Rng } from '../../../../src/core/rng.js';
import { chanceHolds, counterHolds } from '../../../../src/systems/missions/goals/counters.js';

const SEED = 7;
/** The whole a chance condition draws a share of. */
const WHOLE_PCT = 100;

describe('the counter condition', () => {
  it('compares at least, at most and equal at the boundary, and knows no counter the script lacks', () => {
    expect([counterHolds(3, 'atLeast', 3), counterHolds(2, 'atLeast', 3)]).toEqual([true, false]);
    expect([counterHolds(-2, 'atMost', -2), counterHolds(-1, 'atMost', -2)]).toEqual([true, false]);
    expect([counterHolds(0, 'equal', 0), counterHolds(1, 'equal', 0)]).toEqual([true, false]);
    expect(counterHolds(undefined, 'equal', 0)).toBeUndefined();
  });
});

describe('the chance condition', () => {
  it('draws one share of a hundred per judging and holds below its percent', () => {
    const rng = new Rng(SEED);
    const twin = new Rng(SEED);
    const judged = Array.from({ length: 20 }, () => chanceHolds(rng, 50));
    const drawn = Array.from({ length: 20 }, () => twin.int(WHOLE_PCT) < 50);
    expect(judged).toEqual(drawn);
    expect(rng.getState()).toBe(twin.getState());
    expect(chanceHolds(rng, WHOLE_PCT)).toBe(true);
  });
});
