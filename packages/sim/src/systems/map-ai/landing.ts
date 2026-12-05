import {
  hexDistanceBetween,
  MAP_AI_ANY_VEHICLE,
  MAP_AI_TICKS_PER_SECOND,
  type MapAiTask,
} from '@open-northland/data';
import {
  type MapAiLanding,
  type MapAiSoldierRecord,
  type MapAiTaskRecord,
  Position,
  Rider,
  Vehicle,
  VehicleDrive,
  vehiclePassengers,
} from '../../components/index.js';
import type { PlayerCommand } from '../../core/commands/index.js';
import { contentIndex } from '../../core/content-index.js';
import type { DeepReadonly, Entity, World } from '../../ecs/world.js';
import type { HalfCellNode } from '../../nav/halfcell.js';
import { NO_COMPONENT, type TerrainGraph } from '../../nav/terrain/index.js';
import { anchorNodeOf } from '../ai-shared/node-geometry.js';
import type { SystemContext } from '../context.js';
import { isShipVehicle } from '../readviews/index.js';
import { canAttachToVehicle } from '../vehicles/crew.js';
import { mooringSpotsOf } from '../vehicles/dock.js';
import { crewInside } from '../vehicles/movement.js';
import { vehicleIndex } from '../vehicles/registry.js';

type Landing = Extract<MapAiTask, { kind: 'landing' }>;

/** How near its rally point a man of a landing's band counts as gathered, in map points (authored). */
export const LANDING_GATHER_POINTS = 10;
const SECONDS_PER_MINUTE = 60;
const minutes = (count: number): number => count * SECONDS_PER_MINUTE * MAP_AI_TICKS_PER_SECOND;
/** The most a gathered band waits at the rally point for its stragglers before it boards without them
 *  (authored). */
export const LANDING_GATHER_TICKS = minutes(2);
/** The most a ship waits for its men to walk aboard before it casts off with those inside (authored). */
export const LANDING_BOARD_TICKS = minutes(2);
/** The most a ship takes to moor at its shore before it sets its men down where it lies, or sails back
 *  to the rally point's land (authored). */
export const LANDING_SAIL_TICKS = minutes(5);
/** The most a voyage's ship lies still at sea, every dock refused, before the voyage ends with its men
 *  aboard (authored). */
export const LANDING_AT_SEA_TICKS = minutes(10);

/**
 * One turn of each `landing` task's voyage, and the orders it gives the seat's ships and men:
 *
 * - gathering, while the task holds: once at least `min` (one at the fewest) of its band stand within
 *   {@link LANDING_GATHER_POINTS} of the rally point, every man of it, or the gathered ones
 *   {@link LANDING_GATHER_TICKS} after that many first stood there, the gathered board the seat's ship
 *   moored empty on the rally point's land nearest it (of the task's vehicle type, pinned to no trader),
 *   as many as it seats, the lower id first. A ship docks them at the mooring spot of its water nearest
 *   `landX`, `landY` on that point's land, or with the point off land on any land but the rally point's.
 *   A man the ship would not take aboard stays. A voyage nobody walks aboard ends before it sails.
 *   Without such a ship or spot the band waits.
 * - boarding: once every man is inside, or past {@link LANDING_BOARD_TICKS} with those inside, the ship
 *   sails to its shore.
 * - sailing: moored at its shore, it sets every man ashore, the one at its helm too; past
 *   {@link LANDING_SAIL_TICKS} it sets them down wherever it lies moored, and a ship lying at sea then
 *   docks at the rally point's land instead, at its spot nearest the rally point. A dock refused on the
 *   way is given again each turn. A ship lying still at sea past {@link LANDING_AT_SEA_TICKS} ends the
 *   voyage with the men aboard.
 * - ashore: the band attacks the task's area while the task holds; a man a refused unload left aboard is
 *   set ashore again. A band set down off its shore's land is free once nobody is left aboard.
 *
 * A voyage once boarding goes on to its shore whether its condition holds or not; a band ashore whose
 * condition stops holding, that has nobody left, or that was set down off its shore's land ends the
 * voyage, and the task gathers a band anew.
 * The ship stays where it set its men down. Costs a holding task's listed soldiers, and a ship search
 * over the seat's vehicles and one over the ship's mooring spots when a band gathered.
 */
