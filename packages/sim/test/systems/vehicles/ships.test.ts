import { hexDistanceBetween } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Building,
  MoveGoal,
  Position,
  ResourceFootprint,
  Rider,
  Settler,
  Stockpile,
  seatPassenger,
  Vehicle,
  VehicleDrive,
  VehicleOrderQueue,
  VehicleStock,
  vehicleCommander,
  vehiclePassengers,
} from '../../../src/components/index.js';
import { playerTally } from '../../../src/components/players/statistics/ledger.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  type HalfCellNode,
  halfCellMapFromCells,
  type MissionResultOp,
  type MissionScript,
  nodeOfPosition,
  nodeSetHas,
  parseSaveGame,
  playerCommand,
  positionOfNode,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
  type TerrainMap,
} from '../../../src/index.js';
import { stepHex } from '../../../src/nav/halfcell.js';
import { findPath } from '../../../src/nav/pathfinding/index.js';
import { dynamicBlockOverlay, vehicleDoorNode } from '../../../src/systems/footprint/index.js';
import { vehicleClearance } from '../../../src/systems/footprint/vehicle-clearance.js';
import { removeSettlerSilently } from '../../../src/systems/lifecycle/death.js';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import { dockRoute, docksReachedThrough, startDockAtFirst } from '../../../src/systems/vehicles/dock.js';
import {
  boardRider,
  createVehicle,
  mooringProbe,
  removeVehicle,
} from '../../../src/systems/vehicles/index.js';
import { stockVehicleGoods } from '../../../src/systems/vehicles/stock.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { runLoadPass } from '../missions/support.js';

/**
 * The ships of docs/formats/VEHICLES.md "Ships and docking" on a synthetic island map: water edges
 * under the shared clearance field, land and water continents in one key space, the dock ring search,
 * the mooring point as the door, unloading on the far shore, the refusals, a sunk crew's deaths, and a
 * sail that survives a save round trip.
 */

const VIKING = 1;
const P0 = 0;
const HANDCART = 1;
const SHIP_SMALL = 3;
const SCOUT = 27;
const SMITH = 13;
const SOLDIER = 31;
const GRASS = 0;
const WATER = 1;
const MAP_W = 24;
const MAP_H = 16;
/** The west island covers cells 0..7, the strait 8..15, the east island 16..23. */
const STRAIT_FROM = 8;
const STRAIT_TO = 16;
/** Node columns: the strait spans 16..31, so the last west shore node is 15 and the first east one 32. */
const WEST_SHORE_X = 15;
const EAST_SHORE_X = 32;
/** The ship's `logicsize`, and the door distance of its `passengervector`. */
const SHIP_SIZE = 2;
const DOOR_DISTANCE = 4;
const MID_ROW = 16;
/** Rows between two hulls lying side by side, closer than the voyage's hull gap keeps them. */
const HULL_BESIDE_ROWS = 2 * SHIP_SIZE + 1;
/** The strait node nearest the west shore a ship may lie on; a ship spawned there faces so that its door
 *  point is the water node next to the shore. */
const NEAR_WEST_SHORE_X = 18;
/** A strait node with no land on its door ring. */
const OPEN_WATER_X = 24;
const WOOD = 1;
/** The units a ship lands in the unloading test, and time enough for a trip a unit at the door. */
const CARGO = 3;
const UNLOAD_TICKS = 300;
/** Long enough for a landed rider's walk of a few nodes off the landing. */
const STEP_OFF_TICKS = 40;
/** The farthest a landed rider stands from the landing once the crew has stepped apart. */
const STEP_OFF_REACH = 3;
/** The fewest nodes between two landed riders' stands: neither on one node nor on neighbouring ones. */
const STAND_GAP = 2;
/** Long enough for a scout's walk to the mooring and the ship's crossing. */
const SAIL_TICKS = 400;

/** A land bar across the strait with a one-cell gap: the two basins stay one water body, but the gap's
 *  clearance shuts a ship out of the far one. */
const BAR_ROW = 8;
const GAP_COL = 12;
/** Tall enough for a shore past the original's 60-node vehicle walk range. */
const TALL_MAP_H = 40;
const OLD_WALK_RANGE_NODES = 60;
/** Long enough for the tall strait's length. */
const LONG_SAIL_TICKS = 1600;

/** Two islands with a strait between them, at cell resolution; optionally taller or barred. */
function islandMap(opts: { readonly height?: number; readonly bar?: boolean } = {}): TerrainMap {
  const height = opts.height ?? MAP_H;
  const typeIds = new Array<number>(MAP_W * height).fill(GRASS);
  for (let row = 0; row < height; row++) {
    for (let col = STRAIT_FROM; col < STRAIT_TO; col++) {
      const barred = opts.bar === true && row === BAR_ROW && col !== GAP_COL;
      typeIds[row * MAP_W + col] = barred ? GRASS : WATER;
    }
  }
  return halfCellMapFromCells({ width: MAP_W, height, typeIds });
}

function sim(seed = 7, missions?: MissionScript, map: TerrainMap = islandMap()): Simulation {
  const s = new Simulation({
    seed,
    content: testContent(),
    map,
    ...(missions === undefined ? {} : { missions }),
  });
  s.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  return s;
}

/** One always-firing mission with `results`; {@link runLoadPass} enables it once the crews are seated. */
function firing(results: readonly MissionResultOp[]): MissionScript {
  return {
    missions: [{ successfullIf: SUCCESSFUL_IF.all, active: true, visible: false, goals: [], results }],
  };
}

function spawn(s: Simulation, vehicleType: number, x: number, y: number, missionId?: number): Entity {
  const e = createVehicle(s.world, ctxOf(s), {
    vehicleType,
    x,
    y,
    tribe: VIKING,
    owner: P0,
    ...(missionId === undefined ? {} : { missionId }),
  });
  if (e === null) throw new Error(`vehicle type ${vehicleType} not in the fixture`);
  return e;
}

function spawnSettler(s: Simulation, x: number, y: number, jobType = SCOUT): Entity {
  s.enqueueSetup({ kind: 'spawnSettler', jobType, x, y, tribe: VIKING, owner: P0 });
  s.step();
  const settlers = [...s.world.query(Settler)];
  const settler = settlers[settlers.length - 1];
  if (settler === undefined) throw new Error('settler missing');
  return settler;
}

