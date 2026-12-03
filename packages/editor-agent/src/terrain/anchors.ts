import { SEAT_MAX, type Seat } from '@open-northland/data';
import type { MapScopeModel } from '@open-northland/editor/model';
import { headquartersOf, unitsStart } from '@open-northland/editor/players';
import type { Place, ScriptDocument } from '@open-northland/map-format';
import { z } from 'zod';
import { type Call, refusalLine } from '../call/index.js';
import { type Node, NodeArg, nodeOf } from '../reads/args.js';
import { knownIds, scopeIds, type ThingKind } from '../reads/ids.js';
import { qualifiedId } from '../session/index.js';
import type { ScopeLattice } from './lattice.js';

type Unit = ScriptDocument['units'][number];
type Building = Extract<Unit, { readonly kind: 'building' }>;

const Coordinate = z.number().int().min(0);

/** Where a terrain read or a spot search starts: a node, a place id, or a seat's start. A string is a
 *  node when it reads "hx,hy". */
export const AnchorArg = z.union([
  z.string(),
  z.strictObject({ hx: Coordinate, hy: Coordinate }),
  z.strictObject({ seat: z.number().int().min(0).max(SEAT_MAX) }),
]);
export type AnchorWritten = z.infer<typeof AnchorArg>;

/** How a client lists an anchor: its forms in words, short where a tool takes several anchors. */
export const ANCHOR_FORMS: ReadonlyMap<z.ZodType, Record<string, unknown>> = new Map([
  [
    AnchorArg,
    { anyOf: [{ type: 'string' }, { type: 'object' }], description: '"hx,hy", a place id or {"seat": n}' },
  ],
]);

const PLACE_KINDS: ReadonlySet<ThingKind> = new Set(['point', 'area', 'square']);

/** A seat's start: its headquarters, else the unit the game opens its view on. */
export interface SeatStart {
  readonly unit: Unit;
  readonly by: 'headquarters' | 'first unit';
}

export function seatStart(
  units: readonly Unit[],
  seat: Seat,
  isHeadquarters: (house: string, level: number) => boolean,
): SeatStart | null {
  const own = units.filter((unit) => unit.seat === seat);
  const headquarters = headquartersOf(own, seat, isHeadquarters);
  if (headquarters !== undefined) return { unit: headquarters, by: 'headquarters' };
  const first = unitsStart(own);
  return first === undefined ? null : { unit: first, by: 'first unit' };
}

export interface Anchor {
  readonly node: Node;
  /** How an answer names it: `node 20,30`, `p3 (point "Harbour" at 20,30)`, `seat 0's headquarters u3 at
   *  118,79`. */
  readonly text: string;
  readonly place: Place | null;
  /** The building whose anchor it is, which a walk from it starts inside. */
  readonly building: Building | null;
}

export type AnchorAnswer =
  | { readonly ok: true; readonly anchor: Anchor }
  | { readonly ok: false; readonly refusal: string };

/** What an anchor is read against: the call, its scope's documents and terrain. */
export interface AnchorContext {
  readonly call: Call;
  readonly scope: MapScopeModel;
  readonly lattice: ScopeLattice;
}

const nodeText = ({ hx, hy }: Node): string => `${hx},${hy}`;

const buildingAt = (units: readonly Unit[], { hx, hy }: Node): Building | null =>
  units.find((unit): unit is Building => unit.kind === 'building' && unit.hx === hx && unit.hy === hy) ??
  null;

/** The node `written` names at argument `path`, or the refusal row saying why it names none. */
export function resolveAnchor(context: AnchorContext, written: AnchorWritten, path: string): AnchorAnswer {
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
      anchor: { node, text: `node ${nodeText(node)}`, place: null, building: buildingAt(units, node) },
    };
  }
  const ids = { map: call.map.model, scope: call.scope, ids: scopeIds(scope), qualified };
  const found = knownIds([written], ids, PLACE_KINDS);
  if (!found.ok) {
    // Each row is `code  message`; the path goes in front of the message.
    const rows = found.refusals.map((row) => row.replace(/^(\S+) {2}/, `$1  ${path}: `));
    return { ok: false, refusal: rows.join('\n') };
  }
  const place = scope.script.places.find((each) => each.id === found.ids[0]);
  if (place === undefined) throw new Error(`terrain: place ${written} was found but is not stored`);
  const node = { hx: place.hx, hy: place.hy };
  if (!lattice.onMap(node.hx, node.hy)) return offMap(node);
  const range = place.kind === 'point' ? '' : ` range ${place.range}`;
  const label = place.label === undefined ? '' : ` ${JSON.stringify(place.label)}`;
  return {
    ok: true,
    anchor: {
      node,
      text: `${qualified(place.id)} (${place.kind}${label} at ${nodeText(node)}${range})`,
      place,
      building: null,
    },
  };
}
