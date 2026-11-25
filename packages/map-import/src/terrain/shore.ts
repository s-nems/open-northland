import { type DecodedMap, halfCellLane } from './lane.js';

/**
 * Decodes the `lmms` max moveable-unit-size lane, stored at `2W x 2H` half-cell resolution, to one
 * value per cell by sampling each cell's centre node `(2x + (y & 1), 2y)`: a named approximation that
 * halves the lane's resolution. Emitted as the `shore` lane, which no renderer consumes yet. Returns
 * undefined when the map lacks the lane; throws on a length mismatch.
 */
export function shoreFromMapDat(decoded: DecodedMap): number[] | undefined {
  const lane = halfCellLane(decoded, 'lmms', 'shore');
  if (lane === undefined) return undefined;
  const { width, height } = decoded.size;
  const hw = width * 2;
  const out = new Array<number>(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out[y * width + x] = lane[2 * y * hw + 2 * x + (y & 1)] as number;
    }
  }
  return out;
}
