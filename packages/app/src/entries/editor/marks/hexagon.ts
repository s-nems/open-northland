import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY } from '@open-northland/data';
import type { Graphics } from 'pixi.js';

/** Where a node stands in world px. */
export type NodeWorld = (hx: number, hy: number) => { readonly x: number; readonly y: number };

/** The corners of the hexagon `range` hexes round node `(hx, hy)` in world px, `x, y` each: the nodes
 *  `range` steps off it in the six directions, east first, which a script's range reaches. */
export function hexagonCorners(world: NodeWorld, hx: number, hy: number, range: number): number[] {
  const points: number[] = [];
  for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
    let x = hx;
    let y = hy;
    for (let step = 0; step < range; step++) {
      x = hexEdgeNeighbourX(x, y, edge);
      y = hexEdgeNeighbourY(y, edge);
    }
    const at = world(x, y);
    points.push(at.x, at.y);
  }
  return points;
}

/** `graphics` with the closed outline through `points` laid as dashes `dash` long and `gap` apart, to be
 *  stroked. */
export function dashedOutline(
  graphics: Graphics,
  points: readonly number[],
  dash: number,
  gap: number,
): Graphics {
  const corners = points.length / 2;
  for (let at = 0; at < corners; at++) {
    const x0 = points[2 * at] ?? 0;
    const y0 = points[2 * at + 1] ?? 0;
    const x1 = points[(2 * at + 2) % points.length] ?? 0;
    const y1 = points[(2 * at + 3) % points.length] ?? 0;
    const length = Math.hypot(x1 - x0, y1 - y0);
    for (let from = 0; from < length; from += dash + gap) {
      const to = Math.min(length, from + dash);
      graphics
        .moveTo(x0 + ((x1 - x0) * from) / length, y0 + ((y1 - y0) * from) / length)
        .lineTo(x0 + ((x1 - x0) * to) / length, y0 + ((y1 - y0) * to) / length);
    }
  }
  return graphics;
}
