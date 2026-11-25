import { type DecodedMap, halfCellLane } from './lane.js';

/** The `emmi` values original maps hold: the road's two texture variants, which the lift does not
 *  keep. Any other value but 0 still marks a road node. */
const ROAD_VARIANTS: ReadonlySet<number> = new Set([4, 8]);

/**
 * The nodes of the painted road, ascending on the `2W x 2H` half-cell lattice: where the `emmi` lane
 * is not 0. A value other than the two texture variants goes to `warn`. Empty when the map lacks the
 * lane; throws on a length mismatch.
 */
export function roadsFromMapDat(decoded: DecodedMap, warn: (message: string) => void): Uint32Array {
  const lane = halfCellLane(decoded, 'emmi', 'road');
  if (lane === undefined) return new Uint32Array(0);
  const nodes: number[] = [];
  const unknown = new Set<number>();
  for (let node = 0; node < lane.length; node++) {
    const value = lane[node] ?? 0;
    if (value === 0) continue;
    nodes.push(node);
    if (!ROAD_VARIANTS.has(value)) unknown.add(value);
  }
  if (unknown.size > 0)
    warn(`emmi road lane holds ${[...unknown].sort((a, b) => a - b).join(', ')}, read as road nodes`);
  return Uint32Array.from(nodes);
}
