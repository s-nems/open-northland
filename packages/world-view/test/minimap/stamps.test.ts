import { describe, expect, it } from 'vitest';
import { type DotRaster, MARKER_SIZE_SCALES, type MinimapMark, stampMark } from '../../src/minimap/stamps.js';

const SIDE = 24;
const CENTRE = SIDE / 2;
const COLOUR = 0x3366cc;

const OWNED_MARKS = ['civilian', 'soldier', 'building', 'vehicle', 'signpost', 'roadSite'] as const;
const ALL_MARKS = [...OWNED_MARKS, 'hero', 'animal', 'road'] as const;
/** Painted colours other than the fill, per mark: a hero wears a gold ring between dark rims. */
const RIM_COLOURS_OF = (mark: MinimapMark): number =>
  mark === 'hero' ? 2 : mark === 'animal' || mark === 'road' ? 0 : 1;

function stamped(
  mark: MinimapMark,
  pxPerMinimapPx = 2,
  cx = CENTRE,
  cy = CENTRE,
  markerScale = 1,
): DotRaster {
  const raster = { rgba: new Uint8Array(SIDE * SIDE * 4), width: SIDE, height: SIDE };
  stampMark(raster, cx, cy, mark, COLOUR, pxPerMinimapPx, markerScale);
  return raster;
}

function colourAt(raster: DotRaster, x: number, y: number): number | null {
  const o = (y * raster.width + x) * 4;
  if (raster.rgba[o + 3] === 0) return null;
  return ((raster.rgba[o] ?? 0) << 16) | ((raster.rgba[o + 1] ?? 0) << 8) | (raster.rgba[o + 2] ?? 0);
}

function painted(raster: DotRaster, colour?: number): number {
  let count = 0;
  for (let y = 0; y < raster.height; y++)
    for (let x = 0; x < raster.width; x++) {
      const at = colourAt(raster, x, y);
      if (at !== null && (colour === undefined || at === colour)) count++;
    }
  return count;
}

/** The painted colours other than the fill. */
function rimColours(raster: DotRaster): Set<number> {
  const colours = new Set<number>();
  for (let y = 0; y < raster.height; y++)
    for (let x = 0; x < raster.width; x++) {
      const at = colourAt(raster, x, y);
      if (at !== null && at !== COLOUR) colours.add(at);
    }
  return colours;
}

describe('stampMark', () => {
  it('paints a mark in two parts, rims then fills, that together make the whole mark', () => {
    for (const mark of ALL_MARKS) {
      const whole = stamped(mark);
      const parts = { rgba: new Uint8Array(SIDE * SIDE * 4), width: SIDE, height: SIDE };
      stampMark(parts, CENTRE, CENTRE, mark, COLOUR, 2, 1, 'rims');
      expect(painted(parts, COLOUR), mark).toBe(0);
      stampMark(parts, CENTRE, CENTRE, mark, COLOUR, 2, 1, 'fills');
      expect(parts.rgba, mark).toEqual(whole.rgba);
    }
    // A neighbour's rim stamped later would cut into this fill; stamped first, the fill covers it.
    const crowd = { rgba: new Uint8Array(SIDE * SIDE * 4), width: SIDE, height: SIDE };
    for (const part of ['rims', 'fills'] as const)
      for (const dx of [0, 3]) stampMark(crowd, CENTRE + dx, CENTRE, 'civilian', COLOUR, 2, 1, part);
    expect(painted(crowd, COLOUR)).toBe(2 * painted(stamped('civilian'), COLOUR) - 1 * 4);
  });

  it('keeps every mark at least one px when zoomed far in, and clips at the edges', () => {
    for (const mark of ALL_MARKS) {
      const tiny = stamped(mark, 0.01, CENTRE, CENTRE, MARKER_SIZE_SCALES.small);
      expect(painted(tiny, COLOUR), mark).toBeGreaterThan(0);
      expect(rimColours(tiny).size, mark).toBe(RIM_COLOURS_OF(mark));
      expect(() => stamped(mark, 2, -1, SIDE)).not.toThrow();
    }
    expect(painted(stamped('building', 2, -10, -10))).toBe(0);
  });
});
