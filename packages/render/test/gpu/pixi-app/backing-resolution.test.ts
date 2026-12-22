import { describe, expect, it } from 'vitest';
import {
  AUTO_UPSCALE_RATIO,
  backingResolutionFor,
  resolveBackingDensity,
  windowResolutionFor,
  worldUpscaleFor,
} from '../../../src/gpu/pixi-app/pixi-app.js';

describe('backingResolutionFor', () => {
  it('preserves fractional display density without a compositor downscale', () => {
    for (const dpr of [0.8, 1.25, 1.5, 1.75, 2.5, 2.0000004]) {
      expect(backingResolutionFor(dpr)).toBe(dpr);
      expect(windowResolutionFor(dpr, 1)).toBe(dpr);
    }
  });
});

describe('windowResolutionFor', () => {
  it('multiplies the device density by the render scale', () => {
    expect(windowResolutionFor(1, 1)).toBe(1);
    expect(windowResolutionFor(1, 0.5)).toBe(0.5);
    expect(windowResolutionFor(2, 0.75)).toBe(1.5);
    expect(windowResolutionFor(1.5, 2)).toBe(3);
  });
});

describe('windowResolutionFor at whole density', () => {
  it('draws one texel per whole step of the ratio, so the upscale repeats exact squares', () => {
    expect(windowResolutionFor(2, 1, 'whole')).toBe(1);
    expect(windowResolutionFor(3, 1, 'whole')).toBe(1);
    expect(windowResolutionFor(2.5, 1, 'whole')).toBe(1.25);
    expect(windowResolutionFor(1.9999999, 1, 'whole')).toBeCloseTo(1, 6);
  });

  it('keeps a ratio under 2 native, having no whole factor to divide by', () => {
    for (const dpr of [1, 1.25, 1.5, 1.75]) expect(windowResolutionFor(dpr, 1, 'whole')).toBe(dpr);
  });

  it('stays native under any render scale but 1, where no whole divisor gives squares', () => {
    expect(windowResolutionFor(2, 1.5, 'whole')).toBe(3);
  });
});

describe('the upscaling densities', () => {
  it('keep the backing store native and draw the world at the render scale', () => {
    expect(windowResolutionFor(2, 1, 'sharp')).toBe(2);
    expect(worldUpscaleFor('xbr', 1)).toEqual({ filter: 'xbr', resolution: 1 });
    expect(worldUpscaleFor('sharp', 1.5)).toEqual({ filter: 'sharp', resolution: 1.5 });
  });
});

describe('resolveBackingDensity', () => {
  it('draws natively under auto below the upscale ratio', () => {
    expect(resolveBackingDensity('auto', 1, 1, true)).toBe('native');
    expect(resolveBackingDensity('auto', 1.25, 1, true)).toBe('native');
    expect(resolveBackingDensity('auto', 2, 0.5, true)).toBe('native');
    expect(resolveBackingDensity('auto', Number.NaN, 1, true)).toBe('native');
  });

  it('upscales under auto from the ratio on, keeping the filter choice', () => {
    expect(AUTO_UPSCALE_RATIO).toBe(1.5);
    expect(resolveBackingDensity('auto', 1.5, 1, true)).toBe('xbr');
    expect(resolveBackingDensity('auto', 2, 1, true)).toBe('xbr');
    expect(resolveBackingDensity('auto', 1.25, 1.2, true)).toBe('xbr');
    expect(resolveBackingDensity('auto', 2, 1, false)).toBe('sharp');
    expect(resolveBackingDensity('auto', 1, 1.5, false)).toBe('sharp');
  });
});