export function sailLandings(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  seat: number,
  defs: readonly MapAiTask[],
  records: readonly MapAiTaskRecord[],
  soldiers: readonly MapAiSoldierRecord[],
): PlayerCommand[] {
  const commands: PlayerCommand[] = [];
  const held = new Set<Entity>();
  for (const record of records) if (record.landing?.ship != null) held.add(record.landing.ship);
  defs.forEach((def, i) => {
    const record = records[i];
    if (record === undefined || def.kind !== 'landing') return;
    const holds = record.priority !== 0;
    if (record.landing === undefined) {
      if (!holds) return;
      record.landing = {
        phase: 'gathering',
        since: ctx.tick,
        gathered: null,
        ship: null,
        members: [],
        shore: null,
      };
    }
    const voyage = record.landing;
    switch (voyage.phase) {
      case 'gathering': {
        if (!holds) {
          record.landing = undefined;
          return;
        }
        const band = soldiers.flatMap((soldier) => (soldier.task === i ? [soldier.entity] : []));
        commands.push(...gather(world, ctx, terrain, seat, def, voyage, band, held));
        return;
      }
      case 'boarding':
        commands.push(...board(world, ctx.tick, voyage));
        break;
      case 'sailing':
        commands.push(...sail(world, ctx, terrain, def, voyage));
        break;
      case 'ashore':
        voyage.members = voyage.members.filter((e) => world.isAlive(e));
        if (!holds || voyage.members.length === 0 || setDownShort(world, terrain, voyage))
          record.landing = undefined;
        else commands.push(...stillAboard(world, voyage));
        return;
    }
    if (voyage.members.length === 0) record.landing = undefined;
  });
  return commands;
}

/** The men of the seat's voyages boarding or at sea. */
export function voyageMembers(records: readonly MapAiTaskRecord[]): ReadonlySet<Entity> {
  const members = new Set<Entity>();
  for (const { landing } of records) {
    if (landing?.phase === 'boarding' || landing?.phase === 'sailing')
      for (const e of landing.members) members.add(e);
  }
  return members;
}

function gather(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  seat: number,
  def: Landing,
  voyage: MapAiLanding,
  band: readonly Entity[],
  held: Set<Entity>,
): PlayerCommand[] {
  const near = band.filter((e) => {
    const at = anchorNodeOf(world, e);
    return at !== null && hexDistanceBetween(at.hx, at.hy, def.rallyX, def.rallyY) <= LANDING_GATHER_POINTS;
  });
  if (near.length === 0 || near.length < def.min) {
    voyage.gathered = null;
    return [];
  }
  voyage.gathered ??= ctx.tick;
  if (near.length < band.length && ctx.tick - voyage.gathered < LANDING_GATHER_TICKS) return [];
  const ship = freeShip(world, ctx, terrain, seat, def, held);
  if (ship === null) return [];
  const shore = landingShore(world, ctx, terrain, ship, def);
  if (shore === null) return [];
  const state = world.get(ship, Vehicle);
  // A man the attach would refuse, of a trade the ship does not seat among others, stays at the rally point.
  const admitted = near.filter((e) => canAttachToVehicle(world, ctx, e, ship));
  if (admitted.length === 0 || admitted.length < def.min) return [];
  const members = admitted.slice(0, state.passengers.length);
  held.add(ship);
  voyage.phase = 'boarding';
  voyage.since = ctx.tick;
  voyage.ship = ship;
  voyage.members = members;
  voyage.shore = shore;
  return members.map((entity) => ({ kind: 'attachToVehicle', entity, vehicle: ship }));
}

