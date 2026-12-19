import { type MapNode, SEAT_MAX, type Seat } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import { type HeadquartersTest, headquartersOf, unitsStart } from '@open-northland/editor/players';
import { firstNode } from '@open-northland/editor/rules';
import type { Place, ScriptDocument } from '@open-northland/map-format';
import { z } from 'zod';
import { type Call, refusalLine } from '../call/index.js';
import type { PlacementGround } from '../ports/index.js';
import { NODE_FORMS, type Node, NodeArg, NodeObjectArg, nodeOf } from '../reads/args.js';
import { knownIds, scopedId, scopeIds, type ThingKind } from '../reads/ids.js';
import { qualifiedId } from '../session/index.js';
import type { ScopeLattice } from './lattice.js';
import { buildingGoal, reachOf } from './walk.js';

type Unit = ScriptDocument['units'][number];
type Building = Extract<Unit, { readonly kind: 'building' }>;

/** Every form an anchor is written in, which a refusal of one and the anchors concept list. */
export const ANCHOR_WORDS = `an anchor is a node (${NODE_FORMS}), a place or continent id, {"seat": n} or {"between": [a, b]}`;

/** A node, a place or continent id, or a seat's start. A string is a node when it reads "hx,hy". */
const SingleAnchor = z.union(
  [z.string(), NodeObjectArg, z.strictObject({ seat: z.number().int().min(0).max(SEAT_MAX) })],
  { error: ANCHOR_WORDS },
);

/** How a between anchor joins its two ends. */
const ALONG = ['walk', 'line'] as const;
/** Where between lies when `at` is left out: halfway. */
const HALFWAY = 0.5;
const PERCENT = 100;

/** Where a terrain read or a spot search starts: a single anchor, or the node between two along the
 *  walk that joins them, else the straight line. */
export const AnchorArg = z.union(
  [
    SingleAnchor,
    z.strictObject({
      between: z.tuple([SingleAnchor, SingleAnchor]),
      along: z.enum(ALONG).optional(),
      at: z.number().min(0).max(1).optional(),
    }),
  ],
  { error: ANCHOR_WORDS },
);
export type AnchorWritten = z.infer<typeof AnchorArg>;

/** How a client lists an anchor: by the word alone, short where a tool takes several anchors; the
 *  tool's description gives its forms. A string or an object, it takes no single type. */
export const ANCHOR_FORMS: ReadonlyMap<z.ZodType, Record<string, unknown>> = new Map([
  [AnchorArg, { description: 'an anchor' }],
]);

const PLACE_KINDS: ReadonlySet<ThingKind> = new Set(['point', 'area', 'square', 'route']);

/** A seat's start: its headquarters, else the unit the game opens its view on. */
export interface SeatStart {
  readonly unit: Unit;
  readonly by: 'headquarters' | 'first unit';
}

export function seatStart(
  units: readonly Unit[],
  seat: Seat,
  isHeadquarters: HeadquartersTest,
): SeatStart | null {
  const own = units.filter((unit) => unit.seat === seat);
  const headquarters = headquartersOf(own, seat, isHeadquarters);
  if (headquarters !== undefined) return { unit: headquarters, by: 'headquarters' };
  const first = unitsStart(own);
  return first === undefined ? null : { unit: first, by: 'first unit' };
}

export interface Anchor {
  readonly node: Node;
  /** How an answer names it: `node 20,30`, `p3 (point "Harbour" at 20,30)`, `rt1 (route from its first
   *  node 20,30)`, `seat 0's headquarters u3 at 118,79`. */
  readonly text: string;
  readonly place: Place | null;
  /** The building whose anchor it is, which a walk from it starts inside. */
  readonly building: Building | null;
  /** The continent or water body label where the anchor is a continent id. */
  readonly continent?: number;
}

export type AnchorAnswer =
  | { readonly ok: true; readonly anchor: Anchor }
  | { readonly ok: false; readonly refusal: string };

/** What an anchor is read against: the call, its scope's documents and terrain, and the placement
 *  ground a between anchor walks on; without it a between anchor takes the straight line. */
export interface AnchorContext {
  readonly call: Call;
  readonly scope: MapScopeModel;
  readonly lattice: ScopeLattice;
  readonly ground?: PlacementGround;
}

const CONTINENT_ID = /^(?:.+:)?c(\d+)$/;

const nodeText = ({ hx, hy }: MapNode): string => `${hx},${hy}`;

const buildingAt = (units: readonly Unit[], { hx, hy }: Node): Building | null =>
  units.find((unit): unit is Building => unit.kind === 'building' && unit.hx === hx && unit.hy === hy) ??
  null;

/** The node `written` names at argument `path`, or the refusal row saying why it names none. */
export function resolveAnchor(context: AnchorContext, written: AnchorWritten, path: string): AnchorAnswer {
  if (typeof written === 'object' && 'between' in written) return resolveBetween(context, written, path);
  return resolveSingle(context, written, path);
}

type SingleWritten = z.infer<typeof SingleAnchor>;
type BetweenWritten = Extract<AnchorWritten, { readonly between: unknown }>;

/** `c12 (water body of 2473 nodes, box 115,337 to 212,423, centre 154,390)`, or the refusal of an id
 *  this scope has no continent for. */
