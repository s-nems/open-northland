import { describe, expect, it } from 'vitest';
import { rampFit, writeHeightUv } from '../../../../src/entries/editor/layers/heights.js';
import type { HeightRange } from '../../../../src/entries/editor/layers/land-heights.js';

/** Land from 20 to 60, half of it at 40 or lower: the ramp unbent. */
const EVEN: HeightRange = { low: 20, middle: 40, high: 60, below: true, above: true };

/** Where a vertex of `height` and `water` samples the wash of `range`. */
function sample(height: number, water = 0, range = EVEN): [number, number] {
  const uv = new Float32Array(2);
  writeHeightUv(height, water, rampFit(range), uv, 0);
  return [uv[0] ?? Number.NaN, uv[1] ?? Number.NaN];
}

describe('the „Wysokości” wash', () => {
  it("runs along the ramp between the range's ends and holds at an end past them", () => {
    const [low] = sample(20);
    const [middle] = sample(40);
    const [high] = sample(60);
    expect(low).toBeLessThan(middle);
    expect(middle).toBeCloseTo((low + high) / 2);
    expect(sample(0)[0]).toBe(low);
    expect(sample(250)[0]).toBe(high);
  });

  it("gives the land's middle height the ramp's middle colour, bent no more than its limit", () => {
    const [low] = sample(20);
    const [high] = sample(60);
    const lowland = { ...EVEN, middle: 25 };
    expect(sample(25, 0, lowland)[0]).toBeCloseTo((low + high) / 2);
    expect(sample(30, 0, lowland)[0]).toBeGreaterThan(sample(25, 0, lowland)[0]);
    // Land all but at the low end bends the ramp only to its limit.
    expect(sample(21, 0, { ...EVEN, middle: 20.1 })[0]).toBeLessThan((low + high) / 2);
  });

  it('samples the clear row over water and halfway on a cell of shore, at the same place along the ramp', () => {
    const [u, land] = sample(30);
    const [waterU, water] = sample(30, 1);
    const [, shore] = sample(30, 0.5);
    expect(waterU).toBe(u);
    expect(water).toBeGreaterThan(land);
    expect(shore).toBeCloseTo((land + water) / 2);
  });

  it("gives land of one height the ramp's middle colour", () => {
    const flat = { low: 50, middle: 50, high: 50, below: false, above: false };
    expect(sample(50, 0, flat)[0]).toBeCloseTo((sample(20)[0] + sample(60)[0]) / 2);
  });

  it('bends the ramp as far as it goes for land all at its low end', () => {
    const [low] = sample(20);
    const [high] = sample(60);
    const crowded = { ...EVEN, middle: 20 };
    expect(sample(21, 0, crowded)[0]).toBeGreaterThan(sample(21)[0]);
    expect(sample(30, 0, crowded)[0]).toBeLessThan((low + high) * 0.75);
  });
});
