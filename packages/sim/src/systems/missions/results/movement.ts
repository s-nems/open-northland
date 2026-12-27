import { MISSION_TELEPORT_HUMANS } from '@open-northland/data';
import { Position, Resting, VehicleRouteDriven, VehicleRouteMarch } from '../../../components/index.js';
import type { Entity } from '../../../ecs/world.js';
import { type HalfCellNode, hexagonRing, hexDistance, nodeOfPosition } from '../../../nav/halfcell.js';
import { dynamicBlockOverlay } from '../../footprint/index.js';
import { isTravelling } from '../../movement/nav-state.js';
import { sendUnit } from '../../orders/movement.js';
import { sameRoute } from '../../orders/route-march.js';
import { teleportCrowd } from '../../orders/teleport.js';
import { dockVehicle } from '../../vehicles/dock.js';
import { moveVehicle } from '../../vehicles/movement.js';
import { startVehicleRouteMarch } from '../../vehicles/route-march.js';
import { holdGroupPlaces, leashGroup } from '../../wildlife/scripted-range.js';
import type { MissionPass } from '../pass.js';
import type { MissionResultOp } from '../script.js';
import {
  everyPerson,
  missionAnimals,
  missionHumans,
  missionVehicles,
  ownedBy,
  withinRange,
} from '../targets.js';
import { teleportVehiclesInArea } from './vehicles.js';

/** Whether the map has ground at `point`. A teleport writes a position outright, so a line naming a
 *  spot off the lattice would strand its group there; a walk order needs no such guard, since it
 *  clamps its goal into bounds. */
function landable(pass: MissionPass, point: HalfCellNode): boolean {
  return pass.ctx.terrain?.inBounds(point.hx, point.hy) ?? false;
}

/** Order every vehicle with the id to drive to the point: the seat's goto, which snaps the point to
 *  the vehicle's continent within its snap radius and refuses like a player's click would. */
export function sendScriptedVehicles(pass: MissionPass, id: number, point: HalfCellNode): void {
  const { world, ctx } = pass;
  for (const vehicle of missionVehicles(world, id)) {
    moveVehicle(world, ctx, { kind: 'moveVehicle', vehicle, x: point.hx, y: point.hy });
  }
}

/**
 * Send every vehicle with the id along the line's route, as {@link sendScriptedVehicles} sends one to a
 * point: each drives on its own from the route's first point ({@link startVehicleRouteMarch}). A vehicle
 * already on this march keeps its place on it, and one that drove a route that stays to its end is left
 * there, so a repeating line, or one that sends a group a new vehicle joined, moves only those it adds. A
 * vehicle aboard a ship is not sent.
 */
export function sendScriptedVehiclesAlongRoute(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'SendVehicleAlongRoute' }>,
): void {
  const { world } = pass;
  const points = op.reverse ? [...op.points].reverse() : op.points;
  const onRoute = (e: Entity): boolean => {
    const march = world.tryGet(e, VehicleRouteMarch);
    if (march !== undefined)
      return march.atEnd === op.atEnd && march.peaceful === op.peaceful && sameRoute(march.points, points);
    const driven = world.tryGet(e, VehicleRouteDriven);
    return op.atEnd === 'stay' && driven !== undefined && sameRoute(driven.points, points);
  };
  for (const vehicle of missionVehicles(world, op.vehicleId)) {
    if (!world.has(vehicle, Position) || onRoute(vehicle)) continue;
    startVehicleRouteMarch(world, vehicle, points, op);
  }
}

/** Send every wild animal with the id into the line's circle and keep it there, as {@link leashGroup} does. */
export function sendScriptedAnimals(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'SendAnimals' }>,
): void {
  const terrain = pass.ctx.terrain;
  if (terrain === undefined) return;
  leashGroup(pass.world, pass.ctx, terrain, missionAnimals(pass.world, op.objectId), op.point, op.range);
}

