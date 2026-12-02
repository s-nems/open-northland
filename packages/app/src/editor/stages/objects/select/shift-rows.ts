import type { MapNode } from '@open-northland/data';
import { placedNode, type RegionPlace } from '@open-northland/editor/model';
import { placeOfNode, type StepShift } from '@open-northland/editor/objects';
import type { NodeRange } from '../../../layers/range.js';

/** Shifts from an anchor by row and, within a row, in order across, so the nodes a range of the map
 *  shows of them are found without a pass over them all. */
export interface ShiftRows {
  /** The nodes the shifts land on with the anchor on `place`, those in `range`. Its cost is the rows of
   *  the range, a search in each and the nodes found. */
  within(place: RegionPlace, range: NodeRange): MapNode[];
}

/** The first index from `from` to `to` of the ascending `values` whose value is `least` or more. */
function firstFrom(values: Int32Array, from: number, to: number, least: number): number {
  let low = from;
  let high = to;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if ((values[middle] ?? 0) < least) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** `shifts` by row and across, as {@link ShiftRows} reads them. Its cost is the shifts, sorted once. */
export function shiftRows(shifts: Iterable<StepShift>): ShiftRows {
  const us: number[] = [];
  const vs: number[] = [];
  let minV = Number.POSITIVE_INFINITY;
  let maxV = Number.NEGATIVE_INFINITY;
  for (const { du, dv } of shifts) {
    us.push(du);
    vs.push(dv);
    minV = Math.min(minV, dv);
    maxV = Math.max(maxV, dv);
  }
  if (us.length === 0) return { within: () => [] };
  // Each row's shifts across, rows in order: a count of each row, its start, then each shift in its place.
  const starts = new Int32Array(maxV - minV + 2);
  for (const dv of vs) starts[dv - minV + 1] = (starts[dv - minV + 1] ?? 0) + 1;
  for (let row = 1; row < starts.length; row++) starts[row] = (starts[row] ?? 0) + (starts[row - 1] ?? 0);
  const across = new Int32Array(us.length);
  const filled = starts.slice(0, -1);
  us.forEach((du, at) => {
    const row = (vs[at] ?? 0) - minV;
    const slot = filled[row] ?? 0;
    across[slot] = du;
    filled[row] = slot + 1;
  });
  for (let row = 0; row + 1 < starts.length; row++) across.subarray(starts[row], starts[row + 1]).sort();
  return {
    within(place, range) {
      const found: MapNode[] = [];
      const top = Math.max(range.y0, place.v + minV);
      const bottom = Math.min(range.y1, place.v + maxV);
      for (let hy = top; hy <= bottom; hy++) {
        const row = hy - place.v - minV;
        const end = starts[row + 1] ?? 0;
        const least = placeOfNode(range.x0, hy).u - place.u;
        const most = placeOfNode(range.x1, hy).u - place.u;
        for (let at = firstFrom(across, starts[row] ?? 0, end, least); at < end; at++) {
          const du = across[at] ?? 0;
          if (du > most) break;
          found.push(placedNode(place, du, hy - place.v));
        }
      }
      return found;
    },
  };
}