/** A ship with `crew` scouts seated and aboard, the way a finished boarding leaves it. */
function crewedShip(
  s: Simulation,
  x: number,
  y: number,
  crew = 1,
  missionId?: number,
): { ship: Entity; riders: Entity[] } {
  const ship = spawn(s, SHIP_SMALL, x, y, missionId);
  const riders: Entity[] = [];
  for (let i = 0; i < crew; i++) {
    const rider = spawnSettler(s, 2, 2);
    if (!seatPassenger(s.world, ship, rider)) throw new Error('no seat');
    boardRider(s.world, rider, ship);
    riders.push(rider);
  }
  return { ship, riders };
}

function anchorOf(s: Simulation, e: Entity): HalfCellNode {
  const p = s.world.get(e, Position);
  return nodeOfPosition(p.x, p.y);
}

/** A resource body standing on the one node `at`, the way a tree blocks the walk overlay. */
function blockNode(s: Simulation, at: HalfCellNode): void {
  const blocker = s.world.create();
  s.world.add(blocker, Position, positionOfNode(at.hx, at.hy));
  s.world.add(blocker, ResourceFootprint, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
}

/** Cast the ship off where it lies, no mooring point kept. */
function castOff(s: Simulation, ship: Entity): void {
  const live = s.world.mut(ship, Vehicle);
  live.moored = false;
  live.mooring = null;
}

function distanceTo(a: HalfCellNode, b: HalfCellNode): number {
  return hexDistanceBetween(a.hx, a.hy, b.hx, b.hy);
}

function holdOf(s: Simulation, vehicle: Entity, good: number): number {
  return s.world.get(vehicle, VehicleStock).lines.get(good)?.current ?? 0;
}

function groundOf(s: Simulation, good: number): number {
  let total = 0;
  for (const e of s.world.query(Stockpile)) {
    if (!s.world.has(e, Building)) total += s.world.get(e, Stockpile).amounts.get(good) ?? 0;
  }
  return total;
}

function dock(s: Simulation, vehicle: Entity, x: number, y: number): void {
  s.enqueue(playerCommand(P0, { kind: 'dockVehicle', vehicle, x, y }));
}

function refusals(s: Simulation): string[] {
  return s.events
    .current()
    .flatMap((ev) => (ev.kind === 'vehicleMoveRefused' ? [`${ev.entity}:${ev.reason}`] : []));
}

function docked(s: Simulation): HalfCellNode[] {
  return s.events.current().flatMap((ev) => (ev.kind === 'vehicleDocked' ? [ev.at] : []));
}

/** Step until the drive ends, returning the ticks taken. */
function sailOut(s: Simulation, vehicle: Entity, limit = SAIL_TICKS): number {
  let ticks = 0;
  while (s.world.has(vehicle, VehicleDrive) || ticks === 0) {
    s.step();
    ticks++;
    if (ticks > limit) throw new Error('sail never ended');
  }
  return ticks;
}

describe('water on the shared graph', () => {
  it('labels each island and the strait with their own continent keys in one space', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const west = terrain.componentOf(terrain.nodeAt(4, MID_ROW));
    const east = terrain.componentOf(terrain.nodeAt(40, MID_ROW));
    const sea = terrain.componentOf(terrain.nodeAt(24, MID_ROW));
    expect(west).toBeGreaterThanOrEqual(0);
    expect(east).toBeGreaterThanOrEqual(0);
    expect(sea).toBeGreaterThan(Math.max(west, east)); // water labels follow the land ones
    expect(west).not.toBe(east);
    expect(terrain.componentOf(terrain.nodeAt(24, 2))).toBe(sea); // one body up and down the strait
    expect(terrain.isWater(terrain.nodeAt(24, MID_ROW))).toBe(true);
    expect(terrain.isWater(terrain.nodeAt(4, MID_ROW))).toBe(false);
  });

  it('routes a water mover across the strait and no land mover, over the one edge set', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const from = terrain.nodeAt(18, 4);
    const to = terrain.nodeAt(29, 28);
    const sail = findPath(terrain, from, to, undefined, undefined, 'water');
    expect(sail).not.toBeNull();
    expect(sail?.every((node) => terrain.isWater(node))).toBe(true);
    expect(findPath(terrain, from, to)).toBeNull();
    expect(findPath(terrain, terrain.nodeAt(4, 4), terrain.nodeAt(40, 4))).toBeNull();
    expect(
      findPath(terrain, terrain.nodeAt(4, 4), terrain.nodeAt(40, 4), undefined, undefined, 'water'),
    ).toBeNull();
  });

  it('grades the strait by its distance from either shore, so a ship keeps two nodes off the land', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const field = vehicleClearance(s.world, ctxOf(s), terrain);
    const classAt = (x: number): number => field.classOf(terrain.nodeAt(x, MID_ROW));
    expect(classAt(WEST_SHORE_X + 1)).toBe(0);
    expect(classAt(WEST_SHORE_X + 2)).toBe(1);
    expect(classAt(WEST_SHORE_X + 3)).toBe(SHIP_SIZE);
    expect(classAt(EAST_SHORE_X - 1)).toBe(0);
    expect(classAt(EAST_SHORE_X - 3)).toBe(SHIP_SIZE);
    expect(classAt(24)).toBeGreaterThanOrEqual(SHIP_SIZE);
    // The land side keeps its own reading: the shore node is hemmed by the water beside it.
    expect(classAt(WEST_SHORE_X)).toBe(0);
    expect(classAt(4)).toBeGreaterThan(0);
  });
});

