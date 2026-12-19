import type { RouteEnd } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Position,
  Settler,
  seatPassenger,
  Vehicle,
  VehicleDrive,
  VehicleRouteDriven,
  VehicleRouteMarch,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import { playerCommand, type Simulation } from '../../../src/index.js';
import { type HalfCellNode, hexDistance, nodeOfPosition } from '../../../src/nav/halfcell.js';
import type { MissionResultOp } from '../../../src/systems/missions/index.js';
import { ROUTE_POINT_REACH } from '../../../src/systems/orders/route-march.js';
import { boardRider, createVehicle } from '../../../src/systems/vehicles/index.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap, waterColumnMap } from '../../fixtures/terrain.js';
import {
  firingMission,
  MAP_NODES,
  PASS_TICKS,
  runLoadPass,
  scriptedSim,
  VIKING,
} from '../missions/support.js';

const OWNER = 2;
const GROUP = 55;
const HANDCART = 1;
const CATAPULT = 5;
const SCOUT = 27;
/** Three points far enough apart that none lies within reach of another. */
const START = { hx: 8, hy: 8 };
const CORNER = { hx: 36, hy: 8 };
const END = { hx: 36, hy: 36 };
const ROUTE = [START, CORNER, END];
/** Off the route, out of reach of its first point. */
const CAMP = { hx: 8, hy: 30 };
/** Long enough for a cart to drive the whole of {@link ROUTE} twice. */
const DRIVE_TICKS = 3000;
/** The water column of the banks map, in cells, and a point on each of its banks. */
const MAP_CELLS = 24;
const WATER_COLUMN = 12;
const NEAR_BANK = { hx: 8, hy: 30 };
const FAR_BANK = { hx: 40, hy: 8 };

function line(atEnd: RouteEnd, points: readonly HalfCellNode[] = ROUTE, reverse = false, peaceful = false) {
  return { opcode: 'SendVehicleAlongRoute', vehicleId: GROUP, points, reverse, atEnd, peaceful } as const;
}

/** A line that runs again on every pass. */
function repeating(op: MissionResultOp): MissionResultOp[] {
  return [op, { opcode: 'ActivateMission', missionIndex: 0 }];
}

function routeSim(results: readonly MissionResultOp[], map = grassNodeMap(MAP_NODES, MAP_NODES)): Simulation {
  return scriptedSim([firingMission(results)], undefined, map);
}

/** A vehicle of the group, its commander seated and inside unless `crewed` is false. */
function vehicle(sim: Simulation, at: HalfCellNode, type = HANDCART, crewed = true): Entity {
  const e = createVehicle(sim.world, ctxOf(sim), {
    vehicleType: type,
    x: at.hx,
    y: at.hy,
    tribe: VIKING,
    owner: OWNER,
    missionId: GROUP,
  });
  if (e === null) throw new Error('vehicle type not in the fixture');
  if (!crewed) return e;
  const before = new Set(sim.world.query(Settler));
  sim.enqueueSetup({ kind: 'spawnSettler', jobType: SCOUT, x: at.hx, y: at.hy, tribe: VIKING, owner: OWNER });
  sim.step();
  const rider = [...sim.world.query(Settler)].find((s) => !before.has(s));
  if (rider === undefined || !seatPassenger(sim.world, e, rider)) throw new Error('no commander');
  boardRider(sim.world, rider, e);
  return e;
}

function anchorOf(sim: Simulation, e: Entity): HalfCellNode {
  const at = sim.world.get(e, Position);
  return nodeOfPosition(at.x, at.y);
}

/** Step `sim` up to `ticks` and list the points `e` set out for, each once as it turned to it. */
function legsDriven(sim: Simulation, e: Entity, ticks: number, until: () => boolean = () => false): number[] {
  const legs: number[] = [];
  for (let tick = 0; tick < ticks && !until(); tick++) {
    const next = sim.world.tryGet(e, VehicleRouteMarch)?.next;
    if (next !== undefined && legs.at(-1) !== next) legs.push(next);
    sim.step();
  }
  return legs;
}

