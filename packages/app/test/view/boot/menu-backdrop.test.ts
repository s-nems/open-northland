import { describe, expect, it } from 'vitest';
import { backdropDrift } from '../../../src/view/boot/menu-backdrop.js';

describe('backdropDrift', () => {
  const length = (d: { x: string; y: string }): number =>
    Math.hypot(Number.parseFloat(d.x), Number.parseFloat(d.y));

  it('drifts the same short distance in the direction the injected rng turns it to', () => {
    for (const r of [0, 0.125, 0.4, 0.77, 0.99]) expect(length(backdropDrift(() => r))).toBeCloseTo(2, 1);
    expect(backdropDrift(() => 0)).toEqual({ x: '2.00%', y: '0.00%' });
    expect(backdropDrift(() => 0.25)).toEqual({ x: '0.00%', y: '2.00%' });
  });
});
