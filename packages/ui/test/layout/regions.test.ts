import { describe, expect, it } from 'vitest';
import { NAV_BEAM_H, NAV_BEAM_W, navBeamRect } from '../../src/layout/nav-beam.js';
import {
  centralRegion,
  centralWindowBox,
  centralWindowOrigin,
  WINDOW_REGION_TOP,
} from '../../src/layout/regions.js';

/** The reference viewport at 100%: 1280 × 720 design px. */
const SCREEN = { width: 1280, height: 720 };

/** The lowest y a central window reaches: the region's foot, above the beam. */
function regionFloor(screen: { width: number; height: number }): number {
  const region = centralRegion(screen, 1);
  return region.y + region.h;
}

describe('navigation beam', () => {
  it('centres the beam on the bottom edge at its design size times the UI scale', () => {
    for (const scale of [1, 2]) {
      const beam = navBeamRect(SCREEN, scale);
      expect(beam).toMatchObject({ w: NAV_BEAM_W * scale, h: NAV_BEAM_H * scale });
      expect(2 * beam.x + beam.w).toBe(SCREEN.width);
      expect(beam.y + beam.h).toBe(SCREEN.height);
    }
  });
});

describe('central window region', () => {
  it('centres a window on the screen, on the axis the beam sits on', () => {
    expect(centralWindowOrigin(SCREEN, 1, 400)).toEqual({ x: 440, y: WINDOW_REGION_TOP });
    const beam = navBeamRect(SCREEN, 1);
    expect(centralWindowOrigin(SCREEN, 1, beam.w).x).toBe(beam.x);
    const narrow = { width: 900, height: 600 };
    expect(centralWindowOrigin(narrow, 1, 500)).toEqual({ x: 200, y: WINDOW_REGION_TOP });
    expect(centralWindowOrigin(narrow, 1, 1000).x).toBe(0);
  });

  it('gives a central window the region height to grow into', () => {
    const box = centralWindowBox(SCREEN, 1, 640, null);
    expect(box.y).toBe(WINDOW_REGION_TOP);
    expect(box.y + box.maxHeight).toBe(regionFloor(SCREEN));
  });
});
