import { MISSION_REMOVED_VEHICLES, MISSION_TELEPORT_VEHICLES } from '@open-northland/data';
import {
  isValidPlayer,
  ownerOf,
  Position,
  Rider,
  restampMissionId,
  stampOwner,
  supersedeVehicleOrders,
  Vehicle,
} from '../../../components/index.js';
import { contentIndex } from '../../../core/content-index.js';
import type { Entity, World } from '../../../ecs/world.js';
import { type HalfCellNode, positionOfNode } from '../../../nav/halfcell.js';
import type { SystemContext } from '../../context.js';
import { vehicleAnchor, vehicleDoorNode, vehicleStandNode } from '../../footprint/index.js';
import { removeSettlerSilently } from '../../lifecycle/death.js';
import { resizeUnitPoolForOwner } from '../../match/strength-rules.js';
import { clearNavState } from '../../movement/nav-state.js';
import { personJobOf } from '../../readviews/people/stage.js';
import { spawnSettler } from '../../spawn/index.js';
import { createVehicle } from '../../vehicles/create.js';
import {
  attachToVehicle,
  boardRider,
  detachFromVehicle,
  landingOf,
  passengerJobAllowed,
} from '../../vehicles/crew.js';
import { vehicleSpawnAnchor } from '../../vehicles/evict.js';
import { dropHeldGoal, endDrive, endMarch, moveVehicle } from '../../vehicles/movement.js';
import { vehicleIndex } from '../../vehicles/registry.js';
import { removeVehicle } from '../../vehicles/remove.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import { missionHumans, missionVehicles, withinRange } from '../targets.js';
import { type Handed, withOwners } from './seat-tribes.js';

// The vehicle results of docs/formats/VEHICLES.md "Map scripts": every one goes through the seams a
// seat command or a map load takes, so a scripted vehicle and a placed one are the same entity.

/**
 * `SetVehicle`: a vehicle of the type at the point for the player and tribe, with the id; a point a
 * house or a doorway covers gives way to the nearest clear landing. With the
 * captain flag the line also spawns the type's `logiccommander` trade at the door, attaches and boards
 * it, and takes the human back when either step is refused; the commander carries the vehicle's id and
 * no behaviour. A type authoring no commander spawns bare.
 */
export function spawnScriptedVehicle(
  pass: MissionPass,
  mission: number,
  op: Extract<MissionResultOp, { opcode: 'SetVehicle' }>,
): void {
  const { world, ctx } = pass;
  const terrain = ctx.terrain;
  const type = contentIndex(ctx.content).vehicles.get(op.vehicleType);
  if (type === undefined || terrain === undefined || !terrain.inBounds(op.point.hx, op.point.hy)) {
    pass.reportFailed(mission, op.opcode);
    return;
  }
  const at = vehicleSpawnAnchor(world, ctx, type, op.point);
  const vehicle = createVehicle(world, ctx, {
    vehicleType: op.vehicleType,
    x: at.hx,
    y: at.hy,
    tribe: op.tribe,
    owner: op.player,
    missionId: op.vehicleId,
  });
  if (vehicle === null || !op.withCaptain) return;
  const door = vehicleDoorNode(world, ctx, vehicle);
  const jobType = type.commanderJob;
  if (door === null || jobType === undefined || !terrain.inBounds(door.hx, door.hy)) return;
  // The captain is of the vehicle's people: its seat's unless the line names another.
  const captain = spawnSettler(world, ctx, {
    kind: 'spawnSettler',
    jobType,
    tribe: op.tribe,
    membership: op.pinned === true ? 'pinned' : 'seat',
    x: door.hx,
    y: door.hy,
    owner: op.player,
    missionId: op.vehicleId,
  });
  if (captain === null) return; // the trade is not in the content
  if (!attachToVehicle(world, ctx, { kind: 'attachToVehicle', entity: captain, vehicle })) {
    removeSettlerSilently(world, captain);
    return;
  }
  boardRider(world, captain, vehicle);
}

/** `RemoveVehicles`: every vehicle with the id leaves the map the script way, with no wreck and no spill;
 *  a crew steps onto the door where it lies on land. */
