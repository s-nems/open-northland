import { hexDistanceBetween } from '@open-northland/data';
import { NODE_STEP_X, NODE_STEP_Y } from '../layers/range.js';

/** A node of the map. */
export interface RouteSpot {
  readonly hx: number;
  readonly hy: number;
}

/** What of a route lies under a node of the map: one of its nodes, or the leg after node `after`. */
export type RouteHit =
  | { readonly kind: 'node'; readonly index: number }
  | { readonly kind: 'leg'; readonly after: number };

/** How far from a route's node, in hexes, a press still takes it: its mark covers about one node either
 *  way. An editor design value. */
const NODE_REACH_HEXES = 1;
/** How far from a leg, in half node steps across, a press still lands on it: about one node either side
 *  of its line. An editor design value. */
const LEG_REACH_HALVES = 2.5;
/** A row of nodes lies this far below the one above, in half node steps across. */
const NODE_ROW_HALVES = (2 * NODE_STEP_Y) / NODE_STEP_X;

/** Where a node lies on the screen's plane, in half node steps across: odd rows half a node east. */
const planeOf = ({ hx, hy }: RouteSpot) => ({ x: 2 * hx + (hy & 1), y: hy * NODE_ROW_HALVES });

/** How far `at` lies from the segment between `from` and `to`, on the screen's plane. */
function distanceToLeg(at: RouteSpot, from: RouteSpot, to: RouteSpot): number {
  const p = planeOf(at);
  const a = planeOf(from);
  const b = planeOf(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length));
  return Math.hypot(p.x - (a.x + along * dx), p.y - (a.y + along * dy));
}

/**
 * What of the route through `nodes` node `at` lands on: the nearest of its nodes within reach, else the
 * nearest leg whose line passes within reach; null on open ground. A node wins over the legs that meet
 * in it.
 */
export function routeHit(nodes: readonly RouteSpot[], at: RouteSpot): RouteHit | null {
  let node: { readonly index: number; readonly hexes: number } | null = null;
  for (const [index, each] of nodes.entries()) {
    const hexes = hexDistanceBetween(each.hx, each.hy, at.hx, at.hy);
    if (hexes <= NODE_REACH_HEXES && (node === null || hexes < node.hexes)) node = { index, hexes };
  }
  if (node !== null) return { kind: 'node', index: node.index };
  let leg: { readonly after: number; readonly far: number } | null = null;
  for (const [after, from] of nodes.entries()) {
    const to = nodes[after + 1];
    if (to === undefined) break;
    const far = distanceToLeg(at, from, to);
    if (far <= LEG_REACH_HALVES && (leg === null || far < leg.far)) leg = { after, far };
  }
  return leg === null ? null : { kind: 'leg', after: leg.after };
}
