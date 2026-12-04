import { TICKS_PER_SECOND } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { formatCountdown, secondsLeft, withCountdown } from '../../../src/game/map/countdown.js';

describe('formatCountdown', () => {
  it('prints minutes and seconds, rounding a part second up, and hours past an hour', () => {
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-3)).toBe('00:00');
    expect(formatCountdown(64.2)).toBe('01:05');
    expect(formatCountdown(40 * 60)).toBe('40:00');
    expect(formatCountdown(3600 + 61)).toBe('1:01:01');
  });
});

describe('withCountdown', () => {
  it('prints the time left at the first %t, a part second as a whole one, and stops at zero', () => {
    const ends = 100 * TICKS_PER_SECOND;
    const at = (tick: number) => withCountdown('Hold for %t more, %t', secondsLeft(ends, tick));
    expect(at(ends - 462 * TICKS_PER_SECOND)).toBe('Hold for 07:42 more, %t');
    expect(at(ends - 1)).toBe('Hold for 00:01 more, %t');
    expect(at(ends + TICKS_PER_SECOND)).toBe('Hold for 00:00 more, %t');
    expect(withCountdown('Counted %d', 5)).toBe('Counted %d');
  });
});
