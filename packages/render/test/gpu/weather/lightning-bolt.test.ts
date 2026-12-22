import { describe, expect, it } from 'vitest';
import { boltPaths } from '../../../src/gpu/weather/lightning-bolt.js';

const STRIKE = { id: 41, atSeconds: 0, screenX: 0.4, screenY: 0.8, distance: 0.1 };
const SCREEN_W = 1280;
const SCREEN_H = 720;

describe('lightning bolt', () => {
  it('runs its main channel from above the screen to the strike point, with branches', () => {
    const paths = boltPaths(STRIKE, SCREEN_W, SCREEN_H);
    const main = paths.find((path) => path.generation === 0);
    const end = main?.points.at(-1);
    expect(main?.points[0]?.[1]).toBeLessThan(0);
    expect(end?.[0]).toBeCloseTo(STRIKE.screenX * SCREEN_W);
    expect(end?.[1]).toBeCloseTo(STRIKE.screenY * SCREEN_H);
    expect(paths.some((path) => path.generation > 0)).toBe(true);
  });
});
