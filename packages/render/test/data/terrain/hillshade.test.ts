import { BRIGHTNESS_NEUTRAL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { composeShadingLane } from '../../../src/data/terrain/index.js';

/** A 3×3 ramp rising left → right: its surface faces west (the normal tilts −x, toward the NW
 *  light), so it shades brighter than flat; the gradient is purely +x, so rows are identical. */
const RAMP_3X3 = [0, 8, 16, 0, 8, 16, 0, 8, 16];

describe('composeShadingLane', () => {
  it('returns the brightness lane unchanged when there is no elevation', () => {
    const embr = Uint8Array.of(100, 127, 200, 0);
    const lane = composeShadingLane(embr, undefined, 2, 2);
    expect(lane).toEqual(embr);
    // A lane of its own: an edit recomposes it in place, never the caller's brightness lane.
    expect(lane).not.toBe(embr);
    expect(composeShadingLane(undefined, undefined, 2, 2)).toBeUndefined();
  });

  it('returns the brightness lane unchanged on a flat map (no relief to shade)', () => {
    const embr = Uint8Array.of(100, 127, 200, 130);
    const flat = [5, 5, 5, 5];
    const lane = composeShadingLane(embr, flat, 2, 2);
    expect(lane).toEqual(embr);
    expect(lane).not.toBe(embr);
    expect(composeShadingLane(undefined, flat, 2, 2)).toBeUndefined();
  });

  it('accents the brightness lane: brighter on a slope facing the light, darker facing away', () => {
    const embr = new Array<number>(9).fill(BRIGHTNESS_NEUTRAL);
    const lit = composeShadingLane(embr, RAMP_3X3, 3, 3);
    // Every row is identical: the gradient is purely +x.
    expect(lit?.[4]).toBeGreaterThan(BRIGHTNESS_NEUTRAL);
    expect(lit?.[1]).toBe(lit?.[4]);
    // Mirror ramp (rises right → left): its surface faces east, away from the NW light.
    const mirrored = [16, 8, 0, 16, 8, 0, 16, 8, 0];
    expect(composeShadingLane(embr, mirrored, 3, 3)?.[4]).toBeLessThan(BRIGHTNESS_NEUTRAL);
  });

  it('leaves a grid without a brightness lane unshaded, whatever its relief', () => {
    expect(composeShadingLane(undefined, RAMP_3X3, 3, 3)).toBeUndefined();
  });

  it('clamps the composed lane into the byte range', () => {
    const embr = new Array<number>(9).fill(250);
    const mirrored = [64, 32, 0, 64, 32, 0, 64, 32, 0]; // steep lit slope on a near-white bake
    const lane = composeShadingLane(embr, mirrored, 3, 3);
    for (const v of lane ?? []) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(255);
    }
  });
});
