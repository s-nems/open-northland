import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { Cell } from '@open-northland/editor/terrain';
import { type CellBox, cellNode, type NodeXY, PAIR_BY_CORNERS } from '@open-northland/render/data';
import type { NodeRange } from '../../../layers/range.js';

/** A cell's four corners as the screen shows them: its vertex top left, then round the cell. */
export const CELL_CORNERS = ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'] as const;
export type CellCorner = (typeof CELL_CORNERS)[number];

/** Each corner's node as a step from the cell's vertex: east two nodes, a row of cells two nodes down
 *  and half a cell east or west. */
const CORNER_STEPS: Readonly<Record<CellCorner, NodeXY>> = {
  topLeft: [0, 0],
  topRight: [2, 0],
  bottomRight: [1, 2],
  bottomLeft: [-1, 2],
};

/** A triangle's corners in the order of its corner mask (A: own, south-east, south-west; B: own, east,
 *  south-east), as the cell's corners. */
const TRIANGLE_CORNERS: Readonly<Record<'a' | 'b', readonly CellCorner[]>> = {
  a: ['topLeft', 'bottomRight', 'bottomLeft'],
  b: ['topLeft', 'topRight', 'bottomRight'],
};

/** The nodes of a cell's corners. */
export function cellCorners({ column, row }: Cell): Readonly<Record<CellCorner, NodeXY>> {
  const [hx, hy] = cellNode(column, row);
  const at = (corner: CellCorner): NodeXY => [hx + CORNER_STEPS[corner][0], hy + CORNER_STEPS[corner][1]];
  return {
    topLeft: at('topLeft'),
    topRight: at('topRight'),
    bottomRight: at('bottomRight'),
    bottomLeft: at('bottomLeft'),
  };
}

/** The nodes the cells of `box` cover, corner to corner, on the lattice of a map of `size` cells. Odd
 *  rows stand half a cell east, so the box looks at a row of each parity it holds. */
export function cellBoxNodes(
  { minCol, maxCol, minRow, maxRow }: CellBox,
  size: { readonly width: number; readonly height: number },
): NodeRange {
  const rows = new Set([minRow, Math.min(minRow + 1, maxRow), maxRow]);
  const nodes = [...rows].flatMap((row) =>
    [minCol, maxCol].flatMap((column) => Object.values(cellCorners({ column, row }))),
  );
  const xs = nodes.map(([x]) => x);
  const ys = nodes.map(([, y]) => y);
  const lastX = HALF_CELLS_PER_CELL * size.width - 1;
  const lastY = HALF_CELLS_PER_CELL * size.height - 1;
  return {
    x0: Math.max(0, Math.min(...xs)),
    x1: Math.min(lastX, Math.max(...xs)),
    y0: Math.max(0, Math.min(...ys)),
    y1: Math.min(lastY, Math.max(...ys)),
  };
}

/** The corners of a cell an overlay of `pair` covers on its triangle `triangle`. */
export function cornersOf(triangle: 'a' | 'b', pair: number): readonly CellCorner[] {
  const mask = PAIR_BY_CORNERS[triangle].indexOf(pair);
  return TRIANGLE_CORNERS[triangle].filter((_, bit) => (mask & (1 << bit)) !== 0);
}

/** The corners of a cell an overlay of `pair` in both its triangles covers, in {@link CELL_CORNERS}'
 *  order. */
export function coveredCorners(pair: number): readonly CellCorner[] {
  const covered = new Set([...cornersOf('a', pair), ...cornersOf('b', pair)]);
  return CELL_CORNERS.filter((corner) => covered.has(corner));
}
