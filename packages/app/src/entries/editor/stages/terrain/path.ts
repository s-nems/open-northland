import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY } from '@open-northland/data';
import { NODE_STEP_X, NODE_STEP_Y } from '../../layers/range.js';

/** A vertex of the map's cell grid. */
export interface Vertex {
  readonly column: number;
  readonly row: number;
}

/** A drag stamps once per this share of the brush's width it travels, and at least every vertex, so
 *  a fast drag leaves an even line. An editor design value. */
const STAMPS_PER_WIDTH = 4;

/** How many vertices a brush of `size` cells travels between two stamps of a drag. */
export function stampSpacing(size: number): number {
  return Math.max(1, Math.floor(size / STAMPS_PER_WIDTH));
}

/** A vertex's place along its row in half cells: an odd row lies half a cell east. */
const halves = ({ column, row }: Vertex): number => 2 * column + (row & 1);

/**
 * The vertices a drag stamps on its way from the last stamped vertex `from` to `to`: one every
 * `spacing` vertices along the straight line, `from` left out. The way's end is among them only where
 * a stamp falls on it, so the caller keeps the last one as the next `from`.
 */
export function stampsAlong(from: Vertex, to: Vertex, spacing: number): Vertex[] {
  const steps = Math.max(Math.abs(to.row - from.row), Math.ceil(Math.abs(halves(to) - halves(from)) / 2));
  const stamps: Vertex[] = [];
  for (let step = spacing; step <= steps; step += spacing) {
    const row = Math.round(from.row + ((to.row - from.row) * step) / steps);
    const along = halves(from) + ((halves(to) - halves(from)) * step) / steps;
    stamps.push({ column: Math.round((along - (row & 1)) / 2), row });
  }
  return stamps;
}

/** A row of nodes lies this far below the one above, in half node steps across. */
const NODE_ROW_HALVES = (2 * NODE_STEP_Y) / NODE_STEP_X;

/**
 * The nodes of the half-cell lattice of `bounds` a drag passes on its way from node `from` to node
 * `to`, both on the map, each a neighbour of the one before, `from` left out and `to` the last: the
 * next is always the neighbour on the map nearest the end on screen. A node is a `Vertex` of the node
 * lattice, whose odd rows lie half a node east as the vertices' do.
 */
export function nodesAlong(
  from: Vertex,
  to: Vertex,
  bounds: { readonly width: number; readonly height: number },
): Vertex[] {
  const target = { x: halves(to), y: to.row * NODE_ROW_HALVES };
  const nodes: Vertex[] = [];
  const distanceOf = (node: Vertex): number =>
    Math.hypot(halves(node) - target.x, node.row * NODE_ROW_HALVES - target.y);
  let at = from;
  while (at.column !== to.column || at.row !== to.row) {
    let best: Vertex = at;
    let nearest = distanceOf(at);
    for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
      const next = {
        column: hexEdgeNeighbourX(at.column, at.row, edge),
        row: hexEdgeNeighbourY(at.row, edge),
      };
      const onMap =
        next.column >= 0 && next.row >= 0 && next.column < bounds.width && next.row < bounds.height;
      if (!onMap) continue;
      const distance = distanceOf(next);
      if (distance < nearest) {
        nearest = distance;
        best = next;
      }
    }
    // Some neighbour on the map always lies nearer while the end is on it; the guard keeps the walk
    // finite whatever.
    if (best === at) break;
    nodes.push(best);
    at = best;
  }
  return nodes;
}

/** The vertex nearest the half-cell node `(hx, hy)` on a map of `width x height` cells. */
export function vertexOfNode(hx: number, hy: number, width: number, height: number): Vertex {
  const row = Math.min(height - 1, Math.max(0, Math.round(hy / 2)));
  const column = Math.min(width - 1, Math.max(0, Math.round((hx - (row & 1)) / 2)));
  return { column, row };
}
