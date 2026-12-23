import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FACE_WAIT_MS,
  nearestFace,
  waitUntil,
} from '../../../../../src/hud/statistics/result/snapshot/text-layer.js';

const MEDIUM = { weights: [500, 500] } as const;

const BOLD = { weights: [700, 700] } as const;

describe('snapshot text layer', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sets a semibold run in the bold face when medium and bold are as near, whatever their order', () => {
    expect(nearestFace([MEDIUM, BOLD], 600)).toBe(BOLD);
    expect(nearestFace([BOLD, MEDIUM], 600)).toBe(BOLD);
    expect(nearestFace([MEDIUM, BOLD], 520)).toBe(MEDIUM);
    expect(nearestFace([], 600)).toBeUndefined();
  });

  it('waits through looks that stay unready, and gives up only after its limit', async () => {
    vi.useFakeTimers();
    let looks = 0;
    const late = waitUntil(() => ++looks > 20);
    await vi.runAllTimersAsync();
    expect(await late).toBe(true);
    expect(looks).toBe(21);

    const start = Date.now();
    const never = waitUntil(() => false);
    await vi.runAllTimersAsync();
    expect(await never).toBe(false);
    expect(Date.now() - start).toBeGreaterThanOrEqual(FACE_WAIT_MS);
  });
});