function continentAnchor(context: AnchorContext, written: string, label: number, path: string): AnchorAnswer {
  const { call, lattice } = context;
  const bare = scopedId(call.map.model, call.scope, written);
  if (!bare.ok)
    return { ok: false, refusal: refusalLine(bare.refusal.code, `${path}: ${bare.refusal.message}`) };
  const body = lattice.bodies().get(label);
  if (body === undefined) {
    const highest = Math.max(0, ...lattice.bodies().keys());
    const message = `${path}: no continent or water body c${label}; this scope has c1 to c${highest} (get_map_overview).`;
    return { ok: false, refusal: refusalLine('unknownId', message) };
  }
  const id = qualifiedId(call.map.model, call.scope, `c${label}`);
  const what = body.kind === 'water' ? 'water body' : 'continent';
  const { box } = body;
  const text = `${id} (${what} of ${body.nodes} nodes, box ${box.minHx},${box.minHy} to ${box.maxHx},${box.maxHy}, centre ${nodeText(body.centre)})`;
  return { ok: true, anchor: { node: body.centre, text, place: null, building: null, continent: label } };
}

/** The node at fraction `at` of the way from `from` to `to`: on the walk that joins them where one
 *  does and the call does not ask for the line, else on the straight line. */
function resolveBetween(context: AnchorContext, written: BetweenWritten, path: string): AnchorAnswer {
  const [first, second] = written.between;
  const from = resolveSingle(context, first, `${path}.between[0]`);
  const to = resolveSingle(context, second, `${path}.between[1]`);
  if (!from.ok || !to.ok)
    return { ok: false, refusal: [from, to].flatMap((end) => (end.ok ? [] : [end.refusal])).join('\n') };
  const at = written.at ?? HALFWAY;
  const share = at === HALFWAY ? 'halfway' : `${Math.round(at * PERCENT)}% of the way`;
  const ends = `from ${from.anchor.text} to ${to.anchor.text}`;
  const { ground } = context;
  let lineWhy = 'as asked';
  if (written.along !== 'line') {
    lineWhy = ground === undefined ? 'this call reads no walk' : 'no walk joins them';
    if (ground !== undefined) {
      const reach = reachOf(ground, context.call.session, from.anchor.node, from.anchor.building);
      const goal =
        to.anchor.building === null ? to.anchor.node : buildingGoal(ground, reach, to.anchor.building);
      const nodes = reach.path(goal);
      const node = nodes?.[Math.round((nodes.length - 1) * at)];
      if (nodes !== null && node !== undefined) {
        const steps = nodes.length - 1;
        const text = `node ${nodeText(node)}, ${share} ${ends} along the walk of ${steps} ${steps === 1 ? 'step' : 'steps'}`;
        return { ok: true, anchor: { node, text, place: null, building: null } };
      }
    }
  }
  const a = from.anchor.node;
  const b = to.anchor.node;
  const node = { hx: Math.round(a.hx + (b.hx - a.hx) * at), hy: Math.round(a.hy + (b.hy - a.hy) * at) };
  const text = `node ${nodeText(node)}, ${share} ${ends} on the straight line (${lineWhy})`;
  return { ok: true, anchor: { node, text, place: null, building: null } };
}

function resolveSingle(context: AnchorContext, written: SingleWritten, path: string): AnchorAnswer {
  const { call, scope, lattice } = context;
  const qualified = (id: string) => qualifiedId(call.map.model, call.scope, id);
  const { units } = scope.script;
  const offMap = (node: Node): AnchorAnswer => ({
    ok: false,
    refusal: refusalLine(
      'offMap',
      `${path}: node ${nodeText(node)} is off the map; nodes run hx 0-${lattice.nodeWidth - 1}, hy 0-${lattice.nodeHeight - 1}.`,
    ),
  });
  if (typeof written === 'object' && 'seat' in written) {
    const start = seatStart(units, written.seat, call.ports.content.checks.isHeadquarters);
    if (start === null) {
      const message = `${path}: seat ${written.seat} owns no unit in this scope, so it has no start. Pass a node or a place id.`;
      return { ok: false, refusal: refusalLine('noStart', message) };
    }
    const { unit, by } = start;
    const said =
      by === 'headquarters'
        ? `seat ${written.seat}'s headquarters ${qualified(unit.id)} at ${nodeText(unit)}`
        : `seat ${written.seat}'s first unit ${qualified(unit.id)} at ${nodeText(unit)} (it has no headquarters)`;
    const node = { hx: unit.hx, hy: unit.hy };
    if (!lattice.onMap(node.hx, node.hy)) return offMap(node);
    const building = unit.kind === 'building' ? unit : null;
    return { ok: true, anchor: { node, text: said, place: null, building } };
  }
  const isNode = typeof written === 'object' || NodeArg.safeParse(written).success;
  if (isNode) {
    const node = nodeOf(written);
    if (!lattice.onMap(node.hx, node.hy)) return offMap(node);
    return {
      ok: true,
      anchor: {
        node,
        text: `node ${nodeText(node)}`,
        place: null,
        building: buildingAt(units, node),
      },
    };
  }
  const continent = CONTINENT_ID.exec(written);
  if (continent !== null) return continentAnchor(context, written, Number(continent[1]), path);
  const ids = {
    map: call.map.model,
    scope: call.scope,
    ids: scopeIds(scope, call.map.model.main.script),
    qualified,
  };
  const found = knownIds([written], ids, PLACE_KINDS, path);
  if (!found.ok) return { ok: false, refusal: found.refusals.join('\n') };
  const place = scope.script.places.find((each) => each.id === found.ids[0]);
  if (place === undefined) throw new Error(`terrain: place ${written} was found but is not stored`);
  const node = firstNode(place);
  if (!lattice.onMap(node.hx, node.hy)) return offMap(node);
  const range = 'range' in place ? ` range ${place.range}` : '';
  const at = place.kind === 'route' ? 'from its first node' : 'at';
  const label = place.label === undefined ? '' : ` ${JSON.stringify(place.label)}`;
  return {
    ok: true,
    anchor: {
      node,
      text: `${qualified(place.id)} (${place.kind}${label} ${at} ${nodeText(node)}${range})`,
      place,
      building: null,
    },
  };
}
