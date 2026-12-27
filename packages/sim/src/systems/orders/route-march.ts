import type { MapNode, RouteEnd } from '@open-northland/data';
import {
  AttackOrder,
  DeferredOrder,
  Engagement,
  Fleeing,
  MealBreak,
  OrderQueue,
  Owner,
  PlayerOrder,
  Position,
  type RouteLegs,
  RouteMarch,
  type RouteMarchState,
  RouteWalked,
  Settler,
} from '../../components/index.js';
import type { DeepReadonly, Entity, World } from '../../ecs/world.js';
import { hexDistance } from '../../nav/halfcell.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { System, SystemContext } from '../context.js';
import { isBattleFighter } from '../readviews/index.js';
import { entityNode } from '../spatial/nodes.js';
import { atomicBlocksOrder } from './guards.js';
import { breaksForMeal, startMealBreak } from './meal-break.js';
import { sendUnit } from './movement.js';

/** How near a point of its route a marching unit counts as past it, in map points, so a band turns
 *  towards the next point without closing into a pile on this one, and a vehicle without driving onto it.
 *  Authored. */
export const ROUTE_POINT_REACH = 6;

/** A march as a line orders it: the points in walking order, what to do at the last, whether he only
 *  walks, and the man's own place there. */
export interface RouteOrder {
  readonly points: readonly MapNode[];
  readonly atEnd: RouteEnd;
  readonly peaceful: boolean;
  readonly stand?: MapNode | undefined;
  /** The point he sets out for; the first by default. */
  readonly next?: number;
}

/** Whether two routes lead through the same points in the same order. */
export function sameRoute(a: readonly MapNode[], b: readonly MapNode[]): boolean {
  return a.length === b.length && a.every((point, at) => point.hx === b[at]?.hx && point.hy === b[at]?.hy);
}

/**
 * Put `e` on a march. The stamp is all it does: {@link routeMarchSystem} orders the first leg on its
 * pass of the same tick, and the walk he was on goes, so that leg is not taken for it; so does an
 * attack or a parked order he held, which the march would wait behind.
 */
export function startRouteMarch(world: World, e: Entity, order: RouteOrder): void {
  world.remove(e, PlayerOrder);
  world.remove(e, AttackOrder);
  world.remove(e, DeferredOrder);
  world.remove(e, RouteWalked);
  world.add(e, RouteMarch, {
    points: order.points.map(({ hx, hy }) => ({ hx, hy })),
    next: order.next ?? 0,
    step: 1,
    atEnd: order.atEnd,
    peaceful: order.peaceful,
    ...(order.stand === undefined ? {} : { stand: { hx: order.stand.hx, hy: order.stand.hy } }),
    from: null,
    blocked: false,
    skipped: 0,
  });
}

type Legs = DeepReadonly<RouteLegs>;
type March = DeepReadonly<RouteMarchState>;

/** Whether `march` heads down its last leg: the one a march that stays ends on. */
function onLastLeg(march: Legs): boolean {
  return march.atEnd === 'stay' && march.next === march.points.length - 1;
}

/** The point the leg under way leads to. */
export function legPoint(march: Legs): MapNode {
  const point = march.points[march.next];
  // The march holds at least two points and `next` stays among them.
  if (point === undefined) throw new RangeError('route march: no point to go to');
  return point;
}

/** Where the leg under way leads: the point, or on the last leg the man's own place there. */
function legGoal(march: March): MapNode {
  const point = legPoint(march);
  return onLastLeg(march) ? (march.stand ?? point) : point;
}

/** Whether `node` lies within {@link ROUTE_POINT_REACH} of `point`. */
export function withinRouteReach(terrain: TerrainGraph, node: NodeId, point: MapNode): boolean {
  return hexDistance({ hx: terrain.xOf(node), hy: terrain.yOf(node) }, point) <= ROUTE_POINT_REACH;
}

/**
 * Whether a unit whose leg is under way at `here` turns to the next point: once within
 * {@link ROUTE_POINT_REACH} of this one, but never on the last leg of a march that stays, which goes out
 * to its end, nor on a leg ordered from within that reach, or points close together would turn it every
 * tick.
 */
export function turnsOnTheWay(terrain: TerrainGraph, march: Legs, here: NodeId): boolean {
  if (onLastLeg(march)) return false;
  const point = legPoint(march);
  if (!withinRouteReach(terrain, here, point)) return false;
  return march.from === null || !withinRouteReach(terrain, march.from, point);
}

/** Whether a unit free of its leg at `here` gave that leg up: it found no way, or left the unit on the
 *  node it was ordered from. */
export function gaveUpLeg(march: Legs, here: NodeId): boolean {
  return march.blocked || march.from === here;
}

/** Whether giving up the leg under way leaves no point of the route that could be reached: every one in
 *  a row gave no way. */
export function noPointReachable(march: Legs): boolean {
  return march.skipped + 1 >= march.points.length;
}