export function removeScriptedVehicles(pass: MissionPass, id: number): void {
  for (const e of missionVehicles(pass.world, id)) removeVehicle(pass.world, pass.ctx, e, 'script');
}

/**
 * `RemoveVehiclesWithMissionId`: up to {@link MISSION_REMOVED_VEHICLES} vehicles with the id are removed the
 * same way, and with the flag every seated rider is taken off the board first, aboard or on its way.
 * Open: the original also stages a presentation callback on the two hexagon rings around each vehicle,
 * the same one its teleports stage, which is not identified and not mirrored.
 */
export function removeScriptedVehiclesWithCrews(pass: MissionPass, id: number, crews: boolean): void {
  const { world, ctx } = pass;
  for (const e of missionVehicles(world, id).slice(0, MISSION_REMOVED_VEHICLES)) {
    if (crews) {
      for (const seat of world.get(e, Vehicle).passengers) {
        if (seat !== null && world.isAlive(seat.entity)) removeSettlerSilently(world, seat.entity);
      }
    }
    removeVehicle(world, ctx, e, 'script');
  }
}

/** `ChangeVehiclesPlayerId`: the vehicles with the id change flag; their crews keep their own owner and
 *  their seats (the original touches nobody aboard). */
export function handVehiclesToPlayer(pass: MissionPass, id: number, player: number): readonly Handed[] {
  if (!isValidPlayer(player)) return [];
  const handed = withOwners(pass.world, missionVehicles(pass.world, id));
  for (const { entity, from } of handed) {
    stampOwner(pass.world, entity, player);
    resizeUnitPoolForOwner(pass.world, entity, from);
  }
  return handed;
}

/**
 * `AttachHumanToVehicle`: the first vehicle with the vehicle id takes every human with the human id
 * that the attach gate admits (same owner, an allowed trade, a free
 * slot), each through the seat's attach order; the rest are passed over without a note.
 */
export function attachScriptedHumans(pass: MissionPass, humanId: number, vehicleId: number): void {
  const { world, ctx } = pass;
  const vehicle = missionVehicles(world, vehicleId)[0];
  if (vehicle === undefined) return;
  const state = world.get(vehicle, Vehicle);
  const type = contentIndex(ctx.content).vehicles.get(state.vehicleType);
  if (type === undefined) return;
  const owner = ownerOf(world, vehicle);
  for (const e of missionHumans(world, humanId)) {
    if (ownerOf(world, e) !== owner) continue;
    if (!passengerJobAllowed(type, personJobOf(world, ctx.content, e))) continue;
    if (!world.get(vehicle, Vehicle).passengers.includes(null)) break; // full: nobody else fits
    attachToVehicle(world, ctx, { kind: 'attachToVehicle', entity: e, vehicle });
  }
}

/**
 * `DetachHumanFromVehicle`: every rider with the id takes the seat's detach order. One aboard with no
 * landing yet, its ship or its vehicle's carrier still at sea, holds the order and steps out the
 * moment the ship moors (`riderSystem`). Approximation: the original's line skips a rider aboard a
 * ship that is not moored, so the line is lost and its scripts presumably time it to the crossing;
 * a detach already pending when the original's ship casts off waits until it moors, which is the
 * behaviour mirrored here, since a slower crossing would otherwise leave the crew aboard for good.
 */
export function detachScriptedHumans(pass: MissionPass, humanId: number): void {
  for (const e of missionHumans(pass.world, humanId)) detachScriptedRider(pass, e);
}

/** One rider's share of {@link detachScriptedHumans}. */
export function detachScriptedRider(pass: MissionPass, e: Entity): void {
  const { world, ctx } = pass;
  const rider = world.tryGet(e, Rider);
  if (rider === undefined) return;
  if (!world.has(e, Position) && landingOf(world, ctx, rider.vehicle) === null) {
    if (rider.leaving === null) world.mut(e, Rider).leaving = { to: null };
    return;
  }
  detachFromVehicle(world, ctx, { kind: 'detachFromVehicle', entity: e });
}

