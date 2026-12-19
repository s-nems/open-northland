import type { RouteEnd } from '@open-northland/data';
import type { Place, Rule, RuleId, ScriptDocument } from '@open-northland/map-format';
import { firstNode, placeAtStart } from './places.js';

/** A node of the map. */
export interface MoveNode {
  readonly hx: number;
  readonly hy: number;
}

/** Where a movement's start was read from: the members placed on the map, or an earlier line that puts
 *  the group somewhere (it places, gathers, sends or teleports it). */
export type MoveOrigin = 'placed' | 'line';

/**
 * A line of a rule that moves a group or a seat's people over the map, as the map draws it: the nodes
 * it leads through in order, the start first when the script tells where the moved ones stand before
 * it. `walked` tells a march from a jump, and `end` what a route's walkers do at its last node.
 */
export interface ScriptMovement {
  readonly rule: RuleId;
  /** The line's index among its rule's actions. */
  readonly line: number;
  readonly walked: boolean;
  readonly path: readonly MoveNode[];
  /** How the first node of `path` was found; null when the path starts at the line's own first place. */
  readonly origin: MoveOrigin | null;
  readonly end: RouteEnd;
}

type Action = Rule['actions'][number];

const nodeOf = ({ hx, hy }: MoveNode): MoveNode => ({ hx, hy });
const sameNode = (a: MoveNode, b: MoveNode): boolean => a.hx === b.hx && a.hy === b.hy;

/**
 * The movements the rules of `script` order, in document order. Where a group stands before a line is
 * an estimate from the script alone: the place the nearest earlier line in document order put it at,
 * else the middle of its members placed on the map. Rules may run in another order than they are
 * written, so the start is a reading aid, never a promise; a line whose places are unfilled or gone
 * draws nothing.
 */
export function scriptMovements(script: ScriptDocument): ScriptMovement[] {
  const places = new Map<string, Place>(script.places.map((place) => [place.id, place]));
  /** The node a point or an area's centre stands on when the map starts. */
  const spot = (id: string | null): MoveNode | null => {
    const place = id === null ? undefined : places.get(id);
    return place === undefined ? null : firstNode(placeAtStart(place, script.units));
  };
  const placed = new Map<string, MoveNode>();
  const members = new Map<string, MoveNode[]>();
  for (const unit of script.units) {
    if (!('group' in unit) || unit.group === undefined) continue;
    const list = members.get(unit.group) ?? [];
    list.push(unit);
    members.set(unit.group, list);
  }
  for (const [group, list] of members) {
    const mean = (pick: (node: MoveNode) => number): number =>
      Math.round(list.reduce((sum, node) => sum + pick(node), 0) / list.length);
    placed.set(group, { hx: mean((node) => node.hx), hy: mean((node) => node.hy) });
  }
  /** Where the lines read so far left each group. */
  const left = new Map<string, MoveNode>();
  /** The groups a march without an end took: where they stand afterwards, nothing tells. */
  const adrift = new Set<string>();
  const startOf = (group: string): { readonly at: MoveNode; readonly origin: MoveOrigin } | null => {
    if (adrift.has(group)) return null;
    const by = left.get(group);
    if (by !== undefined) return { at: by, origin: 'line' };
    const at = placed.get(group);
    return at === undefined ? null : { at, origin: 'placed' };
  };
  const put = (group: string, at: MoveNode): void => {
    left.set(group, at);
    adrift.delete(group);
  };
  const moves: ScriptMovement[] = [];
  /** A movement of `group` through `through`, led from where the group stands when that is known and
   *  elsewhere than its first node. */
  const moved = (
    rule: RuleId,
    line: number,
    group: string | null,
    through: readonly MoveNode[],
    walked: boolean,
    end: RouteEnd = 'stay',
  ): void => {
    const [first] = through;
    if (first === undefined) return;
    const start = group === null ? null : startOf(group);
    const led = start !== null && !sameNode(start.at, first);
    const path = led ? [start.at, ...through] : through;
    if (path.length >= 2)
      moves.push({ rule, line, walked, path: path.map(nodeOf), origin: led ? start.origin : null, end });
    const last = through[through.length - 1];
    // Only a march that ends tells where its walkers stand afterwards.
    if (group === null || last === undefined) return;
    if (end === 'stay') put(group, last);
    else adrift.add(group);
  };
  const read = (rule: RuleId, index: number, line: Action): void => {
    switch (line.kind) {
      case 'spawnPeople': {
        const at = spot(line.point);
        if (at !== null && line.into !== null && line.into !== undefined) put(line.into, at);
        return;
      }
      case 'groupPeopleInArea': {
        const at = spot(line.area);
        if (at !== null && line.into !== null) put(line.into, at);
        return;
      }
      case 'sendGroup': {
        const to = line.destination === null ? undefined : places.get(line.destination);
        if (to === undefined) return;
        if (to.kind !== 'route') {
          moved(rule, index, line.group, [firstNode(placeAtStart(to, script.units))], true);
          return;
        }
        const nodes = line.fromEnd === true ? [...to.nodes].reverse() : to.nodes;
        moved(rule, index, line.group, nodes, true, line.atEnd ?? 'stay');
        return;
      }
      case 'teleportPeople': {
        const at = spot(line.point);
        if (at !== null) moved(rule, index, line.people, [at], false);
        return;
      }
      case 'dockVehicles': {
        const at = spot(line.point);
        if (at !== null) moved(rule, index, line.vehicles, [at], true);
        return;
      }
      case 'sendAnimals': {
        const at = spot(line.area);
        if (at !== null) moved(rule, index, line.animals, [at], true);
        return;
      }
      case 'teleportSeatFromArea': {
        const from = spot(line.area);
        const to = spot(line.destination);
        if (from !== null && to !== null) moved(rule, index, null, [from, to], false);
        return;
      }
      default:
        return;
    }
  };
  for (const folder of script.folders)
    for (const rule of folder.rules)
      for (const [index, line] of rule.actions.entries()) read(rule.id, index, line);
  return moves;
}
