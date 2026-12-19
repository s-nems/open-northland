import type { MapNode, RouteEnd } from '@open-northland/data';
import {
  type RouteLegs,
  supersedeVehicleOrders,
  Vehicle,
  VehicleDrive,
  VehicleOrderQueue,
  VehicleRouteDriven,
  VehicleRouteMarch,
  vehicleCommander,
} from '../../components/index.js';
import type { DeepReadonly, Entity, World } from '../../ecs/world.js';
import type { NodeId } from '../../nav/terrain/index.js';
import type { System, SystemContext } from '../context.js';
import { vehicleAnchor } from '../footprint/index.js';
import {
  afterPoint,
  gaveUpLeg,
  legPoint,
  noPointReachable,
  turnsOnTheWay,
  withinRouteReach,
} from '../orders/route-march.js';
import { pinnedTraderAshore } from './crew.js';
import { moveVehicle } from './movement.js';

type Legs = DeepReadonly<RouteLegs>;

/** Put `vehicle` on a march along `points`, in place of every standing order it held; the march system
 *  orders the first leg on its pass of the same tick. */
export function startVehicleRouteMarch(
  world: World,
  vehicle: Entity,
  points: readonly MapNode[],
  { atEnd, peaceful }: { readonly atEnd: RouteEnd; readonly peaceful: boolean },
): void {
  supersedeVehicleOrders(world, vehicle);
  world.add(vehicle, VehicleRouteMarch, {
    points: points.map(({ hx, hy }) => ({ hx, hy })),
    next: 0,
    step: 1,
    atEnd,
    peaceful,
    from: null,
    blocked: false,
    skipped: 0,
  });
}

/**
 * Drive each marching vehicle from point to point, each leg its own goto. Under way (a drive, a goto held
 * for its crew, an attack-move) it turns on as {@link turnsOnTheWay} says; a fight is waited out; free
 * again it goes past the point or back onto the same leg. A vehicle aboard a ship or nobody commands, or
 * an order queued behind the leg, ends the march. The first leg is ordered regardless, so a vehicle nobody
 * commands shows the goto's refusal once.
 */
export const vehicleRouteMarchSystem: System = (world, ctx) => {
  const terrain = ctx.terrain;
  if (terrain === undefined) return; // mapless: no goto is orderable
  for (const e of world.canonicalQuery(Vehicle, VehicleRouteMarch)) {
    const anchor = vehicleAnchor(world, e);
    if (anchor === null) {
      world.remove(e, VehicleRouteMarch); // aboard a ship, off the map
      continue;
    }
    const march = world.get(e, VehicleRouteMarch);
    const here = terrain.nodeAtClamped(anchor.hx, anchor.hy);
    if (march.from === null) {
      orderLeg(world, ctx, e, march, here);
      continue;
    }
    if (!commanded(world, ctx, e) || world.has(e, VehicleOrderQueue)) {
      world.remove(e, VehicleRouteMarch); // a queued order runs after the leg under way
      continue;
    }
    const state = world.get(e, Vehicle);
    if (state.attack !== null || state.attackClipStart !== null) continue; // fighting
    if (world.has(e, VehicleDrive) || state.heldGoal !== null || state.march !== null) {
      if (turnsOnTheWay(terrain, march, here)) passPoint(world, ctx, e, { ...march, skipped: 0 }, here);
      continue;
    }
    const there = withinRouteReach(terrain, here, legPoint(march));
    if (!there && !gaveUpLeg(march, here)) {
      orderLeg(world, ctx, e, march, here); // back onto the leg something took it off
      continue;
    }
    if (!there && noPointReachable(march)) {
      world.remove(e, VehicleRouteMarch);
      continue;
    }
    passPoint(world, ctx, e, { ...march, skipped: there ? 0 : march.skipped + 1 }, here);
  }
};

/** Whether someone commands `e` as its goto asks: a seated commander, or a pinned trader ashore. */
function commanded(world: World, ctx: SystemContext, e: Entity): boolean {
  return vehicleCommander(world.get(e, Vehicle)) !== null || pinnedTraderAshore(world, ctx, e) !== null;
}

/** Go on from the point `march` heads for: order the leg to the next, or end a march that stays. */
function passPoint(world: World, ctx: SystemContext, e: Entity, march: Legs, here: NodeId): void {
  const ahead = afterPoint(march);
  if (ahead === null) {
    world.remove(e, VehicleRouteMarch);
    world.add(e, VehicleRouteDriven, { points: march.points.map(({ hx, hy }) => ({ hx, hy })) });
    return;
  }
  orderLeg(world, ctx, e, { ...march, ...ahead }, here);
}

/**
 * Order the goto to the point `march` heads for and keep the march, which the goto drops with every
 * standing order. The goto marches a siege vehicle on an attack-move, unless the march is peaceful, and
 * drives any other. A refused goto counts as a leg that found no way, and after the first leg it is
 * refused without its note.
 */
function orderLeg(world: World, ctx: SystemContext, e: Entity, march: Legs, here: NodeId): void {
  const point = legPoint(march);
  const attackMove = !march.peaceful;
  const command = { kind: 'moveVehicle', vehicle: e, x: point.hx, y: point.hy, attackMove } as const;
  // Only the first leg says why it is refused: a march round a point no way leads to would say so on
  // every lap.
  const taken = moveVehicle(world, ctx, command, undefined, undefined, march.from !== null);
  world.add(e, VehicleRouteMarch, {
    points: march.points.map(({ hx, hy }) => ({ hx, hy })),
    next: march.next,
    step: march.step,
    atEnd: march.atEnd,
    peaceful: march.peaceful,
    from: here,
    blocked: !taken,
    skipped: march.skipped,
  });
}
