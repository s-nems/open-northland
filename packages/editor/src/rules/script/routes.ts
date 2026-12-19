import {
  ROUTE_NODES_MAX,
  ROUTE_NODES_MIN,
  type Route,
  RouteId,
  type ScriptDocument,
} from '@open-northland/map-format';
import { type RuleStep, ruleStep, type ScriptEdit } from './edit.js';
import { ruleEdit } from './rules.js';

/** A node a route leads through. */
export interface RouteNode {
  readonly hx: number;
  readonly hy: number;
}

/** Why a route keeps the nodes it has: it holds as many as the format takes, or as few. */
export type RouteRefusal = 'routeFull' | 'routeShort';

/** A route with its nodes changed, or why they stay, the script unchanged. */
export type RouteEdit = ScriptEdit & { readonly refused: RouteRefusal | null };

/** Whether `value` is the id of a route: what tells a route from a point in a field that takes either. */
export const isRouteId = (value: unknown): value is RouteId => RouteId.safeParse(value).success;

/** Route `id` of `script`; throws when the script has none. */
export function routeOf(script: Pick<ScriptDocument, 'places'>, id: RouteId): Route {
  const route = script.places.find((place) => place.id === id);
  if (route === undefined || route.kind !== 'route') throw new Error(`rules: the script has no route ${id}`);
  return route;
}

function withNodes(
  script: ScriptDocument,
  id: RouteId,
  nodes: readonly RouteNode[],
  step: RuleStep,
): RouteEdit {
  routeOf(script, id);
  if (!nodes.every(({ hx, hy }) => Number.isInteger(hx) && Number.isInteger(hy)))
    throw new RangeError(`rules: route ${id} takes whole nodes`);
  const refused =
    nodes.length > ROUTE_NODES_MAX ? 'routeFull' : nodes.length < ROUTE_NODES_MIN ? 'routeShort' : null;
  if (refused !== null) return { ...ruleEdit(script, script, ruleStep(step)), refused };
  const places = script.places.map((place) =>
    place.id === id && place.kind === 'route'
      ? { ...place, nodes: nodes.map(({ hx, hy }) => ({ hx, hy })) }
      : place,
  );
  return { ...ruleEdit(script, { ...script, places }, ruleStep(step)), refused: null };
}

/** Route `id` leading through `nodes` instead: the whole of it drawn anew. */
export function setRouteNodes(script: ScriptDocument, id: RouteId, nodes: readonly RouteNode[]): RouteEdit {
  return withNodes(script, id, nodes, 'routeRedrawn');
}

/** Node `index` of route `id` at `node`; the script as it was when it stands there already. */
export function moveRouteNode(
  script: ScriptDocument,
  id: RouteId,
  index: number,
  node: RouteNode,
): ScriptEdit {
  const { nodes } = routeOf(script, id);
  const held = nodes[index];
  if (held === undefined) throw new RangeError(`rules: route ${id} has no node ${index}`);
  if (held.hx === node.hx && held.hy === node.hy) return ruleEdit(script, script, ruleStep('routeNodeMoved'));
  return withNodes(
    script,
    id,
    nodes.map((each, at) => (at === index ? node : each)),
    'routeNodeMoved',
  );
}

/** Route `id` with `node` as its node `index`, the ones from there on one further: `index` of its
 *  length adds the node at its end. */
export function addRouteNode(script: ScriptDocument, id: RouteId, index: number, node: RouteNode): RouteEdit {
  const { nodes } = routeOf(script, id);
  if (!Number.isInteger(index) || index < 0 || index > nodes.length)
    throw new RangeError(`rules: route ${id} takes no node at ${index}`);
  return withNodes(script, id, [...nodes.slice(0, index), node, ...nodes.slice(index)], 'routeNodeAdded');
}

/** Route `id` without its node `index`. */
export function removeRouteNode(script: ScriptDocument, id: RouteId, index: number): RouteEdit {
  const { nodes } = routeOf(script, id);
  if (nodes[index] === undefined) throw new RangeError(`rules: route ${id} has no node ${index}`);
  return withNodes(
    script,
    id,
    nodes.filter((_, at) => at !== index),
    'routeNodeRemoved',
  );
}

/** Route `id` leading the other way: its last node first. */
export function reverseRoute(script: ScriptDocument, id: RouteId): ScriptEdit {
  return withNodes(script, id, [...routeOf(script, id).nodes].reverse(), 'routeReversed');
}
