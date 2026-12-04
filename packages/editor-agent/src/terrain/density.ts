import { hexDistanceBetween, type MapNode, type NodeBox } from '@open-northland/data';
import type { ObjectKind } from '../ports/index.js';
import type { ScopeLattice } from './lattice.js';

/** How far round a node a density counts by default, and at most, in hexes. Agent design values: a
 *  default disc holds 91 nodes, about the floor of a small grove. */
export const DEFAULT_DENSITY_HEXES = 5;
export const MAX_DENSITY_HEXES = 12;

/** The share of the nodes within some hexes of each node of a box that anchor an object of one kind. */
export interface DensityField {
  /** The nodes the disc round a node holds, on the map or off it. */
  readonly disc: number;
  /** How many nodes within the radius of `(hx, hy)` anchor such an object; the node lies in the box. */
  count(hx: number, hy: number): number;
}

/** For a centre on an even and on an odd row, the columns of the disc on each row offset, as the
 *  first and last column offset. */
type DiscRows = readonly (readonly (readonly [dy: number, first: number, last: number])[])[];

/** The rows of a disc of `radius` hexes round a centre of each row parity; the metric makes each row of
 *  a disc one run of columns. */
function discRows(radius: number): DiscRows {
  const reach = 2 * radius + 2;
  return [0, 1].map((parity) => {
    const centre = { hx: reach, hy: reach + parity };
    const rows: (readonly [number, number, number])[] = [];
    for (let dy = -radius; dy <= radius; dy++) {
      let first: number | null = null;
      let last = 0;
      for (let dx = -reach; dx <= reach; dx++) {
        if (hexDistanceBetween(centre.hx, centre.hy, centre.hx + dx, centre.hy + dy) > radius) continue;
        first ??= dx;
        last = dx;
      }
      if (first !== null) rows.push([dy, first, last]);
    }
    return rows;
  });
}

/**
 * The density of objects of `kind` round each node of `box`: one read of every anchor within the box
 * widened by `radius`, row sums kept, so a node's count costs the rows of its disc.
 */
export function densityField(
  lattice: ScopeLattice,
  kindOf: (name: string) => ObjectKind | undefined,
  kind: ObjectKind,
  box: NodeBox,
  radius: number,
): DensityField {
  const rows = discRows(radius);
  const minHx = Math.max(0, box.minHx - 2 * radius - 1);
  const maxHx = Math.min(lattice.nodeWidth - 1, box.maxHx + 2 * radius + 1);
  const minHy = Math.max(0, box.minHy - radius);
  const maxHy = Math.min(lattice.nodeHeight - 1, box.maxHy + radius);
  const width = maxHx - minHx + 2;
  // sums[row * width + i] is the count of the row's columns before minHx + i.
  const sums = new Uint32Array(width * (maxHy - minHy + 1));
  for (let hy = minHy; hy <= maxHy; hy++) {
    const base = (hy - minHy) * width;
    for (let hx = minHx; hx <= maxHx; hx++) {
      const object = lattice.object(hx, hy);
      const hit = object !== null && kindOf(object.name) === kind ? 1 : 0;
      sums[base + hx - minHx + 1] = (sums[base + hx - minHx] ?? 0) + hit;
    }
  }
  const disc = rows[0]?.reduce((total, [, first, last]) => total + last - first + 1, 0) ?? 0;
  return {
    disc,
    count(hx, hy) {
      let total = 0;
      for (const [dy, first, last] of rows[hy & 1] ?? []) {
        const row = hy + dy;
        if (row < minHy || row > maxHy) continue;
        const from = Math.max(minHx, hx + first) - minHx;
        const to = Math.min(maxHx, hx + last) - minHx + 1;
        if (to > from)
          total += (sums[(row - minHy) * width + to] ?? 0) - (sums[(row - minHy) * width + from] ?? 0);
      }
      return total;
    },
  };
}

/** The node of `box` whose disc holds the most, the first in row order among equals, and its count. */
export function densest(field: DensityField, box: NodeBox, inside: (hx: number, hy: number) => boolean) {
  let best: { readonly node: MapNode; readonly count: number } | null = null;
  for (let hy = box.minHy; hy <= box.maxHy; hy++)
    for (let hx = box.minHx; hx <= box.maxHx; hx++) {
      if (!inside(hx, hy)) continue;
      const count = field.count(hx, hy);
      if (count > (best?.count ?? 0)) best = { node: { hx, hy }, count };
    }
  return best;
}
