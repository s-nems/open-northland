import { BRIGHTNESS_NEUTRAL } from '@open-northland/data';
import { TILE_HALF_H, TILE_HALF_W } from '../projection/index.js';
import type { CellBox } from './cell-box.js';
import { clampedCellAt } from './cell-field.js';
import { elevationLiftPerUnit } from './elevation.js';

/**
 * Slope hillshading from the map's elevation lane - an Open Northland enhancement, not an original
 * mechanism. It stands in as the whole lane on a map without `embr`, and only accents an `embr` map at
 * {@link HILLSHADE_ENHANCE} so the bake stays the faithful signal. Light direction, slope exaggeration
 * and enhance strength are all named approximations, not measured values.
 */

/**
 * The fixed light direction in screen space (+x right, +y down, +z out of the ground plane), pointing
 * from the surface toward the light - upper-left, consistent with the baked cast-shadow art. Stored
 * unnormalized.
 */
const HILLSHADE_LIGHT = { x: -0.6, y: -0.45, z: 0.7 } as const;
const LIGHT_LENGTH = Math.hypot(HILLSHADE_LIGHT.x, HILLSHADE_LIGHT.y, HILLSHADE_LIGHT.z);
const LIGHT_X = HILLSHADE_LIGHT.x / LIGHT_LENGTH;
const LIGHT_Y = HILLSHADE_LIGHT.y / LIGHT_LENGTH;
const LIGHT_Z = HILLSHADE_LIGHT.z / LIGHT_LENGTH;

/**
 * Multiplier on the geometric slope before shading: the true projected slopes are shallow (a steep
 * 8-unit/cell rise is only ~0.14 px/px) and would shade invisibly.
 */
const SLOPE_EXAGGERATION = 8;

/** World px per elevation unit over world px per neighbouring cell - the projected slope, exaggerated. */
const SLOPE_X = (elevationLiftPerUnit() / (2 * TILE_HALF_W)) * SLOPE_EXAGGERATION;
const SLOPE_Y = (elevationLiftPerUnit() / (2 * TILE_HALF_H)) * SLOPE_EXAGGERATION;

/** How strongly the hillshade accents a map that already carries the baked `embr` plane (0 = off,
 *  1 = full hillshade on top of the bake). */
const HILLSHADE_ENHANCE = 0.35;

/** Clamp of the relative hillshade multiplier (flat = 1), keeping extreme synthetic slopes readable. */
const HILLSHADE_MIN = 0.55;
const HILLSHADE_MAX = 1.45;

/**
 * Compose the per-cell shading lane the ground and the anchored sprites multiply by: row-major, u8-range,
 * neutral at {@link BRIGHTNESS_NEUTRAL}, or `undefined` when there is nothing to shade with at all. The
 * lane is always a new array, never the brightness lane it was composed from.
 */
export function composeShadingLane(
  brightness: readonly number[] | undefined,
  elevation: readonly number[] | undefined,
  width: number,
  height: number,
): number[] | undefined {
  const cells = width * height;
  if (elevation === undefined || elevation.length !== cells || cells === 0) return brightness?.slice();
  const relative = hillshadeField(elevation, width, height);
  if (relative === null) return brightness?.slice();
  const out = new Array<number>(cells);
  if (brightness === undefined || brightness.length !== cells) {
    for (let i = 0; i < cells; i++) {
      out[i] = clampByte(BRIGHTNESS_NEUTRAL * (relative[i] ?? 1));
    }
    return out;
  }
  for (let i = 0; i < cells; i++) out[i] = accented(brightness[i] ?? BRIGHTNESS_NEUTRAL, relative[i] ?? 1);
  return out;
}

/**
 * Recompose `box`'s cells of a lane {@link composeShadingLane} made from the map's `brightness` lane,
 * writing them into `lane` after the brightness or elevation lane changed there. A flat cell keeps its
 * brightness, as a whole flat map does.
 */
export function composeShadingBox(
  lane: number[],
  brightness: readonly number[],
  elevation: readonly number[] | undefined,
  width: number,
  height: number,
  box: CellBox,
): void {
  const at =
    elevation !== undefined && elevation.length === width * height
      ? clampedCellAt(elevation, width, height)
      : undefined;
  for (let row = box.minRow; row <= box.maxRow; row++) {
    for (let col = box.minCol; col <= box.maxCol; col++) {
      const cell = row * width + col;
      const value = brightness[cell] ?? BRIGHTNESS_NEUTRAL;
      lane[cell] = at === undefined ? value : accented(value, relativeHillshade(at, col, row));
    }
  }
}

function accented(brightness: number, relative: number): number {
  return clampByte(brightness * (1 + HILLSHADE_ENHANCE * (relative - 1)));
}

function clampByte(v: number): number {
  const r = Math.round(v);
  return r < 0 ? 0 : r > 255 ? 255 : r;
}

/**
 * The relative hillshade multiplier per cell (flat ground = 1), or `null` when the lane is entirely
 * flat.
 */
function hillshadeField(
  elevation: readonly number[],
  width: number,
  height: number,
): readonly number[] | null {
  const at = clampedCellAt(elevation, width, height);
  const out = new Array<number>(width * height);
  let anySlope = false;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (at(col + 1, row) !== at(col - 1, row) || at(col, row + 1) !== at(col, row - 1)) anySlope = true;
      out[row * width + col] = relativeHillshade(at, col, row);
    }
  }
  return anySlope ? out : null;
}

/** A cell's hillshade relative to flat ground: central-difference gradient in world px, Lambert against
 *  {@link HILLSHADE_LIGHT}. */
function relativeHillshade(at: (col: number, row: number) => number, col: number, row: number): number {
  const gx = ((at(col + 1, row) - at(col - 1, row)) / 2) * SLOPE_X;
  const gy = ((at(col, row + 1) - at(col, row - 1)) / 2) * SLOPE_Y;
  // Surface normal of z = -lift (screen y grows downward, lift subtracts): n = (-gx, -gy, 1).
  const invLen = 1 / Math.hypot(gx, gy, 1);
  const dot = (-gx * LIGHT_X - gy * LIGHT_Y + LIGHT_Z) * invLen;
  // Relative to flat ground (n = +z, dot = lz), so flat cells stay exactly neutral.
  const relative = Math.max(0, dot) / LIGHT_Z;
  return Math.min(HILLSHADE_MAX, Math.max(HILLSHADE_MIN, relative));
}
