import { describe, expect, it } from 'vitest';
import { nearestFace } from '../../../../../src/hud/statistics/result/snapshot/text-layer.js';

const MEDIUM = { weights: [500, 500] } as const;
const BOLD = { weights: [700, 700] } as const;

describe('snapshot text layer', () => {
  it('sets a semibold run in the bold face when medium and bold are as near, whatever their order', () => {
    expect(nearestFace([MEDIUM, BOLD], 600)).toBe(BOLD);
    expect(nearestFace([BOLD, MEDIUM], 600)).toBe(BOLD);
    expect(nearestFace([MEDIUM, BOLD], 520)).toBe(MEDIUM);
    expect(nearestFace([], 600)).toBeUndefined();
  });
});