describe('dockVehicle', () => {
  it('sails a commanded ship to the ring around the shore point, moors it there and opens its door on the point', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const { ship } = crewedShip(s, 20, MID_ROW);
    expect(s.world.get(ship, Vehicle).moored).toBe(false); // open water all round
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    dock(s, ship, point.hx, point.hy);
    s.step();
    expect(refusals(s)).toEqual([]);
    expect(s.world.get(ship, Vehicle).task).toBe('docks');
    expect(s.world.get(ship, Vehicle).mooring).toEqual(point);
    expect(s.world.has(ship, VehicleDrive)).toBe(true);
    sailOut(s, ship);
    const state = s.world.get(ship, Vehicle);
    expect(state.moored).toBe(true);
    expect(state.task).toBe('none');
    const at = anchorOf(s, ship);
    expect(distanceTo(at, point)).toBe(DOOR_DISTANCE);
    expect(terrain.isWater(terrain.nodeAt(at.hx, at.hy))).toBe(true);
    expect(
      vehicleClearance(s.world, ctxOf(s), terrain).classOf(terrain.nodeAt(at.hx, at.hy)),
    ).toBeGreaterThanOrEqual(SHIP_SIZE);
    expect(vehicleDoorNode(s.world, ctxOf(s), ship)).toEqual(point);
    expect(docked(s)).toEqual([point]);
  });

  it('tells a planner which shores the ship reaches through water it keeps out of', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const { ship } = crewedShip(s, 20, MID_ROW);
    const shores = [
      { hx: EAST_SHORE_X + 1, hy: MID_ROW },
      { hx: WEST_SHORE_X - 1, hy: MID_ROW },
    ];
    const reached = (closed: (hx: number) => boolean): boolean[] =>
      docksReachedThrough(s.world, ctxOf(s), terrain, ship, shores, (node) => closed(terrain.xOf(node)));
    expect(reached(() => false)).toEqual([true, true]);
    // Two closed columns across the strait seal the east shore's water off from the ship's.
    expect(reached((hx) => hx === OPEN_WATER_X || hx === OPEN_WATER_X + 1)).toEqual([false, true]);
  });

  it('searches a held course again once its water changes', () => {
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    const courseIn = (s: Simulation, ship: Entity): HalfCellNode[] => {
      if (s.terrain === undefined) throw new Error('map missing');
      return dockRoute(s.world, ctxOf(s), s.terrain, ship, point) ?? [];
    };
    const open = sim();
    const straight = courseIn(open, crewedShip(open, 20, MID_ROW).ship);
    const midway = straight[Math.floor(straight.length / 2)];
    if (midway === undefined) throw new Error('no course');
    const s = sim();
    const { ship } = crewedShip(s, 20, MID_ROW);
    const blocker = s.world.create();
    s.world.add(blocker, Position, positionOfNode(midway.hx, midway.hy));
    s.world.add(blocker, ResourceFootprint, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
    expect(courseIn(s, ship)).not.toContainEqual(midway);
    s.world.destroy(blocker);
    expect(courseIn(s, ship)).toEqual(straight);
  });

  it('a Shift-queued dock waits for the sail ahead, then moors at its shore point', () => {
    const s = sim();
    const { ship } = crewedShip(s, 20, MID_ROW);
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: ship, x: OPEN_WATER_X, y: MID_ROW }));
    s.enqueue(
      playerCommand(P0, { kind: 'dockVehicle', vehicle: ship, x: point.hx, y: point.hy, queued: true }),
    );
    s.step();
    expect(s.world.get(ship, VehicleOrderQueue).orders).toHaveLength(1); // still sailing
    // The dock starts the tick the sail arrives, so one drive runs on into the other.
    sailOut(s, ship, 2 * SAIL_TICKS);
    expect(refusals(s)).toEqual([]);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
    expect(distanceTo(anchorOf(s, ship), point)).toBe(DOOR_DISTANCE);
  });

  it('a queued unload waits for the dock ahead and lands the crew on the far shore once moored', () => {
    const s = sim();
    const { ship, riders } = crewedShip(s, 20, MID_ROW);
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    dock(s, ship, point.hx, point.hy);
    const mooring = { x: point.hx, y: point.hy };
    s.enqueue(playerCommand(P0, { kind: 'unloadPeople', vehicle: ship, queued: true, mooring }));
    s.step();
    expect(s.world.get(ship, VehicleOrderQueue).orders).toHaveLength(1); // still sailing
    sailOut(s, ship);
    s.step();
    expect(vehiclePassengers(s.world.get(ship, Vehicle))).toEqual([]);
    for (const rider of riders) {
      expect(s.world.has(rider, Rider)).toBe(false);
      expect(nodeOfPosition(s.world.get(rider, Position).x, s.world.get(rider, Position).y)).toEqual(point);
    }
  });

  it('keeps the crew aboard when the unload names another shore than the one the ship lies at', () => {
    const s = sim();
    const { ship, riders } = crewedShip(s, 20, MID_ROW);
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    dock(s, ship, point.hx, point.hy);
    s.step();
    sailOut(s, ship);
    // A dock refused elsewhere leaves the ship at this shore: the unload naming the far one must not
    // land the crew here.
    const elsewhere = { x: WEST_SHORE_X, y: MID_ROW };
    s.enqueue(playerCommand(P0, { kind: 'unloadPeople', vehicle: ship, mooring: elsewhere }));
    s.step();
    expect(riders.every((rider) => s.world.has(rider, Rider))).toBe(true);
    const here = { x: point.hx, y: point.hy };
    s.enqueue(playerCommand(P0, { kind: 'unloadPeople', vehicle: ship, mooring: here }));
    s.step();
    expect(riders.some((rider) => s.world.has(rider, Rider))).toBe(false);
  });

  it('sails on and moors on the shore when its last rider is removed at sea', () => {
    const s = sim();
    const { ship, riders } = crewedShip(s, 20, MID_ROW);
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    dock(s, ship, point.hx, point.hy);
    s.run(3);
    const [rider] = riders;
    if (rider === undefined) throw new Error('no rider');
    removeSettlerSilently(s.world, rider);
    expect(vehicleCommander(s.world.get(ship, Vehicle))).toBeNull();
    sailOut(s, ship);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
    expect(distanceTo(anchorOf(s, ship), point)).toBe(DOOR_DISTANCE); // moored at the shore, not mid-strait
  });

  it('unloads the crew onto the far shore, each walking off the landing to a stand of its own', () => {
    const s = sim();
    const { ship, riders } = crewedShip(s, 20, MID_ROW, 3);
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    dock(s, ship, point.hx, point.hy);
    sailOut(s, ship);
    s.enqueue(playerCommand(P0, { kind: 'unloadPeople', vehicle: ship }));
    s.step();
    expect(riders.every((rider) => !s.world.has(rider, Rider))).toBe(true);
    expect(vehiclePassengers(s.world.get(ship, Vehicle))).toEqual([]);
    // They set off as they land, before any idle beat would spread them: all but one, each to its own stand.
    const goals = riders.flatMap((rider) => s.world.tryGet(rider, MoveGoal)?.cell ?? []);
    expect(goals).toHaveLength(riders.length - 1);
    expect(new Set(goals).size).toBe(goals.length);
    s.run(STEP_OFF_TICKS);
    const stands = riders.map((rider) => anchorOf(s, rider));
    expect(stands.filter((at) => distanceTo(at, point) === 0)).toHaveLength(1); // one keeps the landing
    for (const at of stands) expect(distanceTo(at, point)).toBeLessThanOrEqual(STEP_OFF_REACH);
    for (const [i, at] of stands.entries()) {
      for (const other of stands.slice(i + 1))
        expect(distanceTo(at, other)).toBeGreaterThanOrEqual(STAND_GAP);
    }
  });

  it('keeps the commander aboard when the unload says so, the ship free to sail off', () => {
    const s = sim();
    const { ship, riders } = crewedShip(s, 20, MID_ROW, 3);
    dock(s, ship, EAST_SHORE_X + 1, MID_ROW);
    sailOut(s, ship);
    const commander = vehicleCommander(s.world.get(ship, Vehicle));
    s.enqueue(playerCommand(P0, { kind: 'unloadPeople', vehicle: ship, keepCommander: true }));
    s.step();
    expect(vehiclePassengers(s.world.get(ship, Vehicle))).toEqual([{ entity: commander, inside: true }]);
    for (const rider of riders.filter((e) => e !== commander)) expect(s.world.has(rider, Rider)).toBe(false);
    const home = { hx: WEST_SHORE_X - 1, hy: MID_ROW };
    dock(s, ship, home.hx, home.hy);
    sailOut(s, ship);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
    expect(distanceTo(anchorOf(s, ship), home)).toBe(DOOR_DISTANCE);
  });

  it('lands its commander to empty the hold onto a shore with no store, and keeps it aboard at sea', () => {
    const s = sim();
    const { ship, riders } = crewedShip(s, 20, MID_ROW);
    const commander = riders[0];
    if (commander === undefined) throw new Error('no crew');
    stockVehicleGoods(s.world, ship, s.content, WOOD, CARGO);
    s.enqueue(playerCommand(P0, { kind: 'clearVehicleWanted', vehicle: ship }));
    s.run(UNLOAD_TICKS);
    expect(s.world.has(commander, Position)).toBe(false); // at sea: nowhere to step out
    expect(holdOf(s, ship, WOOD)).toBe(CARGO);
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    dock(s, ship, point.hx, point.hy);
    sailOut(s, ship);
    s.run(UNLOAD_TICKS);
    expect(holdOf(s, ship, WOOD)).toBe(0);
    expect(groundOf(s, WOOD)).toBe(CARGO);
    expect(s.world.get(commander, Rider).vehicle).toBe(ship);
  });

  it('lands a seated smith beside the commander to unload, and keeps a seated soldier aboard', () => {
    const s = sim();
    const { ship } = crewedShip(s, 20, MID_ROW);
    const [smith, soldier] = [SMITH, SOLDIER].map((job) => {
      const rider = spawnSettler(s, 2, 2, job);
      if (!seatPassenger(s.world, ship, rider)) throw new Error('no seat');
      boardRider(s.world, rider, ship);
      return rider;
    });
    if (smith === undefined || soldier === undefined) throw new Error('no crew');
    stockVehicleGoods(s.world, ship, s.content, WOOD, CARGO);
    dock(s, ship, EAST_SHORE_X + 1, MID_ROW);
    sailOut(s, ship);
    s.enqueue(playerCommand(P0, { kind: 'clearVehicleWanted', vehicle: ship }));
    let smithLanded = false;
    let soldierLanded = false;
    for (let tick = 0; tick < UNLOAD_TICKS; tick++) {
      s.step();
      smithLanded ||= s.world.has(smith, Position);
      soldierLanded ||= s.world.has(soldier, Position);
    }
    expect({ smithLanded, soldierLanded }).toEqual({ smithLanded: true, soldierLanded: false });
    expect(holdOf(s, ship, WOOD)).toBe(0);
  });

  it('refuses a ship nobody commands with the no-commander note', () => {
    const s = sim();
    const ship = spawn(s, SHIP_SMALL, 20, MID_ROW);
    dock(s, ship, EAST_SHORE_X + 1, MID_ROW);
    s.step();
    expect(refusals(s)).toEqual([`${ship}:noCommander`]);
    expect(s.world.get(ship, Vehicle).task).toBe('none');
  });

  it("refuses a point whose ring holds no node of the ship's water with the no-path note", () => {
    const s = sim();
    const { ship } = crewedShip(s, 20, MID_ROW);
    dock(s, ship, 40, MID_ROW); // deep inland: the ring is all land
    s.step();
    expect(refusals(s)).toEqual([`${ship}:noPath`]);
    const state = s.world.get(ship, Vehicle);
    expect(state.task).toBe('none');
    expect(state.mooring).toBeNull();
    expect(s.world.has(ship, VehicleDrive)).toBe(false);
  });

  it('ignores the order on a cart', () => {
    const s = sim();
    const cart = spawn(s, HANDCART, 4, MID_ROW);
    dock(s, cart, 4, MID_ROW + 2);
    s.step();
    expect(refusals(s)).toEqual([]);
    expect(s.world.get(cart, Vehicle).task).toBe('none');
  });

  it("boards a moored ship's crew first, holding the point, then casts off and moors on the far shore", () => {
    const s = sim();
    const ship = spawn(s, SHIP_SMALL, WEST_SHORE_X + 3, MID_ROW);
    const spawned = s.world.get(ship, Vehicle);
    expect(spawned.moored).toBe(true);
    const mooring = spawned.mooring;
    if (mooring === null) throw new Error('the ship spawned unmoored');
    const scout = spawnSettler(s, 4, MID_ROW);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: scout, vehicle: ship }));
    s.step();
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    dock(s, ship, point.hx, point.hy);
    s.step();
    const held = s.world.get(ship, Vehicle);
    expect(held.task).toBe('docks');
    expect(held.heldGoal).toEqual(point);
    expect(held.moored).toBe(true); // the door stays on the old mooring while the scout walks to it
    expect(vehicleDoorNode(s.world, ctxOf(s), ship)).toEqual(mooring);
    let cast = 0;
    while (s.world.get(ship, Vehicle).moored) {
      s.step();
      if (++cast > SAIL_TICKS) throw new Error('the ship never cast off');
    }
    expect(s.world.has(scout, Position)).toBe(false); // aboard
    expect(s.world.get(ship, Vehicle).heldGoal).toBeNull();
    expect(s.world.get(ship, Vehicle).mooring).toEqual(point);
    sailOut(s, ship);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
    expect(distanceTo(anchorOf(s, ship), point)).toBe(DOOR_DISTANCE);
    expect(refusals(s)).toEqual([]);
  });

  /** The dock nodes of `point`'s ring the ship's probe names, in scan order. */
  function namedDocks(s: Simulation, ship: Entity, point: HalfCellNode): HalfCellNode[] {
    const probe = s.mooringProbe(ship);
    if (probe === null) throw new Error('no mooring probe');
    const out: HalfCellNode[] = [];
    for (let hy = point.hy - DOOR_DISTANCE; hy <= point.hy + DOOR_DISTANCE; hy++) {
      for (let hx = point.hx - DOOR_DISTANCE; hx <= point.hx + DOOR_DISTANCE; hx++) {
        if (distanceTo({ hx, hy }, point) === DOOR_DISTANCE && probe.canDock(hx, hy)) out.push({ hx, hy });
      }
    }
    return out;
  }

  it('lies at the ring node the order names, held through the crew boarding first', () => {
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    const crewed = sim();
    const { ship } = crewedShip(crewed, 20, MID_ROW);
    const named = namedDocks(crewed, ship, point).at(-1);
    if (named === undefined) throw new Error('no dock node');
    crewed.enqueue(
      playerCommand(P0, {
        kind: 'dockVehicle',
        vehicle: ship,
        x: point.hx,
        y: point.hy,
        dock: { x: named.hx, y: named.hy },
      }),
    );
    crewed.step();
    sailOut(crewed, ship);
    expect(anchorOf(crewed, ship)).toEqual(named);
    expect(crewed.world.get(ship, Vehicle).moored).toBe(true);

    const boarding = sim();
    const moored = spawn(boarding, SHIP_SMALL, WEST_SHORE_X + 3, MID_ROW);
    const scout = spawnSettler(boarding, 4, MID_ROW);
    boarding.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: scout, vehicle: moored }));
    boarding.step();
    boarding.enqueue(
      playerCommand(P0, {
        kind: 'dockVehicle',
        vehicle: moored,
        x: point.hx,
        y: point.hy,
        dock: { x: named.hx, y: named.hy },
      }),
    );
    boarding.step();
    expect(boarding.world.get(moored, Vehicle).heldDock).toEqual(named);
    let cast = 0;
    while (boarding.world.get(moored, Vehicle).moored) {
      boarding.step();
      if (++cast > SAIL_TICKS) throw new Error('the ship never cast off');
    }
    expect(boarding.world.get(moored, Vehicle).heldDock).toBeNull();
    sailOut(boarding, moored);
    expect(anchorOf(boarding, moored)).toEqual(named);
  });

  it('docks at the first of several points clear of the hull another ship sails to dock with', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const near = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    const along = { hx: EAST_SHORE_X + 1, hy: MID_ROW + 3 * DOOR_DISTANCE };
    const ships = [MID_ROW - DOOR_DISTANCE, MID_ROW + DOOR_DISTANCE].map(
      (row) => crewedShip(s, 20, row).ship,
    );
    const points = ships.map((ship) => startDockAtFirst(s.world, ctxOf(s), terrain, ship, [near, along]));
    expect(points).toEqual([near, along]);

    const refused: string[] = [];
    const moored = (): boolean => ships.every((ship) => s.world.get(ship, Vehicle).moored);
    for (let ticks = 0; ticks < SAIL_TICKS && !moored(); ticks++) {
      s.step();
      refused.push(...refusals(s));
    }
    expect(refused).toEqual([]);
    expect(moored()).toBe(true);
  });

  it('moors in place on a ring node lying near another hull, rather than sail to a farther point', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const near = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    const along = { hx: EAST_SHORE_X + 1, hy: MID_ROW + 3 * DOOR_DISTANCE };
    const scout = crewedShip(s, 20, MID_ROW).ship;
    const docks = namedDocks(s, scout, near);
    const dock = docks[Math.floor(docks.length / 2)];
    if (dock === undefined) throw new Error('no dock node');
    removeVehicle(s.world, ctxOf(s), scout, 'script');
    const ship = crewedShip(s, dock.hx, dock.hy).ship;
    spawn(s, SHIP_SMALL, dock.hx, dock.hy + HULL_BESIDE_ROWS);

    expect(startDockAtFirst(s.world, ctxOf(s), terrain, ship, [near, along])).toEqual(near);
    expect(s.world.has(ship, VehicleDrive)).toBe(false);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
  });

  it('counts a ship under way to anything but a dock as passing, not as a hull at its goal', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const near = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    const along = { hx: EAST_SHORE_X + 1, hy: MID_ROW + 3 * DOOR_DISTANCE };
    const passing = crewedShip(s, 20, MID_ROW - 2 * DOOR_DISTANCE).ship;
    const ship = crewedShip(s, 20, MID_ROW + DOOR_DISTANCE).ship;
    const docks = namedDocks(s, passing, near);
    const goal = docks[Math.floor(docks.length / 2)];
    if (goal === undefined) throw new Error('no dock node');
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: passing, x: goal.hx, y: goal.hy }));
    s.step();
    expect(s.world.has(passing, VehicleDrive)).toBe(true);

    expect(startDockAtFirst(s.world, ctxOf(s), terrain, ship, [near, along])).toEqual(near);
  });

  it('takes the ring order when the named node is no node of the ring', () => {
    const s = sim();
    const { ship } = crewedShip(s, 20, MID_ROW);
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    s.enqueue(
      playerCommand(P0, {
        kind: 'dockVehicle',
        vehicle: ship,
        x: point.hx,
        y: point.hy,
        dock: { x: 0, y: 0 },
      }),
    );
    s.step();
    expect(refusals(s)).toEqual([]);
    sailOut(s, ship);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
    expect(distanceTo(anchorOf(s, ship), point)).toBe(DOOR_DISTANCE);
  });

  it('lets a goto cast off, which closes the door on the crew until the next mooring', () => {
    const s = sim();
    const { ship, riders } = crewedShip(s, 20, MID_ROW);
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    dock(s, ship, point.hx, point.hy);
    sailOut(s, ship);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: ship, x: 24, y: 6 }));
    s.step();
    const state = s.world.get(ship, Vehicle);
    expect(state.moored).toBe(false);
    expect(state.mooring).toBeNull();
    sailOut(s, ship);
    expect(s.world.get(ship, Vehicle).moored).toBe(false); // a goto never moors
    const rider = riders[0];
    if (rider === undefined) throw new Error('no rider');
    s.enqueue(playerCommand(P0, { kind: 'detachFromVehicle', entity: rider }));
    s.enqueue(playerCommand(P0, { kind: 'unloadPeople', vehicle: ship }));
    s.step();
    const refusedRiders = s.events
      .current()
      .flatMap((ev) => (ev.kind === 'riderRefused' ? [`${ev.entity}:${ev.reason}`] : []));
    expect(refusedRiders).toEqual([`${rider}:cannotLeave`]);
    expect(s.world.has(rider, Position)).toBe(false);
  });

  it('keeps the crew aboard until moored, including beside land and during docking', () => {
    for (const x of [NEAR_WEST_SHORE_X, OPEN_WATER_X]) {
      const s = sim();
      const { ship, riders } = crewedShip(s, x, MID_ROW, 2);
      castOff(s, ship);
      expect(s.canUnloadPeople(ship)).toBe(false);
      s.enqueue(playerCommand(P0, { kind: 'unloadPeople', vehicle: ship }));
      s.step();
      for (const rider of riders) {
        expect(s.world.has(rider, Rider)).toBe(true);
        expect(s.world.has(rider, Position)).toBe(false);
      }
      const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
      dock(s, ship, point.hx, point.hy);
      s.step();
      expect(s.world.get(ship, Vehicle).moored).toBe(false);
      s.enqueue(playerCommand(P0, { kind: 'unloadPeople', vehicle: ship }));
      s.step();
      expect(s.world.get(ship, Vehicle).task).toBe('docks');
      expect(vehiclePassengers(s.world.get(ship, Vehicle))).toHaveLength(2);
      sailOut(s, ship);
      expect(s.world.get(ship, Vehicle).moored).toBe(true);
      expect(s.canUnloadPeople(ship)).toBe(true);
      s.enqueue(playerCommand(P0, { kind: 'unloadPeople', vehicle: ship }));
      s.step();
      for (const rider of riders) {
        expect(s.world.has(rider, Rider)).toBe(false);
        expect(s.world.has(rider, Position)).toBe(true);
        expect(s.canAttachToVehicle(rider, ship)).toBe(true);
        s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: rider, vehicle: ship }));
      }
      let ticks = 0;
      while (riders.some((rider) => s.world.has(rider, Position))) {
        s.step();
        if (++ticks > SAIL_TICKS) throw new Error('the crew could not reboard');
      }
      expect(vehiclePassengers(s.world.get(ship, Vehicle))).toHaveLength(2);
    }
  });

  it('stays at sea after a goto to the shore while its commander is aboard', () => {
    const s = sim();
    const { ship } = crewedShip(s, OPEN_WATER_X, MID_ROW);
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: ship, x: NEAR_WEST_SHORE_X, y: MID_ROW }));
    sailOut(s, ship);
    expect(anchorOf(s, ship)).toEqual({ hx: NEAR_WEST_SHORE_X, hy: MID_ROW });
    const state = s.world.get(ship, Vehicle);
    expect(state.moored).toBe(false);
    expect(state.mooring).toBeNull();
    expect(docked(s)).toEqual([]);
  });

  it('moors by itself at the end of a goto near land once its commander is gone', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const { ship, riders } = crewedShip(s, OPEN_WATER_X, MID_ROW);
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: ship, x: NEAR_WEST_SHORE_X, y: MID_ROW }));
    s.run(3);
    const [rider] = riders;
    if (rider === undefined) throw new Error('no rider');
    removeSettlerSilently(s.world, rider);
    sailOut(s, ship);
    const state = s.world.get(ship, Vehicle);
    expect(state.moored).toBe(true);
    const mooring = state.mooring;
    if (mooring === null) throw new Error('no mooring point');
    expect(terrain.isWalkable(terrain.nodeAt(mooring.hx, mooring.hy))).toBe(true);
    expect(distanceTo(anchorOf(s, ship), mooring)).toBe(DOOR_DISTANCE);
    expect(docked(s)).toEqual([mooring]);
  });

  it('moors by itself past a resource standing on the first shore node of its door ring', () => {
    const run = (blocked: HalfCellNode | null): HalfCellNode => {
      const s = sim();
      if (blocked !== null) blockNode(s, blocked);
      const { ship, riders } = crewedShip(s, OPEN_WATER_X, MID_ROW);
      s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: ship, x: NEAR_WEST_SHORE_X, y: MID_ROW }));
      s.run(3);
      const [rider] = riders;
      if (rider === undefined) throw new Error('no rider');
      removeSettlerSilently(s.world, rider);
      sailOut(s, ship);
      const mooring = s.world.get(ship, Vehicle).mooring;
      if (mooring === null) throw new Error('no mooring point');
      const terrain = s.terrain;
      if (terrain === undefined) throw new Error('map missing');
      expect(
        dynamicBlockOverlay(s.world, ctxOf(s), terrain).has(terrain.nodeAt(mooring.hx, mooring.hy)),
      ).toBe(false);
      return mooring;
    };
    const open = run(null);
    expect(run(open)).not.toEqual(open);
  });

  it('moors in place when the ship already lies on the ring, ending any drive under way', () => {
    const s = sim();
    const { ship } = crewedShip(s, 20, MID_ROW);
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: ship, x: 24, y: 6 }));
    s.step();
    expect(s.world.has(ship, VehicleDrive)).toBe(true);
    const here = anchorOf(s, ship);
    // Four steps south-east of the anchor: the ring's first candidate is the anchor itself.
    let point = here;
    for (let i = 0; i < DOOR_DISTANCE; i++) point = stepHex(point, 'southEast');
    dock(s, ship, point.hx, point.hy);
    s.step();
    const state = s.world.get(ship, Vehicle);
    expect(s.world.has(ship, VehicleDrive)).toBe(false);
    expect(state.moored).toBe(true);
    expect(state.mooring).toEqual(point);
    s.run(20);
    expect(anchorOf(s, ship)).toEqual(here);
  });

  it('refuses a goto with no route at once, the ship staying moored', () => {
    const s = sim(7, undefined, islandMap({ bar: true }));
    const ship = spawn(s, SHIP_SMALL, WEST_SHORE_X + 3, 6);
    const mooring = s.world.get(ship, Vehicle).mooring;
    if (mooring === null) throw new Error('the ship spawned unmoored');
    const scout = spawnSettler(s, 4, 6);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: scout, vehicle: ship }));
    s.step();
    // The south basin: the same water body, past a gap no ship's clearance admits.
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: ship, x: 24, y: 26 }));
    s.step();
    expect(refusals(s)).toEqual([`${ship}:noPath`]);
    const state = s.world.get(ship, Vehicle);
    expect(state.task).toBe('none');
    expect(state.heldGoal).toBeNull();
    expect(state.moored).toBe(true);
    expect(state.mooring).toEqual(mooring);
    s.run(SAIL_TICKS);
    expect(s.world.has(scout, Position)).toBe(false); // boarded on its own, the ship still moored
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
  });

  it('sails to a shore however far down its sea and moors there', () => {
    const s = sim(7, undefined, islandMap({ height: TALL_MAP_H }));
    const { ship } = crewedShip(s, 20, 2);
    const far = { hx: EAST_SHORE_X + 1, hy: 2 * TALL_MAP_H - 2 };
    expect(distanceTo(anchorOf(s, ship), far)).toBeGreaterThan(OLD_WALK_RANGE_NODES);
    dock(s, ship, far.hx, far.hy);
    s.step();
    expect(refusals(s)).toEqual([]);
    sailOut(s, ship, LONG_SAIL_TICKS);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
    expect(distanceTo(anchorOf(s, ship), far)).toBe(DOOR_DISTANCE);
  });

  it('the mooring probe lights the shores a dock order reaches and nothing else', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const { ship } = crewedShip(s, 20, MID_ROW);
    const probe = s.mooringProbe(ship);
    if (probe === null) throw new Error('no probe for a ship');
    // Either shore within the door distance of the strait's sailable water, land side only.
    expect(probe.canMoor(EAST_SHORE_X + 1, MID_ROW)).toBe(true);
    expect(probe.canMoor(WEST_SHORE_X - 1, MID_ROW)).toBe(true);
    expect(probe.canMoor(EAST_SHORE_X, 2)).toBe(true);
    expect(probe.canMoor(24, MID_ROW)).toBe(false); // open water
    expect(probe.canMoor(EAST_SHORE_X + DOOR_DISTANCE + 3, MID_ROW)).toBe(false); // inland past the ring
    expect(probe.canMoor(-1, MID_ROW)).toBe(false);
    // Every lit node takes the order: the sail starts and the mooring is the node itself.
    for (const hy of [2, MID_ROW, 2 * MAP_H - 3]) {
      const t = sim();
      const crewed = crewedShip(t, 20, MID_ROW);
      dock(t, crewed.ship, EAST_SHORE_X + 1, hy);
      t.step();
      expect(refusals(t)).toEqual([]);
      expect(t.world.get(crewed.ship, Vehicle).mooring).toEqual({ hx: EAST_SHORE_X + 1, hy });
    }
    // The plain-data answer lights the same nodes under the same key.
    const answer = s.mooringAnswer(ship);
    if (answer === null) throw new Error('no answer for a ship');
    expect(answer.key).toBe(probe.key);
    for (let hy = -1; hy <= terrain.height; hy++) {
      for (let hx = -1; hx <= terrain.width; hx++) {
        expect(nodeSetHas(answer.spots, hx, hy)).toBe(probe.canMoor(hx, hy));
      }
    }
    // The same ship answers from the memo while the sea stays as it was, another vehicle coming
    // included; a land vehicle has no probe.
    expect(s.mooringProbe(ship)).toBe(probe);
    expect(s.mooringProbe(spawn(s, HANDCART, 4, 4))).toBeNull();
    expect(s.mooringProbe(ship)).toBe(probe);
  });

  it('the mooring probe keeps the basin past a gap the ship cannot pass dark, and lights a far shore', () => {
    const barred = sim(7, undefined, islandMap({ bar: true }));
    const { ship } = crewedShip(barred, WEST_SHORE_X + 3, 6);
    const probe = barred.mooringProbe(ship);
    if (probe === null) throw new Error('no probe for a ship');
    expect(probe.canMoor(EAST_SHORE_X + 1, 6)).toBe(true); // the north basin
    expect(probe.canMoor(EAST_SHORE_X + 1, 26)).toBe(false); // the south basin, past the gap
    const tall = sim(7, undefined, islandMap({ height: TALL_MAP_H }));
    const far = crewedShip(tall, 20, 2);
    const farProbe = tall.mooringProbe(far.ship);
    if (farProbe === null) throw new Error('no probe for a ship');
    expect(farProbe.canMoor(EAST_SHORE_X + 1, 2)).toBe(true);
    expect(farProbe.canMoor(EAST_SHORE_X + 1, 2 * TALL_MAP_H - 2)).toBe(true);
    // A ship under way keeps the probe: the shores hang on the sea it sails, not the node it lies on.
    dock(tall, far.ship, EAST_SHORE_X + 1, 2);
    sailOut(tall, far.ship);
    const terrain = tall.terrain;
    if (terrain === undefined) throw new Error('map missing');
    expect(mooringProbe(tall.world, ctxOf(tall), terrain, far.ship)).toBe(farProbe);
  });

  it('sails off a node that closed under it, out by the side still open', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const { ship } = crewedShip(s, 20, 4);
    // A blocker two nodes east: the ship's own node falls below its hull, its west side stays open.
    const blocker = s.world.create();
    s.world.add(blocker, Position, positionOfNode(22, 4));
    s.world.add(blocker, ResourceFootprint, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
    const clearance = vehicleClearance(s.world, ctxOf(s), terrain);
    expect(clearance.classOf(terrain.nodeAt(20, 4))).toBeLessThan(SHIP_SIZE);
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: ship, x: 24, y: 2 * MAP_H - 6 }));
    s.step();
    expect(refusals(s)).toEqual([]);
    expect(s.world.has(ship, VehicleDrive)).toBe(true);
  });

  it('darkens the shores past a strait a blocker narrowed below the hull, and refuses the sail there', () => {
    const s = sim(7, undefined, islandMap({ height: TALL_MAP_H }));
    const { ship } = crewedShip(s, 20, 2);
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const before = s.mooringProbe(ship);
    const south = { hx: EAST_SHORE_X + 1, hy: 2 * TALL_MAP_H - 2 };
    expect(before?.canMoor(south.hx, south.hy)).toBe(true);
    // A row of blockers across the strait's middle, one node short of either shore: the water stays one
    // body, but no node of the remaining gap holds a ship's clearance.
    for (let hx = WEST_SHORE_X + 2; hx <= EAST_SHORE_X - 2; hx++) {
      const blocker = s.world.create();
      s.world.add(blocker, Position, positionOfNode(hx, TALL_MAP_H));
      s.world.add(blocker, ResourceFootprint, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
    }
    const after = s.mooringProbe(ship);
    expect(after).not.toBe(before);
    expect(after?.canMoor(EAST_SHORE_X + 1, 2)).toBe(true);
    expect(after?.canMoor(south.hx, south.hy)).toBe(false);
    expect(s.world.verifyCaches()).toEqual([]);
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: ship, x: 24, y: 2 * TALL_MAP_H - 4 }));
    s.step();
    expect(refusals(s)).toEqual([`${ship}:noPath`]);
  });

  it('forgets the shore when stopped on the way to it', () => {
    const s = sim();
    const { ship } = crewedShip(s, 20, MID_ROW);
    dock(s, ship, EAST_SHORE_X + 1, MID_ROW);
    s.run(3);
    s.enqueue(playerCommand(P0, { kind: 'stopVehicle', vehicle: ship }));
    s.step();
    const state = s.world.get(ship, Vehicle);
    expect(state.task).toBe('interrupted');
    expect(state.mooring).toBeNull();
    expect(state.moored).toBe(false);
  });

  it("drowns the crew of a ship lost at sea and counts them among the owner's dead", () => {
    const s = sim();
    const { ship, riders } = crewedShip(s, 20, MID_ROW, 2);
    removeVehicle(s.world, ctxOf(s), ship, 'destroyed');
    for (const rider of riders) expect(s.world.isAlive(rider)).toBe(false);
    expect(playerTally(s.world, P0).humansDied).toBe(riders.length);
    const deaths = s.events.current().filter((ev) => ev.kind === 'settlerDied');
    expect(deaths).toHaveLength(riders.length);
  });

  it('survives a mid-strait save round trip and moors on the far shore after it', () => {
    const s = sim(11);
    const { ship } = crewedShip(s, WEST_SHORE_X + 4, 6, 2);
    dock(s, ship, EAST_SHORE_X + 1, 26);
    s.run(30);
    expect(s.world.has(ship, VehicleDrive)).toBe(true);
    const saved = serializeSaveGame(exportSaveGame(s));
    const restored = restoreSimulation(parseSaveGame(JSON.parse(saved)), {
      content: testContent(),
      map: islandMap(),
    });
    expect(restored.hashState()).toBe(s.hashState());
    restored.run(SAIL_TICKS);
    expect(restored.world.get(ship, Vehicle).moored).toBe(true);
    expect(restored.world.verifyCaches()).toEqual([]);
  });
});

