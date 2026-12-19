import {
  carriedVehicles,
  FatalBlow,
  type GoodsLine,
  Owner,
  Vehicle,
  VehicleStock,
  vehiclePassengers,
  vehicleStockEntries,
} from '../../components/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { Entity, World } from '../../ecs/world.js';
import { type HalfCellNode, positionOfNode } from '../../nav/halfcell.js';
import type { SystemContext } from '../context.js';
import { type SpilledStock, scatterSpilledStock } from '../economy/goods-spill.js';
import { vehicleAnchor, vehicleFootprintNodes } from '../footprint/index.js';
import { reap } from '../lifecycle/death.js';
import { isShipVehicle } from '../readviews/vehicles.js';
import type { DeathCircumstances } from '../statistics/casualties.js';
import {
  isShipAtSea,
  landingOf,
  landPassenger,
  releaseCarried,
  releaseRider,
  setDownCarried,
} from './crew.js';
import { dropHauler } from './hauling-cart.js';
import { vehicleIndex } from './registry.js';

/** The last hexagon ring a wrecked cart's or catapult's cargo scatters onto (original behavior). */
export const VEHICLE_CARGO_SPILL_RADIUS = 9;

/** The share of footprint nodes a wreck marks with ruins, in percent (original behavior). */
export const VEHICLE_RUIN_PERCENT = 51;
const PERCENT = 100;

/** How the crew aboard dies with no landing: drowned by a ship at sea, or by the blow that wrecked the
 *  vehicle under it, a kill of `wrecker`; neither when no blow took the vehicle. */
interface CrewEnd {
  readonly sinking?: NonNullable<DeathCircumstances['sinking']>;
  readonly wrecker?: number;
}

/** Why a vehicle leaves the map: its pool ran out, its seat died, or a script took it away. */
export type VehicleRemovalCause = 'destroyed' | 'defeated' | 'script';

/**
 * Take a vehicle off the map (docs/formats/VEHICLES.md "Ships and docking"). Riders and carried vehicles
 * still on the map are merely detached where they stand. With the door on land, the riders aboard step
 * onto it and a carried vehicle aboard is set down there; with the door at sea, or none, the crew aboard
 * dies and a carried vehicle aboard goes with it: drowned when a ship at sea takes it down, else killed by
 * the blow that wrecked the vehicle, if one did.
 * Deviation (owner's choice): the original also frees every rider and carried vehicle still on the map
 * when the door is not on land. A wrecked cart or catapult draws ruins on {@link VEHICLE_RUIN_PERCENT} of
 * its footprint through the seeded RNG, and one destroyed in play also heaps its cargo around it; a
 * script removal leaves neither and draws nothing, and a ship leaves nothing. The event goes out before
 * the destroy so the owner and position are still readable.
 */
export function removeVehicle(world: World, ctx: SystemContext, e: Entity, cause: VehicleRemovalCause): void {
  takeOffMap(world, ctx, e, cause, undefined);
}

