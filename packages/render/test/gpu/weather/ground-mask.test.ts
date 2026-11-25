import { describe, expect, it } from 'vitest';
import { makeElevationField, NO_WATER } from '../../../src/data/terrain/index.js';
import { buildGroundMask } from '../../../src/gpu/weather/ground-mask.js';

describe('buildGroundMask', () => {
  it("holds each cell's elevation byte as its lift, whatever the map's highest ground", () => {
    const width = 3;
    const elevation = [0, 17, 250, 99, 3, 128];
    const mask = buildGroundMask(width, 2, NO_WATER, makeElevationField(elevation, width, 2));
    const lift = elevation.map((_, cell) => {
      const row = Math.floor(cell / width);
      return mask.data[(row * mask.texWidth + (cell % width)) * 2 + 1];
    });
    expect(lift).toEqual(elevation);
  });
});
