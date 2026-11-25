import { type DecodedMap, halfCellLane, laneToArray } from './lane.js';

/** Raw `lmco` continent id per node on the `2W x 2H` half-cell grid. */
export function continentsFromMapDat(decoded: DecodedMap): number[] | undefined {
  const lane = halfCellLane(decoded, 'lmco', 'continent');
  return lane === undefined ? undefined : laneToArray(lane);
}
