import { describe, expect, it } from 'vitest';
import { siegeAttack } from '../../src/index.js';

const SCHEDULE = {
  launches: [
    { atSeconds: 100, landMen: 10, ships: 0 },
    { atSeconds: 200, landMen: 20, ships: 2 },
  ],
  repeat: {
    everySeconds: 100,
    waves: [
      { landMen: 1, ships: 0 },
      { landMen: 2, ships: 3 },
    ],
  },
};

describe('siege schedule', () => {
  it('repeats past the scheduled launches on its interval, cycling the repeat waves', () => {
    expect([0, 1, 2, 3, 4].map((i) => siegeAttack(SCHEDULE, i))).toEqual([
      { atSeconds: 100, landMen: 10, ships: 0 },
      { atSeconds: 200, landMen: 20, ships: 2 },
      { atSeconds: 300, landMen: 1, ships: 0 },
      { atSeconds: 400, landMen: 2, ships: 3 },
      { atSeconds: 500, landMen: 1, ships: 0 },
    ]);
  });
});
