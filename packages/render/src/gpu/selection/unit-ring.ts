import type { Graphics } from 'pixi.js';
import { TILE_HALF_H, TILE_HALF_W } from '../../data/projection/index.js';
import type { SelectionEllipse } from '../../data/sprites/atlas.js';
import type { EntityBounds } from '../sprite-pool/index.js';

// Artistic choice: an unfilled ellipse, with a stronger front and a dark contrasting edge.
const IVORY = 0xf2e8c9;
const EDGE = 0x14211b;

/** Settler feet ring half-extents (px), an artistic choice: a little tighter than the ~40 px body. */
const SETTLER_RING = { rx: 16, ry: 7 };
/** The feet ring of an animal, a signpost and the like: as wide as a ~40 px body, not the 68×76 cell
 *  diamond, which would swallow the sprite. */
const CREATURE_RING = { rx: 20, ry: 11 };
/** Fallback building ring when the sprite's real bounds aren't known yet (no sheet / just appeared). */
const BUILDING_RING = { rx: 54, ry: 30 };
/** Floor on a building ring's half-width, so even a small building reads as a building-sized marker. */
const MIN_BUILDING_RX = 28;
/** Ground-ellipse squash: a ground circle spans a cell width (2·halfW) E–W but only a row step
 *  (halfH) N–S under the staggered raster, so a flat footprint ellipse squashes by their ratio. */
const ISO_RATIO = TILE_HALF_H / (2 * TILE_HALF_W);

/** What a selection ring goes round: a settler's feet, another creature's, or a body (a building, a
 *  vehicle) whose ring fits its drawn sprite. */
export type SelectionRingBody = 'settler' | 'creature' | 'sprite';

/** The ring of `body` in feet-local world pixels: a settler's or a creature's fixed feet ellipse, or a
 *  sprite's ground ellipse as wide as its drawn `bounds` (at least `leastRx` across either way), offset
 *  when the sprite isn't centred on the feet at `feetX`. */
export function selectionEllipseOf(
  body: SelectionRingBody,
  bounds: EntityBounds | undefined,
  feetX: number,
  leastRx = MIN_BUILDING_RX,
): SelectionEllipse {
  if (body !== 'sprite') return { ...(body === 'settler' ? SETTLER_RING : CREATURE_RING), cx: 0, cy: 0 };
  if (bounds !== undefined) {
    const rx = Math.max(leastRx, (bounds.maxX - bounds.minX) / 2);
    return { rx, ry: rx * ISO_RATIO, cx: (bounds.minX + bounds.maxX) / 2 - feetX, cy: 0 };
  }
  return { rx: BUILDING_RING.rx, ry: BUILDING_RING.ry, cx: 0, cy: 0 };
}

/** Geometry stays in world pixels; line weights and focus marks stay in logical screen pixels. */
export function drawUnitSelectionRing(
  g: Graphics,
  ellipse: SelectionEllipse,
  zoom: number,
  focus: boolean,
  ringColor = IVORY,
  weight = 1,
): void {
  const { cx, cy, rx, ry } = ellipse;
  if (focus) {
    for (const side of [-1, 1]) {
      const x = cx + side * (rx + 4 / zoom);
      for (const [width, color] of [
        [3, EDGE],
        [1.2, ringColor],
      ] as const) {
        g.moveTo(x + (side * 2) / zoom, cy - 3 / zoom)
          .lineTo(x, cy)
          .lineTo(x + (side * 2) / zoom, cy + 3 / zoom)
          .stroke({ width: width / zoom, color, cap: 'round', join: 'round' });
      }
    }
    return;
  }
  // Clockwise from left to right is the rear half; right to left is the nearer half.
  for (const [side, width, color, alpha] of [
    [-1, 2.6, EDGE, 0.55],
    [1, 3.25, EDGE, 0.8],
    [-1, 1.1, ringColor, 0.55],
    [1, 1.6, ringColor, 1],
  ] as const) {
    g.moveTo(cx + side * rx, cy)
      .arcToSvg(rx, ry, 0, 0, 1, cx - side * rx, cy)
      .stroke({ width: (width * weight) / zoom, color, alpha, cap: 'butt' });
  }
}
