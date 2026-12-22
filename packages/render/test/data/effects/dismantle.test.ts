import { describe, expect, it } from 'vitest';
import { dismantleMask, removalTime } from '../../../src/data/effects/dismantle.js';

describe('reverse construction', () => {
  it('removes later construction first across stage windows and clears time-zero foundations', () => {
    expect(removalTime(255, [20, 100], 1)).toBeCloseTo(0.035);
    expect(removalTime(255, [0, 70], 1)).toBeCloseTo(0.305);
    expect(removalTime(0, [20, 100], 1)).toBeCloseTo(0.755);
    expect(removalTime(0, [0, 70], 1)).toBeCloseTo(0.935);
    // A half-built stage starts reversing at its own last built pixel, not the completed roof.
    expect(removalTime(128, [0, 100], 0.5)).toBeCloseTo(0.035);
    expect(removalTime(0, [0, 100], 0.5)).toBeCloseTo(0.935);
    expect(removalTime(255, [50, 20], 1)).toBeCloseTo(removalTime(0, [50, 20], 1));
  });

  it('keeps a roof-to-foundation fallback bounded when construction data is unavailable', () => {
    const mask = dismantleMask(20, 20, {
      frame: { x: 0, y: 0, width: 20, height: 20, offsetX: -10, offsetY: -20 },
      built: 1,
      seed: 5,
    });
    const roof = Array.from({ length: 20 }, (_, x) => mask[x * 4] ?? 0);
    const foot = Array.from({ length: 20 }, (_, x) => mask[(19 * 20 + x) * 4] ?? 0);
    expect(Math.max(...roof)).toBeLessThan(Math.min(...foot));
    expect(Math.min(...roof)).toBeGreaterThan(0);
    expect(Math.max(...foot)).toBeLessThan(255);
  });
});
