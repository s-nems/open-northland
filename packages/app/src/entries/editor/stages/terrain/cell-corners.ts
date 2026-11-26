import type { Cell } from '@open-northland/editor/terrain';
import { cellNode, type NodeXY, PAIR_BY_CORNERS } from '@open-northland/render/data';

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

/** The corners of a cell an overlay of `pair` in both its triangles covers, in {@link CELL_CORNERS}'
 *  order. */
export function coveredCorners(pair: number): readonly CellCorner[] {
  const covered = new Set<CellCorner>();
  for (const triangle of ['a', 'b'] as const) {
    const mask = PAIR_BY_CORNERS[triangle].indexOf(pair);
    for (const [bit, corner] of TRIANGLE_CORNERS[triangle].entries())
      if ((mask & (1 << bit)) !== 0) covered.add(corner);
  }
  return CELL_CORNERS.filter((corner) => covered.has(corner));
}
