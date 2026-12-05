import type { GroundPlan } from './blank-map.js';
import { HEIGHT_RANGE, noiseAmount } from './height-stroke.js';

/** A ground's height on a map: the middle it lies at and how far it rises and falls round it. */
interface GroundHeight {
  readonly middle: number;
  readonly swing: number;
}

/**
 * The height each material lies at on the pack's maps: the median of its vertices, and half the span
 * between their 10th and 90th percentiles, measured over the 227 terrains of the pack's maps and
 * sub-maps. The materials no shipped map holds take the measured one they look like. The original's
 * data file `edit/mapgeneration/patternprioritys.cif` gives each ground of a plan picture a height
 * (key `Height`), ranked as measured here: water lowest, then beach, mud and swamp, the deserts, the
 * meadows and stony desert, mountain and snow highest. That its editor raises a plan picture's map by
 * it, and on what scale and relief, is unconfirmed against the running original; these are the measured
 * heights.
 */
const MEASURED: Readonly<Record<string, GroundHeight>> = {
  'water 2x2': { middle: 5, swing: 7 },
  'water all': { middle: 5, swing: 7 },
  'water shallow': { middle: 9, swing: 8 },
  'water bright': { middle: 9, swing: 8 },
  'sand 2x2': { middle: 15, swing: 11 },
  'sandNosound 2x2': { middle: 13, swing: 10 },
  sand: { middle: 26, swing: 7 },
  'mud 2x2': { middle: 14, swing: 16 },
  'swamp 1x1': { middle: 13, swing: 11 },
  'lava 1x1': { middle: 1, swing: 20 },
  'desertBrown a': { middle: 16, swing: 19 },
  'desertBrown b': { middle: 17, swing: 17 },
  'desertBrown c': { middle: 20, swing: 14 },
  'desertBrown d': { middle: 23, swing: 19 },
  'desertBrown 3x3': { middle: 27, swing: 13 },
  'desertStone 3x3': { middle: 29, swing: 20 },
  'desertStone oracle': { middle: 26, swing: 37 },
  'desertStone underworld': { middle: 27, swing: 18 },
  'plaster 1x1': { middle: 26, swing: 30 },
  'meadow green': { middle: 31, swing: 18 },
  'meadow dark': { middle: 27, swing: 16 },
  'meadow MegaDark': { middle: 37, swing: 20 },
  'mountain 3x3': { middle: 83, swing: 75 },
  'mountain all': { middle: 38, swing: 36 },
  'snow 2x2': { middle: 71, swing: 73 },
  'snow buildable 2x2': { middle: 41, swing: 21 },
  'ice 2x2': { middle: 34, swing: 45 },
  misc: { middle: 0, swing: 16 },
};
const LOOKS_LIKE: Readonly<Record<string, string>> = {
  'moss 2x2': 'meadow green',
  'heath 2x2': 'meadow green',
  'tundra 2x2': 'meadow green',
  'dirtySnow 2x2': 'snow buildable 2x2',
  'redEarth 2x2': 'desertStone 3x3',
  'crackedClay 2x2': 'desertStone 3x3',
  'pebbles 2x2': 'desertStone 3x3',
  'ash 2x2': 'desertStone 3x3',
};
/** A material neither table names lies as the commonest one does. */
const COMMONEST = 'meadow green';

/** The cells between the points of the relief's pattern: hills about this wide. An editor design value. */
const HILL_CELLS = 12;
/** How far the relief's pattern swings each way at a point, before a ground's swing scales it. */
const PATTERN_SWING = 1000;
/** How many cells either side a pass of the softening box reaches, and how many passes it takes: two
 *  passes of two cells turn a ground's border into a slope about eight cells wide. Editor design values. */
const SOFTEN_REACH = 2;
const SOFTEN_PASSES = 2;

function heightOf(material: string): GroundHeight {
  const fallback = MEASURED[COMMONEST] ?? { middle: 0, swing: 0 };
  return MEASURED[material] ?? MEASURED[LOOKS_LIKE[material] ?? COMMONEST] ?? fallback;
}

/** The smooth relief pattern of `seed` at cell `(column, row)`, -1 to 1. */
function reliefAt(seed: number, gridWidth: number, column: number, row: number): number {
  const gx = column / HILL_CELLS;
  const gy = row / HILL_CELLS;
  const x = Math.floor(gx);
  const y = Math.floor(gy);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const sx = smooth(gx - x);
  const sy = smooth(gy - y);
  const at = (px: number, py: number) => noiseAmount(seed, py * gridWidth + px, PATTERN_SWING);
  const top = at(x, y) + (at(x + 1, y) - at(x, y)) * sx;
  const bottom = at(x, y + 1) + (at(x + 1, y + 1) - at(x, y + 1)) * sx;
  return (top + (bottom - top) * sy) / PATTERN_SWING;
}

/** `heights` of a `width x height` grid, each averaged with those {@link SOFTEN_REACH} either side of it
 *  along its row (`across`) or its column. */
function softenAlong(
  heights: Float64Array<ArrayBuffer>,
  width: number,
  height: number,
  across: boolean,
): Float64Array<ArrayBuffer> {
  const out = new Float64Array(heights.length);
  const [lines, length] = across ? [height, width] : [width, height];
  const index = (line: number, at: number) => (across ? line * width + at : at * width + line);
  for (let line = 0; line < lines; line++) {
    for (let at = 0; at < length; at++) {
      let sum = 0;
      let count = 0;
      for (
        let near = Math.max(0, at - SOFTEN_REACH);
        near <= Math.min(length - 1, at + SOFTEN_REACH);
        near++
      ) {
        sum += heights[index(line, near)] ?? 0;
        count++;
      }
      out[index(line, at)] = sum / count;
    }
  }
  return out;
}

/**
 * The heights of the cells of `plan`, row by row: each cell at its material's measured height, raised
 * and lowered by a relief of hills about {@link HILL_CELLS} wide by that material's swing, then
 * softened so one ground slopes into the next. The same `seed` gives the same relief. Heights stay in
 * the tools' range. It costs a few passes over the cells.
 */
export function pictureRelief(plan: GroundPlan, seed: number): Uint8Array {
  const { width, height } = plan.size;
  const grounds = plan.names.map(heightOf);
  const gridWidth = Math.ceil(width / HILL_CELLS) + 2;
  let heights = new Float64Array(width * height);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const cell = row * width + column;
      const ground = grounds[plan.cells[cell] ?? 0] ?? { middle: 0, swing: 0 };
      heights[cell] = ground.middle + ground.swing * reliefAt(seed, gridWidth, column, row);
    }
  }
  for (let pass = 0; pass < SOFTEN_PASSES; pass++) {
    heights = softenAlong(softenAlong(heights, width, height, true), width, height, false);
  }
  const { least, most } = HEIGHT_RANGE;
  return Uint8Array.from(heights, (value) => Math.min(most, Math.max(least, Math.round(value))));
}
