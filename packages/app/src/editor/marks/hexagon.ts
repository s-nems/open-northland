import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY } from '@open-northland/data';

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

/** A box of world px. */
export interface WorldBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

/** The closed outline through `points` cut to `box`, `x, y` each: what of the shape lies inside it. */
export function clippedPolygon(points: readonly number[], box: WorldBox): number[] {
  const sides: readonly ((x: number, y: number) => number)[] = [
    (x) => x - box.minX,
    (x) => box.maxX - x,
    (_, y) => y - box.minY,
    (_, y) => box.maxY - y,
  ];
  let shape = [...points];
  for (const inside of sides) {
    const next: number[] = [];
    const corners = shape.length / 2;
    for (let at = 0; at < corners; at++) {
      const x0 = shape[2 * at] ?? 0;
      const y0 = shape[2 * at + 1] ?? 0;
      const x1 = shape[(2 * at + 2) % shape.length] ?? 0;
      const y1 = shape[(2 * at + 3) % shape.length] ?? 0;
      const from = inside(x0, y0);
      const to = inside(x1, y1);
      if (from >= 0) next.push(x0, y0);
      if (from >= 0 !== to >= 0) {
        const share = from / (from - to);
        next.push(x0 + (x1 - x0) * share, y0 + (y1 - y0) * share);
      }
    }
    shape = next;
  }
  return shape;
}

/** The share of the segment from `(x0, y0)` to `(x1, y1)` inside `box`, as `[from, to]` of its length's
 *  share; null where it misses the box. */
function clipped(x0: number, y0: number, x1: number, y1: number, box: WorldBox): [number, number] | null {
  let from = 0;
  let to = 1;
  const sides: readonly (readonly [number, number])[] = [
    [x0 - x1, x0 - box.minX],
    [x1 - x0, box.maxX - x0],
    [y0 - y1, y0 - box.minY],
    [y1 - y0, box.maxY - y0],
  ];
  for (const [toward, room] of sides) {
    if (toward === 0) {
      if (room < 0) return null;
      continue;
    }
    const at = room / toward;
    if (toward < 0) from = Math.max(from, at);
    else to = Math.min(to, at);
  }
  return from > to ? null : [from, to];
}

/** What a dashed outline is laid on: a Pixi path. */
export interface DashTarget {
  moveTo(x: number, y: number): unknown;
  lineTo(x: number, y: number): unknown;
}

/** A segment of world px: `x0, y0` to `x1, y1`. */
export type Segment = readonly [number, number, number, number];

/** `graphics` with `segment` laid as dashes `dash` long and `gap` apart from its start, to be stroked;
 *  with `within`, only what of the dashes lies inside that box, each where the whole segment puts it. */
export function dashedSegment<Target extends DashTarget>(
  graphics: Target,
  [x0, y0, x1, y1]: Segment,
  dash: number,
  gap: number,
  within?: WorldBox,
): Target {
  const length = Math.hypot(x1 - x0, y1 - y0);
  const shown: readonly [number, number] | null =
    within === undefined ? [0, 1] : clipped(x0, y0, x1, y1, within);
  if (shown === null || length === 0) return graphics;
  const period = dash + gap;
  const [first, last] = shown;
  for (let start = Math.floor((first * length) / period) * period; start < last * length; start += period) {
    // A dash the box cuts is drawn to its edge alone.
    const from = Math.max(start, first * length);
    const to = Math.min(length, start + dash, last * length);
    if (from >= to) continue;
    graphics.moveTo(x0 + ((x1 - x0) * from) / length, y0 + ((y1 - y0) * from) / length);
    graphics.lineTo(x0 + ((x1 - x0) * to) / length, y0 + ((y1 - y0) * to) / length);
  }
  return graphics;
}

/** `graphics` with the closed outline through `points` laid as dashes `dash` long and `gap` apart, each
 *  edge from its first corner, to be stroked; with `within`, only what of them lies inside that box. */
export function dashedOutline<Target extends DashTarget>(
  graphics: Target,
  points: readonly number[],
  dash: number,
  gap: number,
  within?: WorldBox,
): Target {
  const corners = points.length / 2;
  for (let at = 0; at < corners; at++) {
    const edge: Segment = [
      points[2 * at] ?? 0,
      points[2 * at + 1] ?? 0,
      points[(2 * at + 2) % points.length] ?? 0,
      points[(2 * at + 3) % points.length] ?? 0,
    ];
    dashedSegment(graphics, edge, dash, gap, within);
  }
  return graphics;
}