/** The members still aboard the voyage's ship or walking to it. */
function aboard(world: World, voyage: MapAiLanding): Entity[] {
  return voyage.members.filter((e) => world.isAlive(e) && world.tryGet(e, Rider)?.vehicle === voyage.ship);
}

/** The order setting ashore the men a refused unload left aboard the moored ship. */
function stillAboard(world: World, voyage: MapAiLanding): PlayerCommand[] {
  const ship = voyage.ship;
  const lies = ship === null ? null : world.tryGet(ship, Vehicle);
  if (ship === null || lies?.moored !== true || lies.mooring === null) return [];
  if (aboard(world, voyage).length === 0) return [];
  return [{ kind: 'unloadPeople', vehicle: ship, mooring: { x: lies.mooring.hx, y: lies.mooring.hy } }];
}

function board(world: World, tick: number, voyage: MapAiLanding): PlayerCommand[] {
  const state = voyage.ship === null ? undefined : world.tryGet(voyage.ship, Vehicle);
  voyage.members = aboard(world, voyage);
  // Nobody walking aboard, every attach refused or every man fallen, ends the voyage before the ship sails.
  if (state === undefined || voyage.ship === null || voyage.shore === null || voyage.members.length === 0) {
    voyage.members = [];
    return [];
  }
  const commands: PlayerCommand[] = [];
  if (!crewInside(state)) {
    if (tick - voyage.since < LANDING_BOARD_TICKS) return [];
    // Past the wait the ship casts off with the men inside; the rest stay behind.
    const inside = new Set(vehiclePassengers(state).flatMap((seat) => (seat.inside ? [seat.entity] : [])));
    for (const e of voyage.members)
      if (!inside.has(e)) commands.push({ kind: 'detachFromVehicle', entity: e });
    voyage.members = voyage.members.filter((e) => inside.has(e));
    if (voyage.members.length === 0) return commands;
  }
  voyage.phase = 'sailing';
  voyage.since = tick;
  commands.push({ kind: 'dockVehicle', vehicle: voyage.ship, x: voyage.shore.hx, y: voyage.shore.hy });
  return commands;
}

function sail(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  def: Landing,
  voyage: MapAiLanding,
): PlayerCommand[] {
  const ship = voyage.ship;
  const shore = voyage.shore;
  const state = ship === null ? undefined : world.tryGet(ship, Vehicle);
  voyage.members = aboard(world, voyage);
  if (ship === null || shore === null || state === undefined) {
    voyage.members = [];
    return [];
  }
  const atSea = ctx.tick - voyage.since;
  const lies = state.moored ? state.mooring : null;
  const arrived = lies !== null && lies.hx === shore.hx && lies.hy === shore.hy;
  if (arrived || (lies !== null && atSea >= LANDING_SAIL_TICKS)) {
    voyage.phase = 'ashore';
    voyage.since = ctx.tick;
    return [{ kind: 'unloadPeople', vehicle: ship, mooring: { x: lies.hx, y: lies.hy } }];
  }
  // A dock refused on the way, a hull lying across the berth among the causes, is given again.
  if (world.has(ship, VehicleDrive) || state.heldGoal !== null) return [];
  if (atSea >= LANDING_AT_SEA_TICKS) {
    // The men stay aboard; the band is the task's again.
    voyage.members = [];
    return [];
  }
  const home = landOf(terrain, { hx: def.rallyX, hy: def.rallyY });
  const back =
    atSea < LANDING_SAIL_TICKS || home === NO_COMPONENT
      ? null
      : nearestSpot(world, ctx, terrain, ship, (land) => land === home, { hx: def.rallyX, hy: def.rallyY });
  const goal = back ?? shore;
  return [{ kind: 'dockVehicle', vehicle: ship, x: goal.hx, y: goal.hy }];
}

/** Whether the voyage's ship set its band down on a land other than its shore's: moored off its shore's
 *  land with none of the band left aboard. */
