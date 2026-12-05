import { type BlankMapMaker, type GroundPlan, plannedMap } from './blank-map.js';
import type { GroundRules } from './ground-rules.js';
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
 * meadows and stony desert, mountain and snow highest; only lava, there
 * above water, lies lower on the maps. That its editor raises a plan picture's map by
 * it, and on what scale and relief, is unconfirmed against the running original; these are the measured
 * heights.
 */
const MEASURED: Readonly<Record<string, GroundHeight>> = {
  'water 2x2': { middle: 5, swing: 7 },
  'water all': { middle: 0, swing: 5 },
  'water shallow': { middle: 9, swing: 8 },
  'water bright': { middle: 16, swing: 13 },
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
const NO_HEIGHT: GroundHeight = { middle: 0, swing: 0 };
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
  return MEASURED[material] ?? MEASURED[LOOKS_LIKE[material] ?? COMMONEST] ?? NO_HEIGHT;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** The smooth relief pattern of `seed` over a `width x height` grid of cells, -1 to 1: value noise
 *  drawn once per point {@link HILL_CELLS} apart and eased between them. */
function reliefPattern(seed: number, width: number, height: number): Float64Array<ArrayBuffer> {
  const gridWidth = Math.ceil(width / HILL_CELLS) + 2;
  const gridHeight = Math.ceil(height / HILL_CELLS) + 2;
  const points = Float64Array.from(
    { length: gridWidth * gridHeight },
    (_, at) => noiseAmount(seed, at, PATTERN_SWING) / PATTERN_SWING,
  );
  const pattern = new Float64Array(width * height);
  for (let row = 0; row < height; row++) {
    const y = Math.floor(row / HILL_CELLS);
    const sy = smooth(row / HILL_CELLS - y);
    for (let column = 0; column < width; column++) {
      const x = Math.floor(column / HILL_CELLS);
      const sx = smooth(column / HILL_CELLS - x);
      const at = y * gridWidth + x;
      const topLeft = points[at] ?? 0;
      const bottomLeft = points[at + gridWidth] ?? 0;
      const top = topLeft + ((points[at + 1] ?? 0) - topLeft) * sx;
      const bottom = bottomLeft + ((points[at + gridWidth + 1] ?? 0) - bottomLeft) * sx;
      pattern[row * width + column] = top + (bottom - top) * sy;
    }
  }
  return pattern;
}

/** `heights` of a `width x height` grid, each averaged with those {@link SOFTEN_REACH} either side of it
 *  along its row (`across`) or its column, as a window whose sum slides along the line. */
function softenAlong(
  heights: Float64Array<ArrayBuffer>,
  width: number,
  height: number,
  across: boolean,
): Float64Array<ArrayBuffer> {
  const out = new Float64Array(heights.length);
  const [lines, length, step, lineStep] = across ? [height, width, 1, width] : [width, height, width, 1];
  for (let line = 0; line < lines; line++) {
    const start = line * lineStep;
    let sum = 0;
    for (let at = 0; at < Math.min(length, SOFTEN_REACH); at++) sum += heights[start + at * step] ?? 0;
    for (let at = 0; at < length; at++) {
      const entering = at + SOFTEN_REACH;
      const leaving = at - SOFTEN_REACH - 1;
      if (entering < length) sum += heights[start + entering * step] ?? 0;
      if (leaving >= 0) sum -= heights[start + leaving * step] ?? 0;
      const count = Math.min(length - 1, entering) - Math.max(0, at - SOFTEN_REACH) + 1;
      out[start + at * step] = sum / count;
    }
  }
  return out;
}

/**
 * The heights of the cells of `plan`, row by row: each cell at its material's measured height, raised
 * and lowered by a relief of hills about {@link HILL_CELLS} wide by that material's swing, then
 * softened so one ground slopes into the next, without leaving its own measured band, so water by a
 * mountain stays low. The same `seed` gives the same relief. Heights stay in the tools' range. It
 * costs a few passes over the cells.
 */
export function pictureRelief(plan: GroundPlan, seed: number): Uint8Array {
  const { width, height } = plan.size;
  const grounds = plan.names.map(heightOf);
  const pattern = reliefPattern(seed, width, height);
  const middles = Float64Array.from(grounds, ({ middle }) => middle);
  const swings = Float64Array.from(grounds, ({ swing }) => swing);
  let heights = new Float64Array(pattern.length);
  for (let cell = 0; cell < heights.length; cell++) {
    const ground = plan.cells[cell] ?? 0;
    heights[cell] = (middles[ground] ?? 0) + (swings[ground] ?? 0) * (pattern[cell] ?? 0);
  }
  for (let pass = 0; pass < SOFTEN_PASSES; pass++) {
    heights = softenAlong(softenAlong(heights, width, height, true), width, height, false);
  }
  const { least, most } = HEIGHT_RANGE;
  const raised = new Uint8Array(heights.length);
  for (let cell = 0; cell < raised.length; cell++) {
    const ground = plan.cells[cell] ?? 0;
    const middle = middles[ground] ?? 0;
    const swing = swings[ground] ?? 0;
    const banded = Math.min(middle + swing, Math.max(middle - swing, heights[cell] ?? 0));
    raised[cell] = Math.min(most, Math.max(least, Math.round(banded)));
  }
  return raised;
}

/** A new map of the ground `picture` lays, as {@link plannedMap} gives it, raised into the
 *  {@link pictureRelief} of `seed`. Throws as {@link plannedMap} does. */
export function pictureMap(
  picture: GroundPlan,
  rules: GroundRules,
  maker: BlankMapMaker,
  seed: number,
): ReturnType<typeof plannedMap> {
  const map = plannedMap(picture, rules, maker);
  const terrain = { ...map.main.terrain, elevation: pictureRelief(picture, seed) };
  return { ...map, main: { ...map.main, terrain } };
}
