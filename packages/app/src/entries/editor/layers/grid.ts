import { nodeLift } from '@open-northland/render/data';
import type { Graphics } from 'pixi.js';
import { nodeBounds } from '../../../view/picking.js';
import type { CellGrid } from './cells.js';
import { NODE_STEP_X, NODE_STEP_Y, type NodeGrid, type NodeRange } from './range.js';

/** „Siatka” (UI.md "View layers"): a dark line at 45 %, one screen px wide and one world px (two screen
 *  px and more) from 200 %, so it reads on dark forest floor and on sand alike. Editor design values. */
const GRID_COLOUR = 0x000000;
const GRID_ALPHA = 0.45;
export const GRID_THICK_FROM_ZOOM = 2;
const GRID_THICK_WORLD_PX = 1;

/**
 * The lattice the hexes tile in half steps: node `(hx, hy)` sits at `(2hx + (hy & 1), hy)`, and the
 * corners of its diamond at the neighbouring points of odd sum. A diamond edge joins two corners one
 * step apart on a diagonal and is the edge of the two nodes beside it.
 */
function nodeAt(i: number, j: number, range: NodeRange): boolean {
  if (j < range.y0 || j > range.y1) return false;
  const hx = (i - (j & 1)) / 2;
  return hx >= range.x0 && hx <= range.x1;
}

/** A corner's lift: the mean of the two nodes it lies between on its row, inside the map, each lifted
 *  as the ground mesh lifts a node, its border ring flat. */
function cornerLift(i: number, j: number, cells: CellGrid, nodes: NodeGrid): number {
  const hy = Math.min(nodes.height - 1, Math.max(0, j));
  const left = Math.min(nodes.width - 1, Math.max(0, (i - 1 - (hy & 1)) / 2));
  const right = Math.min(nodes.width - 1, Math.max(0, (i + 1 - (hy & 1)) / 2));
  const lift = (hx: number): number => nodeLift(cells.liftAt, hx, hy, cells.width, cells.height);
  return (lift(left) + lift(right)) / 2;
}

/**
 * The outline of every node of `range`, each edge once, as lines along the two diagonals of the lattice
 * that follow the ground's lift. A line breaks where neither node beside an edge is in the range.
 */
export function drawGrid(graphics: Graphics, range: NodeRange, cells: CellGrid, thick: boolean): void {
  const nodes = nodeBounds(cells);
  graphics.clear();
  const i0 = 2 * range.x0 - 1;
  const i1 = 2 * range.x1 + 2;
  const j0 = range.y0 - 1;
  const j1 = range.y1 + 1;
  const point = (i: number, j: number): readonly [number, number] => [
    (i * NODE_STEP_X) / 2,
    j * NODE_STEP_Y - cornerLift(i, j, cells, nodes),
  ];
  // Down to the right: `i - j` is constant; the edge from (i, j) to (i + 1, j + 1) borders the nodes
  // (i + 1, j) and (i, j + 1). Up to the right: `i + j` is constant; the edge from (i, j) to
  // (i + 1, j - 1) borders the nodes (i + 1, j) and (i, j - 1).
  for (const down of [true, false]) {
    const first = down ? i0 - j1 : i0 + j0;
    const last = down ? i1 - j0 : i1 + j1;
    for (let line = first; line <= last; line++) {
      // Corners have an odd sum, so a line of corners has an odd constant either way.
      if ((line & 1) === 0) continue;
      // The edges of the line whose both corners lie in the box.
      const from = Math.max(i0, down ? line + j0 : line - j1);
      const to = Math.min(i1 - 1, down ? line + j1 - 1 : line - j0 - 1);
      let drawing = false;
      for (let i = from; i <= to; i++) {
        const j = down ? i - line : line - i;
        const next = down ? j + 1 : j - 1;
        const borders = nodeAt(i + 1, j, range) || nodeAt(i, next, range);
        if (!borders) {
          drawing = false;
          continue;
        }
        if (!drawing) {
          const [x, y] = point(i, j);
          graphics.moveTo(x, y);
          drawing = true;
        }
        const [x, y] = point(i + 1, next);
        graphics.lineTo(x, y);
      }
    }
  }
  graphics.stroke(
    thick
      ? { color: GRID_COLOUR, alpha: GRID_ALPHA, width: GRID_THICK_WORLD_PX }
      : { color: GRID_COLOUR, alpha: GRID_ALPHA, width: 1, pixelLine: true },
  );
}
