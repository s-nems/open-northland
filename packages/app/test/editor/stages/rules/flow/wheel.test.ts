import { describe, expect, it } from 'vitest';
import { wheelFactor } from '../../../../../src/editor/stages/rules/flow/wheel.js';

describe('the flow zoom by the wheel', () => {
  it("zooms a mouse notch one bounded step, adds up a pinch's small moves, and out undoes in", () => {
    const NOTCH = 100;
    const PINCH = 2;
    expect(wheelFactor([NOTCH])).toBe(wheelFactor([NOTCH * 3]));
    expect(wheelFactor([NOTCH])).toBeLessThan(1);
    expect(wheelFactor([-PINCH, -PINCH])).toBeCloseTo(wheelFactor([-2 * PINCH]));
    expect(wheelFactor([-PINCH])).toBeGreaterThan(1);
    expect(wheelFactor([NOTCH, -NOTCH])).toBe(1);
  });
});
