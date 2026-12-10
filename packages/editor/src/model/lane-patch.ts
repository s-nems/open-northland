import type { Bounds } from './bounds.js';
import type { TerrainLane, TerrainLanes } from './terrain.js';

/** The rows of one lane's changed box: `values` holds columns `minX..maxX` of rows `minY..maxY`, row
 *  after row, in the lane's own typed array; `stride` is the lane's row length, in cells or in nodes. */
export interface LanePatch {
  readonly lane: TerrainLane;
  readonly stride: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly values: TerrainLanes[TerrainLane];
}

/** A copy of the rows of `box` of `lane` in `lanes`, whose rows are `stride` long. */
export function lanePatchOf(
  lanes: TerrainLanes,
  lane: TerrainLane,
  stride: number,
  { minX, maxX, minY, maxY }: Bounds,
): LanePatch {
  const from = lanes[lane];
  const columns = maxX - minX + 1;
  const values = from.slice(0, columns * (maxY - minY + 1));
  for (let y = minY; y <= maxY; y++) {
    values.set(from.subarray(y * stride + minX, y * stride + maxX + 1), (y - minY) * columns);
  }
  return { lane, stride, minX, maxX, minY, maxY, values };
}

/** Writes the rows of `patch` into its lane of `lanes`. */
export function writeLanePatch(
  lanes: TerrainLanes,
  { lane, stride, minX, maxX, minY, maxY, values }: LanePatch,
): void {
  const to = lanes[lane];
  const columns = maxX - minX + 1;
  for (let y = minY; y <= maxY; y++) {
    to.set(values.subarray((y - minY) * columns, (y - minY + 1) * columns), y * stride + minX);
  }
}
