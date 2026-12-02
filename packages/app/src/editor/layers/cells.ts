import { type ElevationField, halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import {
  fogWashIndices,
  fogWashLattice,
  fogWashPositions,
  type NodeXY,
  nodeLift,
  triangleANodes,
  triangleBNodes,
} from '@open-northland/render/data';
import { MeshGeometry } from 'pixi.js';
import type { NodeRange } from './range.js';

/** A map's cell grid with the lift the ground mesh gives a cell-centre node. */
export interface CellGrid {
  readonly width: number;
  readonly height: number;
  liftAt(col: number, row: number): number;
}

/** The cells, inclusive, whose ground triangles reach the nodes of `range`, inside the map. */
export interface CellRange {
  readonly c0: number;
  readonly c1: number;
  readonly r0: number;
  readonly r1: number;
}

const TRIANGLE_CORNERS = 3;
const XY = 2;
const TRIANGLES_PER_CELL = 2;

/** A cell of the map, by its column and row. */
export interface GridCell {
  readonly column: number;
  readonly row: number;
}

/** A row of cells steps this far down the screen, and a cell this far across, in world px at zoom 1. */
const ROW_STEP = halfCellToScreenY(2);
const CELL_STEP = halfCellToScreenX(2, 0);

/** Writes where a node of a ground triangle stands in world px, lifted as the ground mesh lifts it,
 *  into `out` at `at` and `at + 1`. */
export function groundPoint([hx, hy]: NodeXY, cells: CellGrid, out: Float32Array, at: number): void {
  out[at] = halfCellToScreenX(hx, hy);
  out[at + 1] = halfCellToScreenY(hy) - nodeLift(cells.liftAt, hx, hy, cells.width, cells.height);
}

const triangle = new Float32Array(TRIANGLE_CORNERS * XY);

/** Whether `(x, y)` lies inside or on the triangle of `nodes` as the ground lifts them. */
function onTriangle(x: number, y: number, nodes: readonly NodeXY[], cells: CellGrid): boolean {
  for (const [corner, node] of nodes.entries()) groundPoint(node, cells, triangle, corner * XY);
  const [ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0] = triangle;
  const ab = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
  const bc = (cx - bx) * (y - by) - (cy - by) * (x - bx);
  const ca = (ax - cx) * (y - cy) - (ay - cy) * (x - cx);
  return (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
}

/**
 * The cell whose ground triangle is drawn under the world point `(x, y)`, the front-most where lifted
 * ground hides the ground behind it, or null off the ground. `maxLift` bounds how far below the point
 * a lifted cell may stand.
 */
export function cellUnder(x: number, y: number, cells: CellGrid, maxLift: number): GridCell | null {
  const firstRow = Math.max(0, Math.floor(y / ROW_STEP) - 1);
  const lastRow = Math.min(cells.height - 1, Math.floor((y + maxLift) / ROW_STEP));
  // A row further down is drawn over the rows behind it.
  for (let row = lastRow; row >= firstRow; row--) {
    const near = Math.floor(x / CELL_STEP - (row & 1) / 2);
    for (let column = Math.max(0, near - 1); column <= Math.min(cells.width - 1, near + 1); column++) {
      if (
        onTriangle(x, y, triangleANodes(column, row), cells) ||
        onTriangle(x, y, triangleBNodes(column, row), cells)
      )
        return { column, row };
    }
  }
  return null;
}

/** A cell's triangles reach a row of nodes down and a node to either side of its centre. */
export function cellsOfNodes(range: NodeRange, cells: CellGrid): CellRange {
  return {
    c0: Math.max(0, Math.floor(range.x0 / 2) - 1),
    c1: Math.min(cells.width - 1, Math.floor(range.x1 / 2) + 1),
    r0: Math.max(0, Math.floor(range.y0 / 2) - 1),
    r1: Math.min(cells.height - 1, Math.floor(range.y1 / 2)),
  };
}

/** Where on a one-texel-high strip texture a vertex samples. */
const STRIP_V = 0.5;

/** Where a corner of a ground triangle samples a strip texture across its width, 0 to 1. */
type StripU = (col: number, row: number, half: 'a' | 'b', corner: NodeXY) => number;

/**
 * The ground mesh's triangles over the cells of `range`, A then B per cell as the ground draws them,
 * each corner at the point the ground lifts it to and sampling a strip texture at `u`. Corners are not
 * shared, so a triangle may take a flat colour of its own.
 */
export function groundGeometry(range: CellRange, cells: CellGrid, u: StripU): MeshGeometry {
  const count = (range.c1 - range.c0 + 1) * (range.r1 - range.r0 + 1) * TRIANGLES_PER_CELL * TRIANGLE_CORNERS;
  const positions = new Float32Array(count * XY);
  const uvs = new Float32Array(count * XY);
  const indices = new Uint32Array(count);
  let vertex = 0;
  const corner = (col: number, row: number, half: 'a' | 'b', node: NodeXY): void => {
    const at = vertex * XY;
    groundPoint(node, cells, positions, at);
    uvs[at] = u(col, row, half, node);
    uvs[at + 1] = STRIP_V;
    indices[vertex] = vertex;
    vertex++;
  };
  for (let row = range.r0; row <= range.r1; row++) {
    for (let col = range.c0; col <= range.c1; col++) {
      for (const node of triangleANodes(col, row)) corner(col, row, 'a', node);
      for (const node of triangleBNodes(col, row)) corner(col, row, 'b', node);
    }
  }
  return new MeshGeometry({ positions, uvs, indices });
}

/** Every lattice vertex washes, so the fog wash's rule of skipping clear triangles keeps all of them. */
const SHOWN = 1;

/** Where a lattice vertex samples a texture: its `(u, v)` written into `uvs` at `at` and `at + 1`. */
type LatticeUv = (col: number, row: number, uvs: Float32Array, at: number) => void;

/**
 * The fog wash's lattice over the cells of `range`: the ground mesh's own vertices, one per cell centre
 * node, lifted as the ground lifts them, and a steep slope kept from folding a strip over the one behind
 * it, so a wash on it never stacks. Each vertex samples a texture at `uv` of its cell, which may lie one
 * column either side of the range and one row below it.
 */
export function latticeGeometry(
  range: CellRange,
  cells: CellGrid,
  elevation: ElevationField,
  uv: LatticeUv,
): MeshGeometry {
  const tiles = { minCol: range.c0, maxCol: range.c1, minRow: range.r0, maxRow: range.r1 };
  const { cols, rows } = fogWashLattice(tiles);
  const uvs = new Float32Array(cols * rows * XY);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) uv(tiles.minCol - 1 + i, tiles.minRow + j, uvs, (j * cols + i) * XY);
  }
  return new MeshGeometry({
    positions: fogWashPositions(tiles, cells.width, cells.height, elevation),
    uvs,
    indices: fogWashIndices(tiles, new Uint8Array(cols * rows).fill(SHOWN)),
  });
}