function setDownShort(world: World, terrain: TerrainGraph, voyage: MapAiLanding): boolean {
  const lies = voyage.ship === null ? undefined : world.tryGet(voyage.ship, Vehicle);
  const mooring = lies?.moored === true ? lies.mooring : null;
  if (mooring === null || voyage.shore === null) return false;
  return landOf(terrain, mooring) !== landOf(terrain, voyage.shore) && aboard(world, voyage).length === 0;
}

/** The land component of `at`, or {@link NO_COMPONENT} off the map or off walkable ground. */
function landOf(terrain: TerrainGraph, at: DeepReadonly<HalfCellNode>): number {
  if (!terrain.inBounds(at.hx, at.hy)) return NO_COMPONENT;
  const node = terrain.nodeAt(at.hx, at.hy);
  return terrain.isWalkable(node) ? terrain.componentOf(node) : NO_COMPONENT;
}

/** The seat's ship of the task's vehicle type, one that carries people, lying moored and empty on the
 *  rally point's land, pinned to no trader and held by no other voyage, its mooring nearest the rally
 *  point, the lower id on a tie; null for none. */
function freeShip(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  seat: number,
  def: Landing,
  held: ReadonlySet<Entity>,
): Entity | null {
  const home = landOf(terrain, { hx: def.rallyX, hy: def.rallyY });
  if (home === NO_COMPONENT) return null;
  const types = contentIndex(ctx.content).vehicles;
  let best: Entity | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  // Ascending by id, so the lower id wins a tie.
  for (const e of vehicleIndex(world).ownedBy(seat)) {
    if (held.has(e) || !world.has(e, Position) || world.has(e, VehicleDrive)) continue;
    const state = world.get(e, Vehicle);
    const type = types.get(state.vehicleType);
    if (type === undefined || !isShipVehicle(type) || type.passengerVector === undefined) continue;
    if (def.vehicleType !== MAP_AI_ANY_VEHICLE && state.vehicleType !== def.vehicleType) continue;
    const mooring = state.moored ? state.mooring : null;
    // A ship pinned to a trader seats none of the band.
    if (mooring === null || state.carrier !== null || state.hauler !== null) continue;
    if (vehiclePassengers(state).length > 0) continue;
    if (landOf(terrain, mooring) !== home) continue;
    const distance = hexDistanceBetween(mooring.hx, mooring.hy, def.rallyX, def.rallyY);
    if (distance >= bestDistance) continue;
    best = e;
    bestDistance = distance;
  }
  return best;
}

/** The mooring spot of `ship`'s water nearest the task's landing point: on its land while it stands on
 *  land, else on any land but the rally point's; null for none. */
function landingShore(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  ship: Entity,
  def: Landing,
): HalfCellNode | null {
  const target = landOf(terrain, { hx: def.landX, hy: def.landY });
  const home = landOf(terrain, { hx: def.rallyX, hy: def.rallyY });
  const fits = (land: number): boolean => (target === NO_COMPONENT ? land !== home : land === target);
  return nearestSpot(world, ctx, terrain, ship, fits, { hx: def.landX, hy: def.landY });
}

/** The mooring spot of `ship`'s water on a land `fits` takes nearest `toward`, the first the spots list
 *  on a tie; null for none. */
function nearestSpot(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  ship: Entity,
  fits: (land: number) => boolean,
  toward: HalfCellNode,
): HalfCellNode | null {
  const spots = mooringSpotsOf(world, ctx, terrain, ship);
  if (spots === null) return null;
  let best: HalfCellNode | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const node of spots.spots) {
    if (!fits(terrain.componentOf(node))) continue;
    const at = { hx: terrain.xOf(node), hy: terrain.yOf(node) };
    const distance = hexDistanceBetween(at.hx, at.hy, toward.hx, toward.hy);
    if (distance >= bestDistance) continue;
    best = at;
    bestDistance = distance;
  }
  return best;
}
