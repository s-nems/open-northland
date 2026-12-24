import { describe, expect, it } from 'vitest';
import { type Budget, RateLimiter } from '../../src/http/rate-limiter.js';

const MINUTE = 60_000;
const TRIES: Budget = { name: 'tries', amount: 3, windowMs: 3 * MINUTE };
const DAILY: Budget = { name: 'daily', amount: 4, windowMs: 24 * 60 * MINUTE };

describe('RateLimiter', () => {
  it('allows a burst, then gives uses back one by one', () => {
    let now = 0;
    const limiter = new RateLimiter(() => now);
    const take = (key = 'a', share = 1) => limiter.take([{ budget: TRIES, key, share }]);
    expect([take(), take(), take()]).toEqual([null, null, null]);
    expect(take()).toBe(60);
    expect(take('b')).toBeNull();
    now = MINUTE;
    expect(take()).toBeNull();
    expect(take()).toBe(60);
    now = 10 * MINUTE;
    expect([take(), take(), take()]).toEqual([null, null, null]);
    expect(take()).not.toBeNull();
    // A key many clients share may use a multiple.
    expect(Array.from({ length: 6 }, () => take('net', 2)).every((wait) => wait === null)).toBe(true);
    expect(take('net', 2)).not.toBeNull();
  });

  it('spends no budget on a use another one refuses, and takes a use back', () => {
    const limiter = new RateLimiter(() => 0);
    const both = [
      { budget: TRIES, key: 'a' },
      { budget: DAILY, key: 'a' },
    ];
    expect([limiter.take(both), limiter.take(both), limiter.take(both)]).toEqual([null, null, null]);
    expect(limiter.take(both)).toBe(60);
    // The refusals above left the day's fourth use.
    expect(limiter.take([{ budget: DAILY, key: 'a' }])).toBeNull();
    expect(limiter.take([{ budget: DAILY, key: 'a' }])).not.toBeNull();
    limiter.giveBack(both);
    expect(limiter.take(both)).toBeNull();
  });
});
