import type { CellBox } from '@open-northland/render';

/** A cell's height is a byte (MAP-FORMAT.md, `elevation`). */
const HEIGHT_VALUES = 256;
const HIGHEST = HEIGHT_VALUES - 1;
/** A cell the count leaves out: water. */
const NOT_LAND = -1;
/** The „Wysokości” ramp spans the land between these shares of its cells, so a lone peak or pit does
 *  not squeeze the rest of the map into a few colours, and its middle colour falls where half the land
 *  lies lower. Editor design values. */
const LOW_SHARE = 0.01;
const MIDDLE_SHARE = 0.5;
const HIGH_SHARE = 0.99;

/** The heights the „Wysokości” ramp runs between, `middle` the height half the land lies at or below;
 *  `below` and `above` say some land lies past the ends. */
export interface HeightRange {
  readonly low: number;
  readonly middle: number;
  readonly high: number;
  readonly below: boolean;
  readonly above: boolean;
}

export interface LandHeights {
  /** The ramp's heights as the land now stands. */
  readonly range: HeightRange;
  /** Count the cells of `box` again as they now stand; whether the ramp's heights moved. */
  recount(box: CellBox): boolean;
}

/** The ramp's ends from the land's cells per height: the shares' heights, or the lowest and the highest
 *  where the shares meet, as on a map nearly flat; and the height half the land lies at or below. */
function rangeOf(counts: Uint32Array): HeightRange {
  let total = 0;
  for (const count of counts) total += count;
  if (total === 0) return { low: 0, middle: 0, high: 0, below: false, above: false };
  let least = -1;
  let most = -1;
  let low = -1;
  let middle = -1;
  let high = -1;
  let below = 0;
  for (let height = 0; height < HEIGHT_VALUES; height++) {
    const count = counts[height] ?? 0;
    if (count === 0) continue;
    if (least < 0) least = height;
    most = height;
    below += count;
    if (low < 0 && below > total * LOW_SHARE) low = height;
    if (middle < 0 && below >= total * MIDDLE_SHARE) middle = height;
    if (high < 0 && below >= total * HIGH_SHARE) high = height;
  }
  if (low >= high) return { low: least, middle, high: most, below: false, above: false };
  return { low, middle, high, below: least < low, above: most > high };
}

/**
 * The heights of a map's land, `heights` per cell row by row and `isWater` the cells left out, counted
 * per height once, and again only in the boxes an edit names.
 */
export function countLandHeights(
  heights: ArrayLike<number>,
  width: number,
  height: number,
  isWater: (cell: number) => boolean,
): LandHeights {
  const counts = new Uint32Array(HEIGHT_VALUES);
  /** The height each cell is counted at, or `NOT_LAND`. */
  const counted = new Int16Array(width * height).fill(NOT_LAND);
  const count = (cell: number): void => {
    const was = counted[cell] ?? NOT_LAND;
    if (was !== NOT_LAND) counts[was] = (counts[was] ?? 0) - 1;
    const now = isWater(cell) ? NOT_LAND : Math.min(HIGHEST, Math.max(0, heights[cell] ?? 0));
    counted[cell] = now;
    if (now !== NOT_LAND) counts[now] = (counts[now] ?? 0) + 1;
  };
  for (let cell = 0; cell < width * height; cell++) count(cell);
  let range = rangeOf(counts);
  return {
    get range() {
      return range;
    },
    recount(box) {
      for (let row = Math.max(0, box.minRow); row <= Math.min(height - 1, box.maxRow); row++) {
        for (let col = Math.max(0, box.minCol); col <= Math.min(width - 1, box.maxCol); col++)
          count(row * width + col);
      }
      const next = rangeOf(counts);
      const moved =
        next.low !== range.low ||
        next.middle !== range.middle ||
        next.high !== range.high ||
        next.below !== range.below ||
        next.above !== range.above;
      range = next;
      return moved;
    },
  };
}
