import { describe, expect, it } from 'vitest';
import { panStart } from '../../src/boot/menu-backdrop.js';

describe('panStart', () => {
  it('starts on the diagonal the injected rng picks', () => {
    const draws = (...values: number[]) => {
      let next = 0;
      return () => values[next++] ?? 0;
    };
    expect(panStart(draws(0.1, 0.1))).toEqual({ x: '-4%', y: '-3%' });
    expect(panStart(draws(0.9, 0.1))).toEqual({ x: '4%', y: '-3%' });
    expect(panStart(draws(0.1, 0.9))).toEqual({ x: '-4%', y: '3%' });
  });
});
