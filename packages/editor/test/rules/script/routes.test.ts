import { ROUTE_NODES_MAX, ROUTE_NODES_MIN, type ScriptDocument } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  addRouteNode,
  moveRouteNode,
  type RouteNode,
  removeRouteNode,
  reverseRoute,
  routeOf,
  setRouteNodes,
} from '../../../src/rules/script/routes.js';
import { rulesScript } from '../../fixtures/rules.js';
import { canonicalScript } from '../../support/canonical-script.js';

const ROUTE = 'rt1';
const WEST: RouteNode = { hx: 2, hy: 2 };
const MIDDLE: RouteNode = { hx: 8, hy: 6 };
const EAST: RouteNode = { hx: 14, hy: 2 };

/** The rules fixture with route `rt1` „Szlak” leading through `nodes`. */
function routed(nodes: readonly RouteNode[] = [WEST, MIDDLE, EAST]): ScriptDocument {
  const script = rulesScript();
  return {
    ...script,
    places: [...script.places, { id: ROUTE, kind: 'route', nodes: [...nodes], label: 'Szlak' }],
  };
}

/** `count` nodes in a row. */
const row = (count: number): RouteNode[] => Array.from({ length: count }, (_, hx) => ({ hx, hy: 0 }));

describe('a route on the map', () => {
  it('redraws a route whole in one step, between the fewest and the most nodes a route leads through', () => {
    const script = routed();
    const redrawn = setRouteNodes(script, ROUTE, [EAST, WEST]);
    expect(redrawn.refused).toBeNull();
    expect(routeOf(redrawn.script, ROUTE)).toEqual({
      id: ROUTE,
      kind: 'route',
      nodes: [EAST, WEST],
      label: 'Szlak',
    });
    expect(redrawn.step.key).toBe('rules.steps.routeRedrawn');
    expect(canonicalScript(redrawn.script)).toStrictEqual(redrawn.script);
    const short = setRouteNodes(script, ROUTE, row(ROUTE_NODES_MIN - 1));
    expect(short.refused).toBe('routeShort');
    expect(short.script).toBe(script);
    const full = setRouteNodes(script, ROUTE, row(ROUTE_NODES_MAX + 1));
    expect(full.refused).toBe('routeFull');
    expect(full.script).toBe(script);
  });

  it('moves one node of a route, and leaves the script as it was when the node stands there already', () => {
    const script = routed();
    const moved = moveRouteNode(script, ROUTE, 1, { hx: 9, hy: 7 });
    expect(routeOf(moved.script, ROUTE).nodes).toEqual([WEST, { hx: 9, hy: 7 }, EAST]);
    expect(moved.step.key).toBe('rules.steps.routeNodeMoved');
    expect(moveRouteNode(script, ROUTE, 1, MIDDLE).script).toBe(script);
  });

  it('adds a node at its index, or at the end past the last, until a route leads through the most it may', () => {
    const script = routed();
    const node = { hx: 5, hy: 9 };
    const inserted = addRouteNode(script, ROUTE, 1, node);
    expect(routeOf(inserted.script, ROUTE).nodes).toEqual([WEST, node, MIDDLE, EAST]);
    expect(inserted.step.key).toBe('rules.steps.routeNodeAdded');
    expect(routeOf(addRouteNode(script, ROUTE, 3, node).script, ROUTE).nodes).toEqual([
      WEST,
      MIDDLE,
      EAST,
      node,
    ]);
    const full = routed(row(ROUTE_NODES_MAX));
    const refused = addRouteNode(full, ROUTE, ROUTE_NODES_MAX, node);
    expect(refused.refused).toBe('routeFull');
    expect(refused.script).toBe(full);
  });

  it('removes a node until a route leads through the fewest it may', () => {
    const script = routed();
    const removed = removeRouteNode(script, ROUTE, 0);
    expect(removed.refused).toBeNull();
    expect(routeOf(removed.script, ROUTE).nodes).toEqual([MIDDLE, EAST]);
    expect(removed.step.key).toBe('rules.steps.routeNodeRemoved');
    const refused = removeRouteNode(removed.script, ROUTE, 0);
    expect(refused.refused).toBe('routeShort');
    expect(refused.script).toBe(removed.script);
  });

  it('turns a route round, its last node first', () => {
    const reversed = reverseRoute(routed(), ROUTE);
    expect(routeOf(reversed.script, ROUTE).nodes).toEqual([EAST, MIDDLE, WEST]);
    expect(reversed.step.key).toBe('rules.steps.routeReversed');
  });

  it('throws for a route the script lacks, a node the route lacks and a node between nodes', () => {
    const script = routed();
    expect(() => routeOf(script, 'rt9')).toThrow('no route rt9');
    expect(() => moveRouteNode(script, ROUTE, 3, WEST)).toThrow(RangeError);
    expect(() => addRouteNode(script, ROUTE, 4, WEST)).toThrow(RangeError);
    expect(() => removeRouteNode(script, ROUTE, 3)).toThrow(RangeError);
    expect(() => setRouteNodes(script, ROUTE, [WEST, { hx: 1.5, hy: 2 }])).toThrow(RangeError);
  });
});
