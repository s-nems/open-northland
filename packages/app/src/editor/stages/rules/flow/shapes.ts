import type { FlowLink, FlowRoutes } from '@open-northland/editor/rules';
import { type ArrowEnds, arrowEnds, cardRect, columnLeft, type FlowGrid, type GridPlace } from './layout.js';

/** The share of an arrow's run its curve's handles reach out level from each end, an editor design
 *  value. */
const HANDLE_SHARE = 0.5;
/** Design px a handle reaches at most, so a long arrow runs straight between its ends. */
const HANDLE_MOST = 60;
/** Design px of an arc's rounded corners at most, an editor design value. */
const ARC_CORNER = 5;

/** How far a forward arrow's curve runs level out of its source and into its target. */
const handleReach = ({ x1, x2 }: ArrowEnds): number => Math.min(HANDLE_MOST, (x2 - x1) * HANDLE_SHARE);

export function curvePath(ends: ArrowEnds): string {
  const { x1, y1, x2, y2 } = ends;
  const reach = handleReach(ends);
  return `M${x1} ${y1}C${x1 + reach} ${y1} ${x2 - reach} ${y2} ${x2} ${y2}`;
}

type Point = { readonly x: number; readonly y: number };

/** A link as drawn: its SVG path, read cause to effect, the middle of its run, where a mark on it
 *  stands, and its two ends. */
export interface LinkShape {
  readonly path: string;
  readonly middle: Point;
  readonly start: Point;
  readonly end: Point;
}

/** The shape of a curve between `ends`. */
export const curveShape = (ends: ArrowEnds): LinkShape => ({
  path: curvePath(ends),
  middle: { x: (ends.x1 + ends.x2) / 2, y: (ends.y1 + ends.y2) / 2 },
  start: { x: ends.x1, y: ends.y1 },
  end: { x: ends.x2, y: ends.y2 },
});

/** A rule link in view as drawn, `arc` for one in its column's gutter. */
export interface ShapedLink {
  readonly link: FlowLink;
  readonly shape: LinkShape;
  readonly arc: boolean;
}

/** An arc from `from` to `to`, two cards of one column, in lane `lane` of the gutter right of it: out
 *  of the source's port facing the target, along the lane and into the target's port facing back. */
export function arcShape(grid: FlowGrid, from: GridPlace, to: GridPlace, lane: number): LinkShape {
  const { cardWidth, arc } = grid.metrics;
  const right = columnLeft(grid, from.column) + cardWidth;
  const x = right + arc.first + lane * arc.step;
  const down = to.row > from.row;
  const port = (place: GridPlace, upper: boolean, inset: number): number => {
    const rect = cardRect(grid, place);
    if (arc.inset === 0) return rect.y + rect.h / 2;
    return upper ? rect.y + inset : rect.y + rect.h - inset;
  };
  const y1 = port(from, !down, arc.inset);
  const y2 = port(to, down, arc.inset + arc.split);
  const sign = down ? 1 : -1;
  const corner = Math.min(ARC_CORNER, x - right, Math.abs(y2 - y1) / 2);
  return {
    path:
      `M${right} ${y1}H${x - corner}Q${x} ${y1} ${x} ${y1 + sign * corner}` +
      `V${y2 - sign * corner}Q${x} ${y2} ${x - corner} ${y2}H${right}`,
    middle: { x, y: (y1 + y2) / 2 },
    start: { x: right, y: y1 },
    end: { x: right, y: y2 },
  };
}

/** The shape of `link` on `grid` by its route; null for a link drawn as stubs, or not at all. */
export function linkShape(grid: FlowGrid, routes: FlowRoutes, link: FlowLink): LinkShape | null {
  const route = routes.of(link);
  const from = grid.places.get(link.from);
  const to = grid.places.get(link.to);
  if (route === undefined || route.shape === 'stub' || from === undefined || to === undefined) return null;
  if (route.shape === 'arc') return arcShape(grid, from, to, route.lane);
  return curveShape(arrowEnds(grid, from, to));
}
