import type { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { facingHeading, fitHull, type Hull, WATER_PLANE_SQUASH } from '../../../src/data/effects/index.js';
import { NO_WATER, WaterGrid } from '../../../src/data/terrain/index.js';
import { ShipWakeLayer } from '../../../src/gpu/overlays/ship-wake-layer.js';
import type { DrawnGeometry, ShipAfloat } from '../../../src/gpu/sprite-pool/index.js';

const FACING_E = 4;
const FACING_NE = 3;
const hullOf = (keel: readonly number[] | undefined, facing = FACING_E): Hull =>
  fitHull(keel, facingHeading(facing), { bow: 0, stern: 0, beam: 0, centreline: 0 });
/** A side-on hull's keel line, left to right: a stem-post tip 60 px above the stern, then the waterline
 *  from the stern at -100 to the bow at +100, 30 screen px below the anchor amidships. */
const SIDE_KEEL = [-110, -60, -100, 0, -75, 20, -50, 30, 0, 30, 50, 30, 75, 20, 100, 0];
describe('fitHull', () => {
  it('spans a side-on hull bow to stern and lays its near side along the keel line', () => {
    const hull = hullOf(SIDE_KEEL);
    expect(hull.bow).toBeCloseTo(100);
    expect(hull.stern).toBeCloseTo(-100);
    // 30 screen px below the anchor is 30 / squash on the water plane; the post tip does not widen it.
    expect(hull.centreline + hull.beam).toBeCloseTo(30 / WATER_PLANE_SQUASH);
    // The far side, which the keel line cannot show, lies behind the hull rather than above its deck.
    expect(hull.centreline - hull.beam).toBeGreaterThan(-30 / WATER_PLANE_SQUASH);
  });
});

describe('ShipWakeLayer', () => {
  const drawnAt = (anchor: { x: number; y: number } | undefined): DrawnGeometry => ({
    boundsOf: () => undefined,
    anchorOf: () => anchor,
    keelOf: () => SIDE_KEEL,
  });
  const sailing: ShipAfloat = { ref: 3, facing: FACING_NE, sailing: true };
  const visibleMarks = (layer: ShipWakeLayer): number => {
    const root = layer.container.children[0] as Container;
    const frame = root.children[0] as Container;
    return (frame.children as Sprite[]).filter((g) => g.visible).length;
  };

  it('mints one node per drawn ship and retires it when the ship leaves the list', () => {
    const layer = new ShipWakeLayer();
    layer.draw([sailing], drawnAt({ x: 10, y: 20 }), NO_WATER, 0);
    expect(layer.container.children).toHaveLength(1);
    expect(layer.container.children[0]?.position).toMatchObject({ x: 10, y: 20 });
    layer.draw([], drawnAt({ x: 10, y: 20 }), NO_WATER, 1);
    expect(layer.container.children).toHaveLength(0);
  });

  it('draws nothing on dry land when the map has a water mask', () => {
    const land =
      WaterGrid.of(
        { patterns: ['block meadow 00', 'block water 01'], a: [1, 0, 0, 0], b: [1, 0, 0, 0] },
        2,
        2,
      )?.field ?? NO_WATER;
    const layer = new ShipWakeLayer();
    layer.draw([sailing], drawnAt({ x: 5000, y: 5000 }), land, 20);
    expect(visibleMarks(layer)).toBe(0);
  });
});
