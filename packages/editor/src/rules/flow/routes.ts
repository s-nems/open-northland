import type { RuleId } from '@open-northland/map-format';
import type { FlowLink, RuleFlow } from './flow.js';
import { FLOW_LINK_KINDS, type FlowLinkKind } from './links.js';

/** Editor design values: the gutter beside a column holds at most this many nested arcs, and an arc
 *  joins two cards at most this many rows apart; past either its link draws as a stub pair. */
export const ARC_LANES = 4;
export const ARC_ROWS = 12;

/** How far apart two cards in different columns may stand for their link to draw as one curve: past
 *  `columns` columns it would run under the cards between, past `rows` rows its ends never show
 *  together. Each zoom level of the interface sets its own. */
export interface CurveLimits {
  readonly columns: number;
  readonly rows: number;
}

/** How a drawn link shows: a curve from column to column, an arc in the gutter right of the one
 *  column both its cards share, `lane` 0 nearest the cards, or a stub on each of its two cards. */
export type FlowRoute =
  | { readonly shape: 'curve' }
  | { readonly shape: 'arc'; readonly lane: number }
  | { readonly shape: 'stub' };

/** A card's stub for its stub links of one kind and direction: `out` where the card is the link's
 *  `from`, `in` where it is its `to`. */
export interface FlowStub {
  readonly direction: 'out' | 'in';
  readonly kind: FlowLinkKind;
  readonly links: readonly FlowLink[];
}

/** The routes of a flow's drawn links: neither bundled into a count nor, while `offShown` is false,
 *  switching a rule off. */
export interface FlowRoutes {
  /** The route of `link`, undefined for a link that does not draw. */
  of(link: FlowLink): FlowRoute | undefined;
  /** The stubs on `rule`'s card, outgoing before incoming, each in `FLOW_LINK_KINDS` order. */
  stubsAt(rule: RuleId): readonly FlowStub[];
}

const CURVE: FlowRoute = { shape: 'curve' };
const STUB: FlowRoute = { shape: 'stub' };

const routed = new WeakMap<RuleFlow, Map<CurveLimits, Map<boolean, FlowRoutes>>>();

/** The routes of `flow` under `limits`; read once per flow, limits object and `offShown`. */
export function flowRoutes(flow: RuleFlow, limits: CurveLimits, offShown: boolean): FlowRoutes {
  const byLimits = routed.get(flow) ?? new Map<CurveLimits, Map<boolean, FlowRoutes>>();
  routed.set(flow, byLimits);
  const byOff = byLimits.get(limits) ?? new Map<boolean, FlowRoutes>();
  byLimits.set(limits, byOff);
  const known = byOff.get(offShown);
  if (known !== undefined) return known;
  const made = routeFlow(flow, limits, offShown);
  byOff.set(offShown, made);
  return made;
}

interface Spot {
  readonly column: number;
  readonly row: number;
}

/** An arc's run along its column in half rows: a card's upper port at twice its row, its lower one
 *  next. An arc leaves its source at the port facing its target and enters its target the same way,
 *  so a chain of arcs down a column shares no run. */
interface Run {
  readonly link: FlowLink;
  readonly down: boolean;
  readonly top: number;
  readonly bottom: number;
}

/** Two runs of one kind that leave one port or enter one port share their lane as one line that
 *  branches, as a rule waiting for several does. */
const shareLane = (a: Run, b: Run): boolean =>
  a.link.kind === b.link.kind &&
  a.down === b.down &&
  (a.link.to === b.link.to || a.link.from === b.link.from);

function routeFlow(flow: RuleFlow, limits: CurveLimits, offShown: boolean): FlowRoutes {
  const spots = new Map<RuleId, Spot>();
  [...flow.steps, flow.never].forEach((rules, column) => {
    for (const [row, rule] of rules.entries()) spots.set(rule, { column, row });
  });
  const routes = new Map<FlowLink, FlowRoute>();
  const runs = new Map<number, Run[]>();
  for (const link of flow.links) {
    if (link.bundledAtFrom || link.bundledAtTo || (!offShown && link.kind === 'off')) continue;
    const from = spots.get(link.from);
    const to = spots.get(link.to);
    if (from === undefined || to === undefined) continue;
    const rows = Math.abs(to.row - from.row);
    if (from.column === to.column) {
      if (rows > ARC_ROWS) routes.set(link, STUB);
      else {
        const down = to.row > from.row;
        const run: Run = down
          ? { link, down, top: 2 * from.row + 1, bottom: 2 * to.row }
          : { link, down, top: 2 * to.row + 1, bottom: 2 * from.row };
        const list = runs.get(from.column);
        if (list === undefined) runs.set(from.column, [run]);
        else list.push(run);
      }
      continue;
    }
    const columns = to.column - from.column;
    routes.set(link, columns > 0 && columns <= limits.columns && rows <= limits.rows ? CURVE : STUB);
  }
  for (const list of runs.values()) laneRuns(list, routes);

  const stubs = new Map<
    RuleId,
    { direction: FlowStub['direction']; kind: FlowLinkKind; links: FlowLink[] }[]
  >();
  const fileStub = (rule: RuleId, direction: FlowStub['direction'], link: FlowLink): void => {
    const list = stubs.get(rule) ?? [];
    stubs.set(rule, list);
    const stub = list.find((each) => each.direction === direction && each.kind === link.kind);
    if (stub === undefined) list.push({ direction, kind: link.kind, links: [link] });
    else stub.links.push(link);
  };
  for (const [link, route] of routes) {
    if (route.shape !== 'stub') continue;
    fileStub(link.from, 'out', link);
    fileStub(link.to, 'in', link);
  }
  const order = (stub: FlowStub): number =>
    Number(stub.direction === 'in') * FLOW_LINK_KINDS.length + FLOW_LINK_KINDS.indexOf(stub.kind);
  for (const list of stubs.values()) list.sort((a, b) => order(a) - order(b));
  return {
    of: (link) => routes.get(link),
    stubsAt: (rule) => stubs.get(rule) ?? [],
  };
}

/** Nest `runs` of one column: the shortest first, each into the lane nearest the cards that holds no
 *  run it meets but those it shares a lane with, so a longer arc stands outside the shorter ones it
 *  spans; past `ARC_LANES` a stub. */
function laneRuns(runs: Run[], routes: Map<FlowLink, FlowRoute>): void {
  runs.sort((a, b) => a.bottom - a.top - (b.bottom - b.top) || a.top - b.top);
  const lanes: Run[][] = [];
  for (const run of runs) {
    let lane = lanes.findIndex((held) =>
      held.every((other) => other.bottom < run.top || run.bottom < other.top || shareLane(other, run)),
    );
    if (lane < 0 && lanes.length < ARC_LANES) {
      lane = lanes.length;
      lanes.push([]);
    }
    if (lane < 0) {
      routes.set(run.link, STUB);
      continue;
    }
    lanes[lane]?.push(run);
    routes.set(run.link, { shape: 'arc', lane });
  }
}
