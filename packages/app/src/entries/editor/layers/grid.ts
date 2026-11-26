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

/** Lattice point `(i, j)` in world px, lifted as {@link cornerLift} lifts a corner, written into `out`
 *  at `at` and `at + 1`. */
function writeLatticePoint(
  out: Float32Array,
  at: number,
  i: number,
  j: number,
  cells: CellGrid,
  nodes: NodeGrid,
): void {
  out[at] = (i * NODE_STEP_X) / 2;
  out[at + 1] = j * NODE_STEP_Y - cornerLift(i, j, cells, nodes);
}

/** A diamond's corners in world px, `[x, y]` each: top, right, bottom and left. */
export const DIAMOND_CORNERS = 4;

/** The corners of node `(hx, hy)`'s diamond, where the grid draws them, written into `out` as
 *  {@link DIAMOND_CORNERS} `x, y` pairs. */
export function nodeDiamond(hx: number, hy: number, cells: CellGrid, out: Float32Array): void {
  const nodes = nodeBounds(cells);
  const i = 2 * hx + (hy & 1);
  writeLatticePoint(out, 0, i, hy - 1, cells, nodes);
  writeLatticePoint(out, 2, i + 1, hy, cells, nodes);
  writeLatticePoint(out, 4, i, hy + 1, cells, nodes);
  writeLatticePoint(out, 6, i - 1, hy, cells, nodes);
}

const centreCorners = new Float32Array(2 * DIAMOND_CORNERS);

/** Where node `(hx, hy)` stands in world px: its diamond's middle, lifted with it. */
export function nodeCentre(
  hx: number,
  hy: number,
  cells: CellGrid,
): { readonly x: number; readonly y: number } {
  nodeDiamond(hx, hy, cells, centreCorners);
  return { x: centreCorners[0] ?? 0, y: ((centreCorners[1] ?? 0) + (centreCorners[5] ?? 0)) / 2 };
}

/** The four edges of a diamond's corners, each handed to `edge` from one corner to the next. */
export function eachDiamondEdge(
  corners: Float32Array,
  edge: (x0: number, y0: number, x1: number, y1: number) => void,
): void {
  for (let corner = 0; corner < DIAMOND_CORNERS; corner++) {
    const next = (corner + 1) % DIAMOND_CORNERS;
    edge(
      corners[2 * corner] ?? 0,
      corners[2 * corner + 1] ?? 0,
      corners[2 * next] ?? 0,
      corners[2 * next + 1] ?? 0,
    );
  }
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
  const point = new Float32Array(2);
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
          writeLatticePoint(point, 0, i, j, cells, nodes);
          graphics.moveTo(point[0] ?? 0, point[1] ?? 0);
          drawing = true;
        }
        writeLatticePoint(point, 0, i + 1, next, cells, nodes);
        graphics.lineTo(point[0] ?? 0, point[1] ?? 0);
      }
    }
  }
  graphics.stroke(
    thick
      ? { color: GRID_COLOUR, alpha: GRID_ALPHA, width: GRID_THICK_WORLD_PX }
      : { color: GRID_COLOUR, alpha: GRID_ALPHA, width: 1, pixelLine: true },
  );
}