/** `ChangeMissionIdOfVehicles`: every vehicle carrying `from` carries `to` instead. */
export function renumberScriptedVehicles(pass: MissionPass, from: number, to: number): void {
  for (const e of missionVehicles(pass.world, from)) restampMissionId(pass.world, e, to);
}

/** `ChangeMissionIdOfVehiclesInRange`: the player's vehicles standing within `range` of the point. */
export function stampVehiclesInRange(
  pass: MissionPass,
  player: number,
  id: number,
  point: HalfCellNode,
  range: number,
): void {
  stampVehicles(pass, player, id, (e) => withinRange(pass.world, e, point, range));
}

/**
 * `ChangeMissionIdOfPlayersVehiclesOnContinent`: the player's vehicles whose standing node shares the
 * point's continent key; a moored ship is judged by its mooring point, the shore its door is on, the way
 * the original reads a moored ship's entry point. A vehicle riding a carrier stands nowhere.
 */
export function stampVehiclesOnContinent(
  pass: MissionPass,
  player: number,
  point: HalfCellNode,
  id: number,
): void {
  const terrain = pass.ctx.terrain;
  if (terrain === undefined || !terrain.inBounds(point.hx, point.hy)) return;
  const continent = terrain.componentOf(terrain.nodeAt(point.hx, point.hy));
  if (continent < 0) return;
  stampVehicles(pass, player, id, (e) => {
    const at = vehicleStandNode(pass.world, e);
    if (at === null || !terrain.inBounds(at.hx, at.hy)) return false;
    return terrain.componentOf(terrain.nodeAt(at.hx, at.hy)) === continent;
  });
}

function stampVehicles(pass: MissionPass, player: number, id: number, keep: (e: Entity) => boolean): void {
  const { world } = pass;
  if (!isValidPlayer(player)) return;
  for (const e of [...vehicleIndex(world).ownedBy(player)]) {
    if (keep(e)) restampMissionId(world, e, id);
  }
}

/** Teleport up to {@link MISSION_TELEPORT_VEHICLES} vehicles onto the destination, even when occupied,
 *  then issue each the normal goto order. Carried vehicles stay attached to their carrier.
 *  Original behavior: stacking precedes the move order; not yet checked in the running original. */
export function teleportVehiclesInArea(
  pass: MissionPass,
  player: number,
  source: HalfCellNode,
  range: number,
  destination: HalfCellNode,
): void {
  const { world, ctx } = pass;
  const terrain = ctx.terrain;
  if (terrain === undefined || !isValidPlayer(player)) return;
  let moved = 0;
  for (const e of [...vehicleIndex(world).ownedBy(player)]) {
    if (moved >= MISSION_TELEPORT_VEHICLES) break;
    // One riding a carrier, or on its way into one, stays with the ship (the original's carrier test).
    if (world.get(e, Vehicle).carrier !== null || vehicleAnchor(world, e) === null) continue;
    if (!withinRange(world, e, source, range)) continue;
    teleportVehicle(world, ctx, e, destination);
    moved++;
  }
}

function teleportVehicle(world: World, ctx: SystemContext, e: Entity, destination: HalfCellNode): void {
  const at = positionOfNode(destination.hx, destination.hy);
  const pos = world.mut(e, Position);
  pos.x = at.x;
  pos.y = at.y;
  endDrive(world, e);
  dropHeldGoal(world, e);
  // A march or a standing order would drive the vehicle straight back from where the script set it.
  endMarch(world, e);
  supersedeVehicleOrders(world, e);
  const live = world.mut(e, Vehicle);
  live.moored = false;
  live.mooring = null;
  live.guard = { ...destination };
  if (live.task !== 'attacks') live.task = 'none';
  // Riders still walking to the old door re-aim at the new one on their next rung; a route they hold
  // points at where the vehicle no longer stands.
  for (const seat of live.passengers) {
    if (seat !== null && !seat.inside && world.isAlive(seat.entity)) clearNavState(world, seat.entity);
  }
  moveVehicle(world, ctx, { kind: 'moveVehicle', vehicle: e, x: destination.hx, y: destination.hy });
}
