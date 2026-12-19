import { hexDistanceBetween, type MapNode, type NodeBox } from '@open-northland/data';
import { type MapScopeModel, scopeOf } from '@open-northland/editor/model';
import type { Place, ScriptDocument } from '@open-northland/map-format';
import { type Call, refusalLine } from '../call/index.js';
import type { PlacementGround } from '../ports/index.js';
import { routeNodesText } from '../reads/thing-rows.js';
import { qualifiedId } from '../session/index.js';
import { type FitContext, fitContext } from './fit.js';
import { type ScopeLattice, scopeLattice } from './lattice.js';

type Unit = ScriptDocument['units'][number];
export type Building = Extract<Unit, { readonly kind: 'building' }>;

/** What a terrain read or a spot search reads of its call's scope. */
export interface TerrainView {
  readonly call: Call;
  readonly scope: MapScopeModel;
  readonly lattice: ScopeLattice;
  readonly ground: PlacementGround;
  readonly fit: FitContext;
  qualified(id: string): string;
}

export type ViewAnswer =
  | { readonly ok: true; readonly view: TerrainView }
  | { readonly ok: false; readonly refusal: string };

/** The view of `call`'s scope, or the `terrainUnavailable` refusal while the host has no ground. */
export async function terrainView(call: Call): Promise<ViewAnswer> {
  const { ports } = call;
  const ground = await ports.placement.ground(call.scope);
  if (ground === null) {
    const message = `${ports.placement.unavailable} Retrying at once will not help; call again after other work.`;
    return { ok: false, refusal: refusalLine('terrainUnavailable', message) };
  }
  const scope = scopeOf(call.map.model, call.scope);
  const lattice = scopeLattice(call, scope.terrain);
  return {
    ok: true,
    view: {
      call,
      scope,
      lattice,
      ground,
      fit: fitContext(ground, lattice, scope.script.units, ports.placement, ports.content.objectKind),
      qualified: (id) => qualifiedId(call.map.model, call.scope, id),
    },
  };
}

export const nodeText = ({ hx, hy }: MapNode): string => `${hx},${hy}`;

/** Whether `place` covers node `(hx, hy)`: a point its node, an area the hexes within its range, a
 *  square its range of nodes either way on both axes, a route its nodes alone. */
export function placeCovers(place: Place, hx: number, hy: number): boolean {
  switch (place.kind) {
    case 'point':
      return place.hx === hx && place.hy === hy;
    case 'area':
      return hexDistanceBetween(place.hx, place.hy, hx, hy) <= place.range;
    case 'square':
      return Math.abs(place.hx - hx) <= place.range && Math.abs(place.hy - hy) <= place.range;
    case 'route':
      return place.nodes.some((node) => node.hx === hx && node.hy === hy);
  }
}

/** The nodes `place` itself stands on: a route's in order, else its one node; the nodes of some seats
 *  apart are left out. */
export const ownNodes = (place: Place): readonly MapNode[] =>
  place.kind === 'route' ? place.nodes : [place];

/** `p3 point "Harbour" at 20,30 range 4`, `rt1 route through 20,30 -> 24,30`. */
export function placeText(view: TerrainView, place: Place): string {
  const label = place.label === undefined ? '' : ` ${JSON.stringify(place.label)}`;
  const named = `${view.qualified(place.id)} ${place.kind}${label}`;
  if (place.kind === 'route') return `${named} through ${routeNodesText(place.nodes)}`;
  const range = place.kind === 'point' ? '' : ` range ${place.range}`;
  return `${named} at ${nodeText(place)}${range}`;
}

/** How far past its anchor a building's footprint may reach, in nodes either way: beyond the content's
 *  largest, a wonder's margin of 22 node rows. An agent design value. */
const FOOTPRINT_REACH_NODES = 24;

/** What part of a building a node is. */
export interface BuildingPart {
  readonly building: Building;
  readonly part: 'walls' | 'door';
}

/** The walls and doors of the scope's buildings over the nodes of `box`, by `hy * nodeWidth + hx`. */
export function buildingParts(view: TerrainView, box: NodeBox): ReadonlyMap<number, BuildingPart> {
  const { nodeWidth } = view.lattice;
  const parts = new Map<number, BuildingPart>();
  const inBox = ({ hx, hy }: MapNode) =>
    hx >= box.minHx && hx <= box.maxHx && hy >= box.minHy && hy <= box.maxHy;
  for (const unit of view.scope.script.units) {
    if (unit.kind !== 'building') continue;
    const near =
      unit.hx >= box.minHx - FOOTPRINT_REACH_NODES &&
      unit.hx <= box.maxHx + FOOTPRINT_REACH_NODES &&
      unit.hy >= box.minHy - FOOTPRINT_REACH_NODES &&
      unit.hy <= box.maxHy + FOOTPRINT_REACH_NODES;
    if (!near) continue;
    const footprint = view.ground.start.footprint(unit, unit);
    const walls = footprint === null ? [unit] : footprint.walls;
    for (const node of walls)
      if (inBox(node)) parts.set(node.hy * nodeWidth + node.hx, { building: unit, part: 'walls' });
    const door = footprint?.door;
    if (door !== undefined && inBox(door) && !parts.has(door.hy * nodeWidth + door.hx))
      parts.set(door.hy * nodeWidth + door.hx, { building: unit, part: 'door' });
  }
  return parts;
}

/** What a node is to a person, as the grid and the shares tell it. */
export type NodeState = 'open' | 'blocked' | 'steep' | 'water';

export function nodeState(view: TerrainView, hx: number, hy: number): NodeState {
  const { start, bare } = view.ground;
  if (start.water(hx, hy)) return 'water';
  if (!bare.walks(hx, hy)) return 'steep';
  return start.stands(hx, hy) ? 'open' : 'blocked';
}