/** The march after the point it heads for, or null once a march that stays has gone its last leg. */
export function afterPoint(march: Legs): Pick<Legs, 'next' | 'step'> | null {
  const last = march.points.length - 1;
  const ahead = march.next + march.step;
  if (ahead >= 0 && ahead <= last) return { next: ahead, step: march.step };
  if (march.atEnd === 'stay') return null;
  if (march.atEnd === 'loop') return { next: 0, step: 1 };
  const back = march.step === 1 ? -1 : 1;
  return { next: march.next + back, step: back };
}

/**
 * Walk each marching settler from point to point. A man walking a leg turns to the next point once he
 * comes within {@link ROUTE_POINT_REACH} of this one; the last leg of a march that stays is walked out to
 * his own place, and so is a leg that set out within that reach of its point. A man free without a walk, after a fight, a need or a leg that ended, is ordered on:
 * past the point when he stands within that reach of it, or its leg found no way or never got under
 * way, and to the same point otherwise. A march all of whose points in a row gave no way ends where he
 * stands, and an order queued behind a leg ends the march. A fighter marches on an attack-move, so he
 * fights what he meets and walks on after, unless the march is peaceful; a civilian walks. On a march
 * without an end a hungry man walks his leg out and eats before the next.
 *
 * Runs after the player-order system retires an arrived or failed walk and before the planner could
 * re-task the man, so one leg ends and the next starts on the same tick.
 */
export const routeMarchSystem: System = (world, ctx) => {
  const terrain = ctx.terrain;
  if (terrain === undefined) return; // mapless: no walk is orderable
  for (const e of world.canonicalQuery(Settler, RouteMarch)) {
    if (!world.has(e, Owner) || !world.has(e, Position)) {
      world.remove(e, RouteMarch); // unowned, or aboard a vehicle that carries him off the route
      continue;
    }
    if (world.has(e, OrderQueue)) {
      world.remove(e, RouteMarch); // an order queued behind the leg ends the march, and runs after it
      continue;
    }
    if (world.has(e, MealBreak) || world.has(e, Engagement) || world.has(e, Fleeing)) continue;
    if (world.has(e, AttackOrder) || world.has(e, DeferredOrder)) continue;
    const march = world.get(e, RouteMarch);
    const here = entityNode(world, terrain, e);
    if (world.has(e, PlayerOrder)) {
      // The leg is under way. The leg of a hungry man is walked out too: he eats where it ends.
      const turns =
        turnsOnTheWay(terrain, march, here) &&
        !atomicBlocksOrder(world, ctx, e) &&
        !(march.atEnd !== 'stay' && breaksForMeal(world, ctx, e));
      if (turns) passPoint(world, ctx, e, { ...march, skipped: 0 }, here);
      continue;
    }
    if (atomicBlocksOrder(world, ctx, e)) continue; // a leg ordered now would park and lose the march
    const there = withinRouteReach(terrain, here, legGoal(march));
    if (!there && !gaveUpLeg(march, here)) {
      orderLeg(world, ctx, e, march, here); // the first leg, or back onto the one he was taken off
      continue;
    }
    if (!there && noPointReachable(march)) {
      world.remove(e, RouteMarch); // no point of the route can be walked to from here
      continue;
    }
    if (march.atEnd !== 'stay' && breaksForMeal(world, ctx, e)) {
      startMealBreak(world, e);
      continue;
    }
    passPoint(world, ctx, e, { ...march, skipped: there ? 0 : march.skipped + 1 }, here);
  }
};

/** Go on from the point `march` walked to: order the leg to the next, or end a march that stays. */
function passPoint(world: World, ctx: SystemContext, e: Entity, march: March, here: NodeId): void {
  const ahead = afterPoint(march);
  if (ahead === null) {
    const stand = legGoal(march);
    world.remove(e, RouteMarch);
    world.add(e, RouteWalked, {
      points: march.points.map(({ hx, hy }) => ({ hx, hy })),
      stand: { hx: stand.hx, hy: stand.hy },
    });
    return;
  }
  orderLeg(world, ctx, e, { ...march, ...ahead }, here);
}

/** Order the walk to the point `march` names and keep the march, which the walk order drops as it
 *  drops every standing order. A refused walk counts as one that found no way. */
function orderLeg(world: World, ctx: SystemContext, e: Entity, march: March, here: NodeId): void {
  const goal = legGoal(march);
  const attackMove = !march.peaceful && isBattleFighter(world, ctx.content, e);
  const taken = sendUnit(world, ctx, e, goal.hx, goal.hy, { attackMove });
  world.add(e, RouteMarch, {
    points: march.points.map(({ hx, hy }) => ({ hx, hy })),
    next: march.next,
    step: march.step,
    atEnd: march.atEnd,
    peaceful: march.peaceful,
    ...(march.stand === undefined ? {} : { stand: { hx: march.stand.hx, hy: march.stand.hy } }),
    from: here,
    blocked: !taken,
    skipped: march.skipped,
  });
}