describe('a vehicle sent along a route', () => {
  it('drives the points in order, stays at the last, and is not sent again by the line', () => {
    const sim = routeSim(repeating(line('stay')));
    const cart = vehicle(sim, CAMP);
    runLoadPass(sim);
    const legs = legsDriven(sim, cart, DRIVE_TICKS, () => !sim.world.has(cart, VehicleRouteMarch));
    expect(legs).toEqual([0, 1, 2]);
    expect(hexDistance(anchorOf(sim, cart), END)).toBeLessThanOrEqual(ROUTE_POINT_REACH);
    expect(sim.world.get(cart, VehicleRouteDriven).points).toEqual(ROUTE);
    expect(legsDriven(sim, cart, 2 * PASS_TICKS)).toEqual([]);
  });

  it('drives from the last point back when the line reverses it', () => {
    const sim = routeSim([line('stay', ROUTE, true)]);
    const cart = vehicle(sim, CAMP);
    runLoadPass(sim);
    expect(sim.world.get(cart, VehicleRouteMarch).points).toEqual([END, CORNER, START]);
  });

  it('goes round again from the first point on a loop, and turns back on a route driven both ways', () => {
    const turns = (atEnd: RouteEnd): number[] => {
      const sim = routeSim([line(atEnd)]);
      const cart = vehicle(sim, CAMP);
      runLoadPass(sim);
      const legs: number[] = [];
      legs.push(...legsDriven(sim, cart, DRIVE_TICKS, () => legs.length >= 5));
      return legs.slice(0, 5);
    };
    expect(turns('loop')).toEqual([0, 1, 2, 0, 1]);
    expect(turns('backAndForth')).toEqual([0, 1, 2, 1, 0]);
  });

  it('turns to the next point within reach of one on the way, without stopping on it', () => {
    const sim = routeSim([line('stay')]);
    const cart = vehicle(sim, START);
    runLoadPass(sim);
    legsDriven(sim, cart, DRIVE_TICKS, () => sim.world.get(cart, VehicleRouteMarch).next === 2);
    const passed = hexDistance(anchorOf(sim, cart), CORNER);
    expect(passed).toBeGreaterThan(0);
    expect(passed).toBeLessThanOrEqual(ROUTE_POINT_REACH);
    expect(sim.world.has(cart, VehicleDrive)).toBe(true);
  });

  it('drives a siege vehicle on an attack-move and a cart on a plain goto', () => {
    const sim = routeSim([line('stay')]);
    const catapult = vehicle(sim, CAMP, CATAPULT);
    const cart = vehicle(sim, { hx: CAMP.hx + 8, hy: CAMP.hy });
    runLoadPass(sim);
    expect(sim.world.get(catapult, Vehicle).march?.goal).toEqual(START);
    expect(sim.world.get(cart, Vehicle).march).toBeNull();
    expect(sim.world.has(cart, VehicleDrive)).toBe(true);
  });

  it('drives a siege vehicle on a plain goto on a peaceful march', () => {
    const sim = routeSim([line('stay', ROUTE, false, true)]);
    const catapult = vehicle(sim, CAMP, CATAPULT);
    runLoadPass(sim);
    expect(sim.world.get(catapult, Vehicle).march).toBeNull();
    expect(sim.world.has(catapult, VehicleDrive)).toBe(true);
  });

  it('leaves a vehicle on the march where it is when the line runs again, and starts the ones it adds', () => {
    const sim = routeSim(repeating(line('stay')));
    const first = vehicle(sim, START);
    runLoadPass(sim);
    legsDriven(sim, first, DRIVE_TICKS, () => sim.world.get(first, VehicleRouteMarch).next === 2);
    const added = vehicle(sim, START);
    sim.run(2 * PASS_TICKS);
    expect(sim.world.get(first, VehicleRouteMarch).next).toBe(2);
    expect(sim.world.get(added, VehicleRouteMarch).next).toBeLessThan(2);
  });

  it('ends when the player stops the vehicle or sends it elsewhere', () => {
    for (const order of ['stopVehicle', 'moveVehicle'] as const) {
      const sim = routeSim([line('loop')]);
      const cart = vehicle(sim, CAMP);
      runLoadPass(sim);
      sim.run(PASS_TICKS);
      const command =
        order === 'stopVehicle'
          ? { kind: order, vehicle: cart }
          : { kind: order, vehicle: cart, x: CAMP.hx, y: CAMP.hy };
      sim.enqueue(playerCommand(OWNER, command));
      sim.run(PASS_TICKS);
      expect(sim.world.has(cart, VehicleRouteMarch), order).toBe(false);
    }
  });

  it('passes by a point no way leads to, without a note to its owner', () => {
    const map = waterColumnMap(MAP_CELLS, MAP_CELLS, WATER_COLUMN);
    const sim = routeSim([line('stay', [START, FAR_BANK, NEAR_BANK])], map);
    const cart = vehicle(sim, START);
    runLoadPass(sim);
    let refused = 0;
    const legs = legsDriven(sim, cart, DRIVE_TICKS, () => {
      refused += sim.events.current().filter((ev) => ev.kind === 'vehicleMoveRefused').length;
      return !sim.world.has(cart, VehicleRouteMarch);
    });
    expect(legs).toEqual([0, 1, 2]);
    expect(refused).toBe(0);
    expect(hexDistance(anchorOf(sim, cart), NEAR_BANK)).toBeLessThanOrEqual(ROUTE_POINT_REACH);
    expect(sim.world.has(cart, VehicleRouteDriven)).toBe(true);
  });

  it('sends no vehicle nobody commands, refused once per line', () => {
    const sim = routeSim([line('loop')]);
    const cart = vehicle(sim, CAMP, HANDCART, false);
    runLoadPass(sim);
    let refused = sim.events.current().filter((ev) => ev.kind === 'vehicleMoveRefused').length;
    for (let tick = 0; tick < PASS_TICKS; tick++) {
      sim.step();
      refused += sim.events.current().filter((ev) => ev.kind === 'vehicleMoveRefused').length;
    }
    expect(refused).toBe(1);
    expect(sim.world.has(cart, VehicleRouteMarch)).toBe(false);
    expect(sim.world.has(cart, VehicleDrive)).toBe(false);
  });
});
