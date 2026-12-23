import type { LightningStrike } from '@open-northland/render/data';
import { THUNDER_MAX_DELAY_SECONDS } from '@open-northland/render/data';
import { describe, expect, it } from 'vitest';
import {
  planThunder,
  seededRandom,
  THUNDER_CRACK_DISTANCE,
  ThunderQueue,
} from '../../../src/data/weather/thunder.js';

const strike = (id: number, atSeconds: number, distance: number): LightningStrike => ({
  id,
  atSeconds,
  screenX: 0.5,
  screenY: 0.5,
  distance,
});

describe('planThunder', () => {
  it('delays and muffles with distance, and cracks only near', () => {
    const near = planThunder(strike(1, 10, 0), seededRandom(1));
    const far = planThunder(strike(2, 10, 1), seededRandom(2));
    expect(near.arriveSeconds).toBe(10);
    expect(far.arriveSeconds).toBeCloseTo(10 + THUNDER_MAX_DELAY_SECONDS, 6);
    expect(near.crackGain).toBeGreaterThan(0);
    expect(planThunder(strike(3, 0, THUNDER_CRACK_DISTANCE), seededRandom(3)).crackGain).toBe(0);
    expect(far.lowpassHz).toBeLessThan(near.lowpassHz);
    expect(far.rumbleS).toBeGreaterThan(near.rumbleS);
  });
});

describe('ThunderQueue', () => {
  it('releases each strike once, when its sound arrives by game time', () => {
    const queue = new ThunderQueue();
    const s = strike(5, 10, 0.5);
    const arrive = 10 + 0.5 * THUNDER_MAX_DELAY_SECONDS;
    expect(queue.advance([s], 10)).toEqual([]);
    expect(queue.advance([s], arrive - 0.01)).toEqual([]);
    expect(queue.advance([s], arrive).map((p) => p.strikeId)).toEqual([5]);
    expect(queue.advance([s], arrive + 1)).toEqual([]);
  });
});