/** {@link removeVehicle}; `carrierEnd` is the end of the vehicle that takes a carried one with it. */
function takeOffMap(
  world: World,
  ctx: SystemContext,
  e: Entity,
  cause: VehicleRemovalCause,
  carrierEnd: CrewEnd | undefined,
): void {
  const vehicle = world.tryGet(e, Vehicle);
  if (vehicle === undefined) return;
  const type = contentIndex(ctx.content).vehicles.get(vehicle.vehicleType);
  const anchor = vehicleAnchor(world, e);
  const door = landingOf(world, ctx, e);
  const landing = door !== null && isLand(ctx, door) ? door : null;
  const end = carrierEnd ?? crewEndOf(world, ctx, e);

  for (const seat of carriedVehicles(vehicle)) {
    if (!world.isAlive(seat.entity)) continue;
    if (seat.inside && landing === null) takeOffMap(world, ctx, seat.entity, cause, end);
    else {
      if (seat.inside && landing !== null) setDownCarried(world, ctx, seat.entity, landing);
      releaseCarried(world, e, seat.entity);
    }
  }
  for (const seat of vehiclePassengers(vehicle)) {
    if (!world.isAlive(seat.entity)) continue;
    if (seat.inside && landing === null) {
      // The wrecking blow is the rider's own death blow, unless one already emptied his pool this tick.
      if (end.wrecker !== undefined && !world.has(seat.entity, FatalBlow))
        world.add(seat.entity, FatalBlow, { player: end.wrecker });
      reap(world, ctx, seat.entity, end.sinking);
    } else {
      if (seat.inside && landing !== null) landPassenger(world, ctx, seat.entity, landing);
      releaseRider(world, seat.entity, e);
    }
  }
  if (vehicle.carrier !== null) releaseCarried(world, vehicle.carrier, e);
  dropHauler(world, e);

  const wrecks = cause !== 'script' && type !== undefined && !isShipVehicle(type);
  const spill = wrecks && cause === 'destroyed' ? cargoSpillOf(world, e, anchor) : null;
  const ruins = wrecks && ctx.terrain !== undefined ? drawRuins(world, ctx, e) : [];
  const player = world.tryGet(e, Owner)?.player ?? null;
  ctx.events.emit({
    kind: 'vehicleDestroyed',
    entity: e,
    player,
    vehicleType: vehicle.vehicleType,
    tribe: vehicle.tribe,
    cause,
    ...(anchor !== null ? { at: anchor } : {}),
    ruins,
  });
  world.destroy(e);
  scatterSpilledStock(world, ctx, spill);
}

function crewEndOf(world: World, ctx: SystemContext, e: Entity): CrewEnd {
  const wrecker = world.tryGet(e, FatalBlow)?.player;
  if (isAtSea(world, ctx, e)) return { sinking: { sunkBy: wrecker } };
  return wrecker === undefined ? {} : { wrecker };
}

/** Whether `e` is a ship at sea, or rides inside a vehicle that is. */
function isAtSea(world: World, ctx: SystemContext, e: Entity): boolean {
  const vehicle = world.tryGet(e, Vehicle);
  if (vehicle === undefined) return false;
  if (vehicle.carrier !== null && vehicleAnchor(world, e) === null)
    return isAtSea(world, ctx, vehicle.carrier);
  return isShipAtSea(ctx, vehicle);
}

/** Remove every vehicle `player` owns, in ascending entity order. The list is copied because every
 *  removal rebuilds the index it came from. */
export function removeVehiclesOf(
  world: World,
  ctx: SystemContext,
  player: number,
  cause: VehicleRemovalCause,
): void {
  for (const e of [...vehicleIndex(world).ownedBy(player)]) {
    if (world.isAlive(e)) removeVehicle(world, ctx, e, cause);
  }
}

/** Whether a settler can stand at `point`: on the map and walkable, which excludes open water. */
export function isLand(ctx: SystemContext, point: HalfCellNode): boolean {
  const terrain = ctx.terrain;
  if (terrain === undefined) return true; // a mapless sim has no sea to drown in
  return terrain.inBounds(point.hx, point.hy) && terrain.isWalkable(terrain.nodeAt(point.hx, point.hy));
}

function cargoSpillOf(world: World, e: Entity, anchor: HalfCellNode | null): SpilledStock | null {
  const stock = world.tryGet(e, VehicleStock);
  if (stock === undefined || anchor === null) return null;
  const goods: GoodsLine[] = [];
  for (const [goodType, line] of vehicleStockEntries(stock)) {
    if (line.current > 0) goods.push({ goodType, amount: line.current });
  }
  if (goods.length === 0) return null;
  const at = positionOfNode(anchor.hx, anchor.hy);
  return { x: at.x, y: at.y, goods, maxRadius: VEHICLE_CARGO_SPILL_RADIUS };
}

/** One RNG draw per footprint node in ring order, so the wreck pattern replays with the seed. */
function drawRuins(world: World, ctx: SystemContext, e: Entity): HalfCellNode[] {
  const terrain = ctx.terrain;
  if (terrain === undefined) return [];
  const ruins: HalfCellNode[] = [];
  for (const node of vehicleFootprintNodes(world, ctx.content, terrain, e)) {
    if (ctx.rng.int(PERCENT) < VEHICLE_RUIN_PERCENT) {
      const { x, y } = terrain.coordsOf(node);
      ruins.push({ hx: x, hy: y });
    }
  }
  return ruins;
}
