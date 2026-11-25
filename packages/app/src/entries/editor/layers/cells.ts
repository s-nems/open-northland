import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import { type NodeXY, nodeLift, triangleANodes, triangleBNodes } from '@open-northland/render/data';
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

/** A cell's triangles reach a row of nodes down and a node to either side of its centre. */
export function cellsOfNodes(range: NodeRange, cells: CellGrid): CellRange {
  return {
    c0: Math.max(0, Math.floor(range.x0 / 2) - 1),
    c1: Math.min(cells.width - 1, Math.floor(range.x1 / 2) + 1),
    r0: Math.max(0, Math.floor(range.y0 / 2) - 1),
    r1: Math.min(cells.height - 1, Math.floor(range.y1 / 2)),
  };
}

const TRIANGLE_CORNERS = 3;
const XY = 2;
const TRIANGLES_PER_CELL = 2;
/** Where on a one-texel-high strip texture a vertex samples. */
const STRIP_V = 0.5;

/** Where a corner of a ground triangle samples a strip texture across its width, 0 to 1. */
export type StripU = (col: number, row: number, half: 'a' | 'b', corner: NodeXY) => number;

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
    const [hx, hy] = node;
    const at = vertex * XY;
    positions[at] = halfCellToScreenX(hx, hy);
    positions[at + 1] = halfCellToScreenY(hy) - nodeLift(cells.liftAt, hx, hy, cells.width, cells.height);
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
