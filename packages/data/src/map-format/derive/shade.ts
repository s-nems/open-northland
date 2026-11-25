import { BRIGHTNESS_NEUTRAL, SHADE_MAX } from '../../schema/maps/terrain/layers.js';
import { type GroundLanes, type GroundTable, patternGrounds } from './ground.js';

/** The weight of the fall from a cell to the cell two rows below and one column west. */
const FALL_WEIGHT = 3;
/** The weight of the rise from west of a cell's south-west neighbour to the cell two rows below it. */
const SIDE_WEIGHT = 1;
/** The shade a step of the weighted difference adds, as a fraction. */
const GAIN_NUMERATOR = 3;
const GAIN_DENOMINATOR = 2;
/** Beyond either knee every `KNEE_COMPRESSION` steps of shade count as one. */
const BRIGHT_KNEE = 200;
const DARK_KNEE = 60;
const KNEE_COMPRESSION = 4;
const SHADE_MIN = 4;
/** The shade of a cell beside the map's border, which fades the border to black. */
const BORDER_SHADE = 0;

/** What the shading rule reads of a map. */
export interface ShadeSource {
  readonly width: number;
  readonly height: number;
  readonly elevation: ArrayLike<number>;
  readonly ground: GroundLanes;
}

/**
 * The shading rule of `terrain`: the slope shade of the cell at a column and row, a weighted
 * difference of the heights below the cell, scaled around {@link BRIGHTNESS_NEUTRAL} and compressed
 * beyond two knees. A cell is {@link BORDER_SHADE} when one of the six triangles at its vertex is of
 * logic type 0 or lies off the map, or a height it reads does; original maps keep a void frame
 * between their land and the map's edge. Every answer reads the lanes as they then stand, but through
 * the pattern dictionary as it stood when the rule was made: a dictionary that gained a name needs a
 * new rule.
 */
export function shadeRule(terrain: ShadeSource, table: GroundTable): (column: number, row: number) => number {
  const { width, height, elevation, ground } = terrain;
  const border = patternGrounds(ground, table).map((g) => g.border);
  const onBorder = (lane: ArrayLike<number>, column: number, row: number): boolean =>
    column < 0 ||
    row < 0 ||
    column >= width ||
    row >= height ||
    border[lane[row * width + column] ?? 0] !== false;
  const heightAt = (column: number, row: number): number => elevation[row * width + column] ?? 0;
  return (column, row) => {
    // Odd rows sit half a cell east, so the row above meets this vertex from column `column + west`.
    const west = -((row - 1) & 1);
    const westOfSouthWest = (row & 1) - 2;
    if (
      column + westOfSouthWest < 0 ||
      row + 2 >= height ||
      onBorder(ground.a, column, row) ||
      onBorder(ground.b, column, row) ||
      onBorder(ground.b, column - 1, row) ||
      onBorder(ground.a, column + west, row - 1) ||
      onBorder(ground.b, column + west, row - 1) ||
      onBorder(ground.a, column + west + 1, row - 1)
    )
      return BORDER_SHADE;
    return shadeOfSlope(
      FALL_WEIGHT * (heightAt(column, row) - heightAt(column - 1, row + 2)) +
        SIDE_WEIGHT * (heightAt(column, row + 2) - heightAt(column + westOfSouthWest, row + 1)),
    );
  };
}

/**
 * The slope shade of every cell, row-major, by {@link shadeRule}. Observation: the rule gives every
 * cell of the 179 content maps the `embr` value it stores, and of the 130 owned `map.dat` files all
 * but one, which differs in 15 rows above its bottom edge.
 */
export function shadeLane(terrain: ShadeSource, table: GroundTable): Uint8Array {
  const { width, height } = terrain;
  const shadeAt = shadeRule(terrain, table);
  const out = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) out[row * width + column] = shadeAt(column, row);
  }
  return out;
}

/** The shade of a cell whose weighted height difference is `slope`. */
function shadeOfSlope(slope: number): number {
  let shade = BRIGHTNESS_NEUTRAL + Math.trunc((GAIN_NUMERATOR * slope) / GAIN_DENOMINATOR);
  if (shade > BRIGHT_KNEE) shade = BRIGHT_KNEE + Math.trunc((shade - BRIGHT_KNEE) / KNEE_COMPRESSION);
  else if (shade < DARK_KNEE) shade = DARK_KNEE - Math.trunc((DARK_KNEE - shade) / KNEE_COMPRESSION);
  return Math.min(SHADE_MAX, Math.max(SHADE_MIN, shade));
}