describe('SendVehicle and DockVehicle', () => {
  const SHIP_ID = 4;

  it('drives the scripted ship like a goto and leaves ships with another id alone', () => {
    const goal = { hx: 24, hy: 6 };
    const s = sim(7, firing([{ opcode: 'SendVehicle', vehicleId: SHIP_ID, point: goal }]));
    const { ship } = crewedShip(s, 20, MID_ROW, 1, SHIP_ID);
    const { ship: other } = crewedShip(s, 24, 26, 1, SHIP_ID + 1);
    runLoadPass(s);
    expect(s.world.has(ship, VehicleDrive)).toBe(true);
    expect(s.world.has(other, VehicleDrive)).toBe(false);
    sailOut(s, ship);
    expect(anchorOf(s, ship)).toEqual(goal);
    expect(s.world.get(ship, Vehicle).moored).toBe(false);
  });

  it('docks the scripted ship at the shore point', () => {
    const point = { hx: EAST_SHORE_X + 1, hy: MID_ROW };
    const s = sim(7, firing([{ opcode: 'DockVehicle', vehicleId: SHIP_ID, point }]));
    const { ship } = crewedShip(s, 20, MID_ROW, 1, SHIP_ID);
    runLoadPass(s);
    expect(s.world.get(ship, Vehicle).task).toBe('docks');
    sailOut(s, ship);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
    expect(vehicleDoorNode(s.world, ctxOf(s), ship)).toEqual(point);
  });
});
