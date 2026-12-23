import { describe, expect, it } from 'vitest';
import { type Fixed, fx, ONE } from '../../src/core/fixed.js';

const TWO = fx.fromInt(2);

describe('fx.wrap', () => {
  it('floors a negative value into the period', () => {
    expect(fx.wrap(fx.fromInt(-1), TWO)).toBe(ONE);
    expect(fx.wrap(-1 as Fixed, TWO)).toBe(TWO - 1);
    expect(fx.wrap(fx.fromInt(3), TWO)).toBe(ONE);
  });
});
