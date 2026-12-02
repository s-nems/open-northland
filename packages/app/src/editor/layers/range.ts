import { TILE_HALF_H, TILE_HALF_W, type Viewport } from '@open-northland/render';
import type { WorldBox } from '../marks/hexagon.js';

/** World px between two nodes of a row, and between two rows of the half-cell lattice. */
export const NODE_STEP_X = TILE_HALF_W;
export const NODE_STEP_Y = TILE_HALF_H / 2;

/** An inclusive box of half-cell nodes. */
export interface NodeRange {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** A map's half-cell lattice: two nodes per cell across and down. */
export interface NodeGrid {
  readonly width: number;
  readonly height: number;
}

/**
 * The nodes of the map whose diamond may show in `view` (world px): a node's diamond reaches half a step
 * every way, and the ground may lift it up to `maxLift`. Null when no node of the map shows.
 */
export function visibleNodes(view: Viewport, maxLift: number, nodes: NodeGrid): NodeRange | null {
  const x0 = Math.max(0, Math.floor(view.minX / NODE_STEP_X) - 1);
  const x1 = Math.min(nodes.width - 1, Math.ceil(view.maxX / NODE_STEP_X) + 1);
  const y0 = Math.max(0, Math.floor(view.minY / NODE_STEP_Y) - 1);
  const y1 = Math.min(nodes.height - 1, Math.ceil((view.maxY + maxLift) / NODE_STEP_Y) + 1);
  return x0 > x1 || y0 > y1 ? null : { x0, x1, y0, y1 };
}

/** A drawn layer reaches this share of the view past each side, so a pan redraws it only now and then. */
export const DRAWN_MARGIN = 0.25;

/** `range` grown by `share` of its size on every side, inside the map. */
export function grownRange(range: NodeRange, share: number, nodes: NodeGrid): NodeRange {
  const dx = Math.ceil((range.x1 - range.x0 + 1) * share);
  const dy = Math.ceil((range.y1 - range.y0 + 1) * share);
  return {
    x0: Math.max(0, range.x0 - dx),
    x1: Math.min(nodes.width - 1, range.x1 + dx),
    y0: Math.max(0, range.y0 - dy),
    y1: Math.min(nodes.height - 1, range.y1 + dy),
  };
}

/** The box of the nodes of `a`, none when null, and of `b`. */
export function joinedRange(a: NodeRange | null, b: NodeRange): NodeRange {
  if (a === null) return b;
  return {
    x0: Math.min(a.x0, b.x0),
    x1: Math.max(a.x1, b.x1),
    y0: Math.min(a.y0, b.y0),
    y1: Math.max(a.y1, b.y1),
  };
}

/** The world px box the nodes of `range` stand in before the ground lifts them, one node step round. */
export function worldBoxOf(range: NodeRange): WorldBox {
  return {
    minX: (range.x0 - 1) * NODE_STEP_X,
    maxX: (range.x1 + 1) * NODE_STEP_X,
    minY: (range.y0 - 1) * NODE_STEP_Y,
    maxY: (range.y1 + 1) * NODE_STEP_Y,
  };
}

export function rangeCovers(outer: NodeRange, inner: NodeRange): boolean {
  return outer.x0 <= inner.x0 && outer.x1 >= inner.x1 && outer.y0 <= inner.y0 && outer.y1 >= inner.y1;
}
