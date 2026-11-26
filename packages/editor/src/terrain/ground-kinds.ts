import { HALF_CELLS_PER_CELL, type NodeBox, TRIANGLE_NODE_SPAN } from '@open-northland/data';
import { type GroundTable, groundLatticeOf } from '@open-northland/data/map-format';
import type { EditorTerrain } from '../model/index.js';

/** The cells round a node whose triangles can touch it: a triangle of the cell `(c, r)` touches the
 *  nodes `TRIANGLE_NODE_SPAN` round its centre node `(2c + (r & 1), 2r)`. */
const CELLS_WEST = Math.ceil((TRIANGLE_NODE_SPAN.east + 1) / HALF_CELLS_PER_CELL);
const CELLS_EAST = Math.ceil((TRIANGLE_NODE_SPAN.west + 1) / HALF_CELLS_PER_CELL);
const ROWS_NORTH = Math.ceil(TRIANGLE_NODE_SPAN.south / HALF_CELLS_PER_CELL);

/** The ground kinds of the nodes of a box. */
export interface BoxKinds {
  /** The `GroundKind` of node `(hx, hy)`, which lies in the box. */
  kindAt(hx: number, hy: number): number;
}

/**
 * The ground kind of every node of `box`, which lies on the map, as the map's ground lattice gives it
 * (`groundLatticeOf`): the lattice of the cells whose triangles touch the box, so the cost is the box's
 * and not the map's.
 */
export function groundKindsIn(terrain: EditorTerrain, grounds: GroundTable, box: NodeBox): BoxKinds {
  const { width, height, lanes, names } = terrain;
  const firstColumn = Math.max(0, Math.floor(box.minHx / HALF_CELLS_PER_CELL) - CELLS_WEST);
  // An even first row keeps every row's half-cell shift.
  const firstRow = Math.max(0, Math.floor(box.minHy / HALF_CELLS_PER_CELL) - ROWS_NORTH) & ~1;
  const endColumn = Math.min(width, Math.floor(box.maxHx / HALF_CELLS_PER_CELL) + CELLS_EAST + 1);
  const endRow = Math.min(height, Math.floor(box.maxHy / HALF_CELLS_PER_CELL) + 1);
  const columns = endColumn - firstColumn;
  const rows = endRow - firstRow;
  const a = new Uint16Array(columns * rows);
  const b = new Uint16Array(columns * rows);
  for (let row = 0; row < rows; row++) {
    const from = (firstRow + row) * width + firstColumn;
    a.set(lanes.groundA.subarray(from, from + columns), row * columns);
    b.set(lanes.groundB.subarray(from, from + columns), row * columns);
  }
  const { kinds: around } = groundLatticeOf(columns, rows, { patterns: names.patterns, a, b }, grounds);
  const nodeColumns = columns * HALF_CELLS_PER_CELL;
  const offsetX = firstColumn * HALF_CELLS_PER_CELL;
  const offsetY = firstRow * HALF_CELLS_PER_CELL;
  return { kindAt: (hx, hy) => around[(hy - offsetY) * nodeColumns + hx - offsetX] ?? 0 };
}