/** Make every wild animal with the id hold its place, or let it roam again, as {@link holdGroupPlaces} does. */
export function holdScriptedAnimals(pass: MissionPass, id: number, on: boolean): void {
  holdGroupPlaces(pass.world, pass.ctx, missionAnimals(pass.world, id), on);
}

/** Original behavior: a blocked script dock point first snaps to an open point on the same
 *  terrain component within nine hexagon rings; the normal dock order then finds its sea position.
 *  The search boundary is not yet checked against the running original. */
export function dockScriptedVehicles(pass: MissionPass, id: number, point: HalfCellNode): void {
  const { world, ctx } = pass;
  const terrain = ctx.terrain;
  if (terrain === undefined || !terrain.inBounds(point.hx, point.hy)) return;
  const component = terrain.componentOf(terrain.nodeAt(point.hx, point.hy));
  const blocked = dynamicBlockOverlay(world, ctx, terrain);
  let target: HalfCellNode | null = null;
  for (let radius = 0; radius <= 9 && target === null; radius++) {
    for (const { point: candidate } of hexagonRing(point, radius)) {
      if (!terrain.inBounds(candidate.hx, candidate.hy)) continue;
      const node = terrain.nodeAt(candidate.hx, candidate.hy);
      if (component < 0 || terrain.componentOf(node) !== component || blocked.has(node)) continue;
      target = candidate;
      break;
    }
  }
  // No valid snap leaves the authored point for the ordinary dock order to judge.
  // This failure fallback remains unconfirmed against the original.
  target ??= point;
  for (const vehicle of missionVehicles(world, id)) {
    dockVehicle(world, ctx, { kind: 'dockVehicle', vehicle, x: target.hx, y: target.hy });
  }
}

/** Teleport up to {@link MISSION_TELEPORT_HUMANS} humans with the id to the point and let them settle
 *  there. */
export function teleportScriptedHumans(pass: MissionPass, id: number, point: HalfCellNode): void {
  if (!landable(pass, point)) return;
  teleportCrowd(pass.world, pass.ctx, missionHumans(pass.world, id).slice(0, MISSION_TELEPORT_HUMANS), point);
}

/**
 * Teleport up to {@link MISSION_TELEPORT_HUMANS} of the player's free humans, and its vehicles standing in
 * the area, from around one point to another. The line is inert unless the destination lies farther
 * than `range` from the source, which is what keeps a repeating mission from shuffling the same crowd
 * on the spot (reading).
 */
export function moveUnitsInArea(
  pass: MissionPass,
  op: Extract<MissionResultOp, { opcode: 'MoveUnitsInArea' }>,
): void {
  // The only line in the table that spells a point with the generic index and extra kinds.
  const destination = { hx: op.index, hy: op.extra };
  if (hexDistance(op.point, destination) <= op.range || !landable(pass, destination)) return;
  const { world } = pass;
  // A human a vehicle carries has no position and is never seen here, as the original skips it;
  // standing inside a building is treated the same way.
  const crowd = [...everyPerson(world)]
    .filter(
      (e) =>
        !world.has(e, Resting) && ownedBy(world, e, op.player) && withinRange(world, e, op.point, op.range),
    )
    .sort((a, b) => a - b);
  teleportCrowd(world, pass.ctx, crowd.slice(0, MISSION_TELEPORT_HUMANS), destination);
  teleportVehiclesInArea(pass, op.player, op.point, op.range, destination);
}

/**
 * Stop every walking human of the player where it stands. The order it takes is a walk to its own
 * node, which arrives at once and drops the work, route and fight it was running. Approximation: the
 * original also re-aims the unit's work target, a binding this planner re-derives every tick anyway.
 */
export function stopPlayerHumans(pass: MissionPass, player: number): void {
  const { world } = pass;
  for (const e of [...everyPerson(world)]) {
    const at = world.tryGet(e, Position);
    if (at === undefined || !ownedBy(world, e, player) || !isTravelling(world, e)) continue;
    const here = nodeOfPosition(at.x, at.y);
    sendUnit(world, pass.ctx, e, here.hx, here.hy);
  }
}
