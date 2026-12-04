import { describe, expect, it } from 'vitest';
import {
  Building,
  CargoRun,
  Carrying,
  Position,
  Rider,
  Settler,
  Stance,
  Stockpile,
  seatPassenger,
  Vehicle,
  VehicleDrive,
  VehicleStock,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  halfCellMapFromCells,
  parseSaveGame,
  playerCommand,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
} from '../../../src/index.js';
import { SUCCESSFUL_IF } from '../../../src/systems/missions/index.js';
import { MILITARY_MODE } from '../../../src/systems/readviews/stances.js';
import { VEHICLE_CARGO_SEARCH_RADIUS } from '../../../src/systems/settlers/drives/economy/index.js';
import { MAX_GROUND_STACK, seatStockOf, stockCapacity } from '../../../src/systems/stores/index.js';
import { boardRider, createVehicle } from '../../../src/systems/vehicles/index.js';
import {
  clearVehicleWanted,
  setVehicleWanted,
  stockVehicleGoods,
  tradeVehicleStock,
} from '../../../src/systems/vehicles/stock.js';
import { placing } from '../../fixtures/buildings.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassNodeMap, waterColumnMap } from '../../fixtures/terrain.js';
import { LOAD_PASS } from '../missions/support.js';

/**
 * The cargo of docs/formats/VEHICLES.md "Cargo": the wanted-amount orders and their clamps, the attached
 * carrier fetching from a loose pile, a house and beyond the door radius, its flush into a store, the
 * dish alias, the addgoods and script paths, and a save round trip with a booking in flight.
 */

const VIKING = 1;
const P0 = 0;
const HANDCART = 1;
const HANDCART_SLOTS = 15;
const CARRIER = 24;
const SCOUT = 27;
const SOLDIER = 31;
const SMITH = 13;
const HEADQUARTERS = 1;
const WOOD = 1;
const PLANK = 2;
const FOOD_SIMPLE = 3;
const BREAD = 7;
const STONE = 4;
const MAP_NODES = 120;
const CART_AT = { hx: 20, hy: 20 };
/** A carrier's round trip to a source four nodes from the door beside the cart at its nine ticks a
 *  node, with the pickup and pileup clips: one unit a trip. */
const TRIP_TICKS = 120;
const SOURCE_AT_HX = 24;
/** The source piles and houses stand this far east of the cart's door. */
const SOURCE_AT = { hx: SOURCE_AT_HX, hy: 20 };
/** A workplace whose recipe consumes wood, so its shelf would take a unit a general delivery brings. */
const SAWMILL = 2;
/** The fixture's bakery, the one house that keeps bread. */
const KITCHEN = 21;
/** A headquarters farther from the cart's door than the sawmill, still within the cargo search radius. */
const STORE_BEYOND_SAWMILL_AT = { hx: SOURCE_AT_HX + 12, hy: 20 };
/** Food a home holds, which a cargo hand leaves there. */
const HOME_FOOD = 5;
/** A house beyond the cargo search radius of the cart's door. */
const FAR_HOUSE_AT = { hx: CART_AT.hx + VEHICLE_CARGO_SEARCH_RADIUS + 20, hy: 20 };
const SHIP_SMALL = 3;
const GRASS = 0;
const WATER = 1;
/** A square map, grass up to its sea on the east from {@link SEA_CELL} on. */
const SHORE_CELLS = 16;
const SEA_CELL = 10;
/** More than the ground stack of one tile, so the heap spreads. */
const HOLD_UNITS = 12;
const HAND_ROWS = [12, 14, 16];
const BOARD_TICKS = 300;
const UNLOAD_TICKS = 2000;

function sim(seed = 3): Simulation {
  const s = new Simulation({ seed, content: testContent(), map: grassNodeMap(MAP_NODES, MAP_NODES) });
  s.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  return s;
}

function spawnCart(
  s: Simulation,
  at = CART_AT,
  goods?: { good: number; amount: number }[],
  vehicleType = HANDCART,
): Entity {
  const e = createVehicle(s.world, ctxOf(s), {
    vehicleType,
    x: at.hx,
    y: at.hy,
    tribe: VIKING,
    owner: P0,
    ...(goods === undefined ? {} : { goods }),
  });
  if (e === null) throw new Error('handcart not in the fixture');
  return e;
}

function spawnSettler(s: Simulation, x: number, y: number, jobType = CARRIER): Entity {
  s.enqueueSetup({ kind: 'spawnSettler', jobType, x, y, tribe: VIKING, owner: P0 });
  s.step();
  let last: Entity | undefined;
  for (const e of s.world.query(Settler)) last = e;
  if (last === undefined) throw new Error('settler missing');
  return last;
}

function attachCarrier(s: Simulation, cart: Entity, at = { hx: 22, hy: 20 }): Entity {
  const carrier = spawnSettler(s, at.hx, at.hy);
  s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: carrier, vehicle: cart }));
  s.step();
  return carrier;
}

function dropPile(s: Simulation, good: number, at: { hx: number; hy: number }, amount: number): void {
  s.enqueueSetup({ kind: 'dropGood', good, x: at.hx, y: at.hy, amount });
  s.step();
}

/** The wood a headquarters is placed holding when a test names no goods of its own. */
const HQ_START_WOOD = 10;

function placeHq(
  s: Simulation,
  at: { hx: number; hy: number },
  goods?: readonly { good: number; amount: number }[],
  buildingType = HEADQUARTERS,
): Entity {
  const held = goods ?? (buildingType === HEADQUARTERS ? [{ good: WOOD, amount: HQ_START_WOOD }] : []);
  s.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(s.content, buildingType, VIKING),
    x: at.hx,
    y: at.hy,
    owner: P0,
    force: true,
    initialGoods: held,
  });
  s.step();
  const houses = [...s.world.query(Building)];
  const house = houses[houses.length - 1];
  if (house === undefined) throw new Error('house missing');
  return house;
}

function want(s: Simulation, vehicle: Entity, goodType: number, amount: number): void {
  s.enqueue(playerCommand(P0, { kind: 'setVehicleWanted', vehicle, goodType, amount }));
  s.step();
}

function line(
  s: Simulation,
  vehicle: Entity,
  good: number,
): { current: number; wanted: number; reserved: number } {
  const l = s.world.get(vehicle, VehicleStock).lines.get(good);
  return l === undefined ? { current: 0, wanted: 0, reserved: 0 } : { ...l };
}

function pileAmount(s: Simulation, good: number): number {
  let total = 0;
  for (const e of s.world.query(Stockpile, Position)) {
    if (!s.world.has(e, Building)) total += s.world.get(e, Stockpile).amounts.get(good) ?? 0;
  }
  return total;
}

function crewRefusals(s: Simulation): string[] {
  return s.events
    .current()
    .flatMap((ev) => (ev.kind === 'vehicleCrewRefused' ? [`${ev.entity}:${ev.reason}`] : []));
}

describe('the wanted-amount orders', () => {
  it('clamps m to the budget over every good, floors it at 0, and n clears every line', () => {
    const s = sim();
    const cart = spawnCart(s);
    attachCarrier(s, cart);
    want(s, cart, WOOD, 10);
    want(s, cart, PLANK, 10);
    expect(line(s, cart, WOOD).wanted).toBe(10);
    expect(line(s, cart, PLANK).wanted).toBe(HANDCART_SLOTS - 10);
    want(s, cart, WOOD, -3);
    expect(line(s, cart, WOOD).wanted).toBe(0);
    want(s, cart, WOOD, 4);
    s.enqueue(playerCommand(P0, { kind: 'clearVehicleWanted', vehicle: cart }));
    s.step();
    expect(line(s, cart, WOOD).wanted).toBe(0);
    expect(line(s, cart, PLANK).wanted).toBe(0);
    expect(crewRefusals(s)).toEqual([]);
  });

  it('books a dish under its edible and ignores a good the type cannot carry', () => {
    const s = sim();
    const cart = spawnCart(s);
    expect(setVehicleWanted(s.world, cart, s.content, BREAD, 2)).toBe(true);
    expect(line(s, cart, FOOD_SIMPLE).wanted).toBe(2);
    expect(setVehicleWanted(s.world, cart, s.content, STONE, 2)).toBe(false);
    expect(s.world.get(cart, VehicleStock).lines.has(STONE)).toBe(false);
  });

  it('notes vehicleNoCarrier only while nobody works the hold; a commander of any trade does', () => {
    const s = sim();
    const cart = spawnCart(s);
    want(s, cart, WOOD, 3);
    expect(crewRefusals(s)).toEqual([`${cart}:noCarrier`]);
    const scout = spawnSettler(s, 24, 20, SCOUT);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: scout, vehicle: cart }));
    s.step();
    s.enqueue(playerCommand(P0, { kind: 'clearVehicleWanted', vehicle: cart }));
    s.step();
    expect(crewRefusals(s)).toEqual([]);
    expect(line(s, cart, WOOD).wanted).toBe(0);
  });
});

describe('the commander as cargo hand', () => {
  it('steps the commander out of its parked cart to fetch what the player asks for from a house nearby', () => {
    const s = sim();
    const cart = spawnCart(s);
    const hq = placeHq(s, SOURCE_AT);
    const commander = spawnSettler(s, 22, 20, SCOUT);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: commander, vehicle: cart }));
    s.step();
    boardRider(s.world, commander, cart);
    want(s, cart, WOOD, 2);
    expect(crewRefusals(s)).toEqual([]);
    s.run(TRIP_TICKS * 2);
    expect(line(s, cart, WOOD)).toEqual({ current: 2, wanted: 2, reserved: 2 });
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HQ_START_WOOD - 2);
    expect(s.world.has(commander, Carrying)).toBe(false);
  });

  it('delivers an unloaded unit to a store nearby even from a DEFEND stance', () => {
    const s = sim();
    const cart = spawnCart(s, CART_AT, [{ good: WOOD, amount: 2 }]);
    const hq = placeHq(s, SOURCE_AT);
    const scout = spawnSettler(s, 22, 20, SCOUT);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: scout, vehicle: cart }));
    s.enqueue(playerCommand(P0, { kind: 'setStance', entity: scout, mode: MILITARY_MODE.DEFEND }));
    s.step();
    s.enqueue(playerCommand(P0, { kind: 'clearVehicleWanted', vehicle: cart }));
    s.run(TRIP_TICKS * 3);
    expect(line(s, cart, WOOD)).toEqual({ current: 0, wanted: 0, reserved: 0 });
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HQ_START_WOOD + 2);
    expect(s.world.has(scout, Carrying)).toBe(false);
  });

  it('keeps the commander aboard while its cart drives, then lets a request nobody can fill lapse', () => {
    const s = sim();
    const cart = spawnCart(s);
    const scout = spawnSettler(s, 22, 20, SCOUT);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: scout, vehicle: cart }));
    s.step();
    boardRider(s.world, scout, cart);
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: cart, x: CART_AT.hx - 10, y: CART_AT.hy }));
    s.step();
    want(s, cart, PLANK, 2);
    while (s.world.has(cart, VehicleDrive)) {
      expect(s.world.has(scout, Position)).toBe(false);
      s.step();
    }
    s.run(TRIP_TICKS);
    // Parked, it steps out for the planks, finds none anywhere, drops the request and boards again.
    expect(line(s, cart, PLANK)).toEqual({ current: 0, wanted: 0, reserved: 0 });
    expect(s.world.has(scout, Position)).toBe(false);
  });

  it('keeps a request nobody can fill while a smith commands, waiting as a carrier does', () => {
    const s = sim();
    const cart = spawnCart(s);
    const smith = spawnSettler(s, 22, 20, SMITH);
    if (!seatPassenger(s.world, cart, smith)) throw new Error('no seat');
    boardRider(s.world, smith, cart);
    want(s, cart, PLANK, 2);
    s.run(TRIP_TICKS);
    expect(line(s, cart, PLANK)).toEqual({ current: 0, wanted: 2, reserved: 0 });
  });

  it('fetches what the commander can find and drops the rest of the request', () => {
    const s = sim();
    const cart = spawnCart(s);
    dropPile(s, WOOD, SOURCE_AT, 2);
    const commander = spawnSettler(s, 22, 20, SCOUT);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: commander, vehicle: cart }));
    s.step();
    boardRider(s.world, commander, cart);
    want(s, cart, WOOD, 5);

    s.run(4 * TRIP_TICKS);

    expect(line(s, cart, WOOD)).toEqual({ current: 2, wanted: 2, reserved: 2 });
    expect(s.world.has(commander, Carrying)).toBe(false);
  });

  it('anchors a fighter commander where it steps out, so the trip does not end in a walk to where it boarded', () => {
    const content = testContent();
    const soldierCrew = {
      ...content,
      vehicles: content.vehicles.map((v) =>
        v.typeId === HANDCART ? { ...v, passengerJobs: [...v.passengerJobs, SOLDIER] } : v,
      ),
    };
    const s = new Simulation({ seed: 3, content: soldierCrew, map: grassNodeMap(MAP_NODES, MAP_NODES) });
    s.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const cart = spawnCart(s);
    const hq = placeHq(s, SOURCE_AT);
    const soldier = spawnSettler(s, 22, 20, SOLDIER);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: soldier, vehicle: cart }));
    s.step();
    boardRider(s.world, soldier, cart);
    // Where it boarded before the vehicle carried it here.
    const boardedAt = s.terrain?.nodeAtClamped(CART_AT.hx, CART_AT.hy + 80) ?? null;
    s.world.mut(soldier, Stance).anchorCell = boardedAt;
    want(s, cart, WOOD, 2);

    expect(s.world.has(soldier, Position)).toBe(true);
    const anchor = s.world.get(soldier, Stance).anchorCell;
    expect(anchor).not.toBe(boardedAt);
    s.run(TRIP_TICKS * 2);

    expect(line(s, cart, WOOD)).toEqual({ current: 2, wanted: 2, reserved: 2 });
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HQ_START_WOOD - 2);
    expect(s.world.get(soldier, Stance).anchorCell).toBe(anchor);
  });

  it('takes no food out of a home', () => {
    const content = testContent();
    const homes = {
      ...content,
      buildings: content.buildings.map((b) =>
        b.typeId === HEADQUARTERS ? { ...b, kind: 'home' as const } : b,
      ),
    };
    const s = new Simulation({ seed: 3, content: homes, map: grassNodeMap(MAP_NODES, MAP_NODES) });
    s.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const cart = spawnCart(s);
    const home = placeHq(s, SOURCE_AT, [{ good: FOOD_SIMPLE, amount: HOME_FOOD }]);
    const commander = spawnSettler(s, 22, 20, SCOUT);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: commander, vehicle: cart }));
    s.step();
    boardRider(s.world, commander, cart);
    want(s, cart, FOOD_SIMPLE, 2);

    s.run(2 * TRIP_TICKS);

    expect(line(s, cart, FOOD_SIMPLE)).toEqual({ current: 0, wanted: 0, reserved: 0 });
    expect(s.world.get(home, Stockpile).amounts.get(FOOD_SIMPLE)).toBe(HOME_FOOD);
  });

  it('sets unloaded goods on the ground at the door when no store stands near it', () => {
    const s = sim();
    const cart = spawnCart(s, CART_AT, [{ good: WOOD, amount: 2 }]);
    const hq = placeHq(s, FAR_HOUSE_AT);
    const scout = spawnSettler(s, 22, 20, SCOUT);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: scout, vehicle: cart }));
    s.step();
    boardRider(s.world, scout, cart);
    s.enqueue(playerCommand(P0, { kind: 'clearVehicleWanted', vehicle: cart }));
    s.run(TRIP_TICKS * 2);
    expect(line(s, cart, WOOD)).toEqual({ current: 0, wanted: 0, reserved: 0 });
    expect(pileAmount(s, WOOD)).toBe(2);
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HQ_START_WOOD);
    // With nothing left to move the scout steps back in.
    expect(s.world.has(scout, Position)).toBe(false);
  });
});

describe('the carrier rung', () => {
  it('fetches a wanted good from a loose pile near the door, one unit a trip, and books each unit', () => {
    const s = sim();
    const cart = spawnCart(s);
    const carrier = attachCarrier(s, cart);
    dropPile(s, WOOD, SOURCE_AT, 5);
    want(s, cart, WOOD, 2);
    s.run(TRIP_TICKS * 2);
    expect(line(s, cart, WOOD)).toEqual({ current: 2, wanted: 2, reserved: 2 });
    expect(pileAmount(s, WOOD)).toBe(3);
    expect(s.world.has(carrier, Carrying)).toBe(false);
    expect(s.world.has(carrier, CargoRun)).toBe(false);
    expect(s.world.get(carrier, Rider)).toEqual({ vehicle: cart, boarding: false, leaving: null });
  });

  it('fetches from a house holding the good when no pile lies near the door', () => {
    const s = sim();
    const cart = spawnCart(s);
    attachCarrier(s, cart);
    const hq = placeHq(s, SOURCE_AT);
    want(s, cart, WOOD, 3);
    s.run(TRIP_TICKS * 3);
    expect(line(s, cart, WOOD)).toEqual({ current: 3, wanted: 3, reserved: 3 });
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HQ_START_WOOD - 3);
  });

  it('fills the hold to its budget and no further, then rests at the door', () => {
    const s = sim();
    const cart = spawnCart(s);
    const carrier = attachCarrier(s, cart);
    const PILES = 4;
    for (let i = 0; i < PILES; i++)
      dropPile(s, WOOD, { hx: SOURCE_AT.hx, hy: SOURCE_AT.hy + i * 2 }, MAX_GROUND_STACK);
    want(s, cart, WOOD, HANDCART_SLOTS);
    s.run(TRIP_TICKS * (HANDCART_SLOTS + 1));
    expect(line(s, cart, WOOD)).toEqual({
      current: HANDCART_SLOTS,
      wanted: HANDCART_SLOTS,
      reserved: HANDCART_SLOTS,
    });
    expect(pileAmount(s, WOOD)).toBe(PILES * MAX_GROUND_STACK - HANDCART_SLOTS);
    expect(s.world.has(carrier, Carrying)).toBe(false);
  });

  it('serves the edible line from a pile of the edible when the player asked for the dish', () => {
    const s = sim();
    const cart = spawnCart(s);
    attachCarrier(s, cart);
    dropPile(s, FOOD_SIMPLE, SOURCE_AT, 4);
    want(s, cart, BREAD, 2);
    s.run(TRIP_TICKS * 2);
    expect(line(s, cart, FOOD_SIMPLE)).toEqual({ current: 2, wanted: 2, reserved: 2 });
  });

  it("fills the edible line with a bakery's bread", () => {
    const s = sim();
    const cart = spawnCart(s);
    attachCarrier(s, cart);
    const kitchen = placeHq(s, SOURCE_AT, [{ good: BREAD, amount: 4 }], KITCHEN);
    want(s, cart, FOOD_SIMPLE, 2);
    s.run(TRIP_TICKS * 2);
    expect(line(s, cart, FOOD_SIMPLE)).toEqual({ current: 2, wanted: 2, reserved: 2 });
    expect(s.world.get(kitchen, Stockpile).amounts.get(BREAD)).toBe(2);
  });

  it('flushes a hold booked past its wanted amount into the nearest store, a unit a trip', () => {
    const s = sim();
    const cart = spawnCart(s, CART_AT, [{ good: WOOD, amount: 3 }]);
    // A loaded spawn asks for its cargo the way the loader's stow does; the `n` order makes it surplus.
    expect(line(s, cart, WOOD)).toEqual({ current: 3, wanted: 3, reserved: 3 });
    clearVehicleWanted(s.world, cart);
    expect(line(s, cart, WOOD)).toEqual({ current: 3, wanted: 0, reserved: 3 });
    const hq = placeHq(s, SOURCE_AT);
    attachCarrier(s, cart);
    s.run(TRIP_TICKS * 3);
    expect(line(s, cart, WOOD)).toEqual({ current: 0, wanted: 0, reserved: 0 });
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HQ_START_WOOD + 3);
  });

  it('sets a flushed unit on the ground at the door when nothing stores it', () => {
    const s = sim();
    const cart = spawnCart(s, CART_AT, [{ good: WOOD, amount: 1 }]);
    clearVehicleWanted(s.world, cart);
    attachCarrier(s, cart);
    s.run(TRIP_TICKS);
    expect(line(s, cart, WOOD)).toEqual({ current: 0, wanted: 0, reserved: 0 });
    expect(pileAmount(s, WOOD)).toBe(1);
  });

  it('unloads into a warehouse or headquarters, never onto a nearer workplace shelf', () => {
    const s = sim();
    const cart = spawnCart(s, CART_AT, [{ good: WOOD, amount: 1 }]);
    clearVehicleWanted(s.world, cart);
    const sawmill = placeHq(s, SOURCE_AT, undefined, SAWMILL);
    const hq = placeHq(s, STORE_BEYOND_SAWMILL_AT);
    attachCarrier(s, cart);
    s.run(TRIP_TICKS * 2);
    expect(line(s, cart, WOOD).current).toBe(0);
    expect(s.world.get(sawmill, Stockpile).amounts.get(WOOD) ?? 0).toBe(0);
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HQ_START_WOOD + 1);
  });

  it('sets unloaded goods on the ground when only a workplace would take them', () => {
    const s = sim();
    const cart = spawnCart(s, CART_AT, [{ good: WOOD, amount: 1 }]);
    clearVehicleWanted(s.world, cart);
    const sawmill = placeHq(s, SOURCE_AT, undefined, SAWMILL);
    attachCarrier(s, cart);
    s.run(TRIP_TICKS);
    expect(line(s, cart, WOOD).current).toBe(0);
    expect(s.world.get(sawmill, Stockpile).amounts.get(WOOD) ?? 0).toBe(0);
    expect(pileAmount(s, WOOD)).toBe(1);
  });

  it('gives a booking back when the carrier is detached mid-walk, leaving the unit on its back', () => {
    const s = sim();
    const cart = spawnCart(s);
    const carrier = attachCarrier(s, cart);
    dropPile(s, WOOD, SOURCE_AT, 1);
    want(s, cart, WOOD, 1);
    for (let tick = 0; tick < TRIP_TICKS && !s.world.has(carrier, CargoRun); tick++) s.step();
    expect(s.world.get(carrier, CargoRun)).toEqual({ vehicle: cart, goodType: WOOD, direction: 'load' });
    expect(line(s, cart, WOOD).reserved).toBe(1);
    s.enqueue(playerCommand(P0, { kind: 'detachFromVehicle', entity: carrier }));
    s.step();
    expect(s.world.has(carrier, CargoRun)).toBe(false);
    expect(line(s, cart, WOOD)).toEqual({ current: 0, wanted: 1, reserved: 0 });
    expect(s.world.get(carrier, Carrying)).toEqual({ goodType: WOOD, amount: 1 });
  });

  it('gives a booking back when the carrier loses its seat outside an order', () => {
    const s = sim();
    const cart = spawnCart(s);
    const carrier = attachCarrier(s, cart);
    dropPile(s, WOOD, SOURCE_AT, 1);
    want(s, cart, WOOD, 1);
    for (let tick = 0; tick < TRIP_TICKS && !s.world.has(carrier, CargoRun); tick++) s.step();
    expect(line(s, cart, WOOD).reserved).toBe(1);
    // A seat dropped with no release (a transform's reseat past the new capacity): the rider pass frees it.
    const seats = s.world.mut(cart, Vehicle).passengers;
    seats[seats.findIndex((seat) => seat?.entity === carrier)] = null;
    s.step();
    expect(s.world.has(carrier, Rider)).toBe(false);
    expect(s.world.has(carrier, CargoRun)).toBe(false);
    expect(line(s, cart, WOOD).reserved).toBe(0);
  });

  it('boards a carrier asked in mid-trip with empty hands and its booking given back', () => {
    const s = sim();
    const cart = spawnCart(s);
    const carrier = attachCarrier(s, cart);
    dropPile(s, WOOD, SOURCE_AT, 1);
    want(s, cart, WOOD, 3);
    for (let tick = 0; tick < TRIP_TICKS && !s.world.has(carrier, CargoRun); tick++) s.step();
    expect(s.world.get(carrier, CargoRun).direction).toBe('load');
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: cart, x: CART_AT.hx - 6, y: CART_AT.hy }));
    for (let tick = 0; tick < 4 * TRIP_TICKS && s.world.has(carrier, Position); tick++) s.step();
    expect(s.world.has(carrier, Position)).toBe(false);
    expect(s.world.has(carrier, CargoRun)).toBe(false);
    expect(s.world.has(carrier, Carrying)).toBe(false);
    // The unit fetched before the ask went into the hold; nothing stays booked for a rider aboard.
    expect(line(s, cart, WOOD).reserved).toBe(line(s, cart, WOOD).current);
  });

  it('ignores a source across the water and keeps its seat, the hold waiting unbooked', () => {
    const s = new Simulation({
      seed: 3,
      content: testContent(),
      // Cells: a 120 x 60 node map split by water at node column 40, the pile on the far bank.
      map: waterColumnMap(MAP_NODES / 2, MAP_NODES / 4, 20),
    });
    s.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const cart = spawnCart(s);
    const carrier = attachCarrier(s, cart);
    dropPile(s, WOOD, { hx: 100, hy: 20 }, 3);
    want(s, cart, WOOD, 1);
    s.run(TRIP_TICKS);
    expect(s.world.get(carrier, Rider)).toEqual({ vehicle: cart, boarding: false, leaving: null });
    expect(s.events.current().some((ev) => ev.kind === 'settlerLost')).toBe(false);
    expect(line(s, cart, WOOD)).toEqual({ current: 0, wanted: 1, reserved: 0 });
    expect(pileAmount(s, WOOD)).toBe(3);
  });

  it('fetches from the pile with the shorter walk from the door, not the shorter line across a river', () => {
    const FORD_ROWS = 2;
    /** East of the river at node column 60, twelve rows above its ford. */
    const cartAt = { hx: 66, hy: 44 };
    const across = { hx: 54, hy: 44 };
    const upTheBank = { hx: 86, hy: 44 };
    const fetchedFrom = (confined: boolean): string => {
      const s = new Simulation({
        seed: 3,
        content: testContent(),
        map: waterColumnMap(MAP_NODES / 2, MAP_NODES / 4, 30, FORD_ROWS),
      });
      s.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
      s.enqueueSetup({ kind: 'setSignpostNavigation', enabled: confined });
      const cart = spawnCart(s, cartAt);
      attachCarrier(s, cart, { hx: cartAt.hx + 2, hy: cartAt.hy });
      dropPile(s, WOOD, across, 1);
      dropPile(s, WOOD, upTheBank, 1);
      want(s, cart, WOOD, 1);
      s.run(TRIP_TICKS * 6);
      expect(line(s, cart, WOOD)).toEqual({ current: 1, wanted: 1, reserved: 1 });
      const left = [...s.world.query(Stockpile, Position)].filter(
        (e) => !s.world.has(e, Building) && (s.world.get(e, Stockpile).amounts.get(WOOD) ?? 0) > 0,
      );
      return left
        .map((e) => (s.world.get(e, Position).x > s.world.get(cart, Position).x ? 'east' : 'west'))
        .join();
    };
    expect(fetchedFrom(true)).toBe('west');
    // With no walk measured the line decides, and the pile across the river goes first.
    expect(fetchedFrom(false)).toBe('east');
  });

  it('drops the booking at the door when the request was cleared meanwhile and places the unit elsewhere', () => {
    const s = sim();
    const cart = spawnCart(s);
    const carrier = attachCarrier(s, cart);
    const hq = placeHq(s, { hx: 20, hy: 26 });
    dropPile(s, WOOD, SOURCE_AT, 1);
    want(s, cart, WOOD, 1);
    for (let tick = 0; tick < TRIP_TICKS && !s.world.has(carrier, CargoRun); tick++) s.step();
    expect(line(s, cart, WOOD).reserved).toBe(1);
    s.enqueue(playerCommand(P0, { kind: 'clearVehicleWanted', vehicle: cart }));
    s.step();
    s.run(TRIP_TICKS * 3);
    expect(line(s, cart, WOOD)).toEqual({ current: 0, wanted: 0, reserved: 0 });
    expect(s.world.has(carrier, CargoRun)).toBe(false);
    expect(s.world.has(carrier, Carrying)).toBe(false);
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HQ_START_WOOD + 1);
    expect(s.world.get(carrier, Rider)).toEqual({ vehicle: cart, boarding: false, leaving: null });
  });

  it('walks a stale booking down a trip at a time with nothing aboard', () => {
    const s = sim();
    const cart = spawnCart(s);
    attachCarrier(s, cart);
    s.world.mut(cart, VehicleStock).lines.set(WOOD, { current: 0, wanted: 0, reserved: 2 });
    s.run(TRIP_TICKS);
    expect(line(s, cart, WOOD)).toEqual({ current: 0, wanted: 0, reserved: 0 });
    expect(pileAmount(s, WOOD)).toBe(0);
  });

  it('lets a rider of another trade holding a load deliver it before it stands at the door', () => {
    const s = sim();
    const cart = spawnCart(s);
    const hq = placeHq(s, SOURCE_AT);
    const scout = spawnSettler(s, 30, 20, SCOUT);
    s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: scout, vehicle: cart }));
    s.step();
    s.world.add(scout, Carrying, { goodType: WOOD, amount: 1 });
    s.run(TRIP_TICKS * 2);
    expect(s.world.has(scout, Carrying)).toBe(false);
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(HQ_START_WOOD + 1);
    expect(s.world.get(scout, Rider)).toEqual({ vehicle: cart, boarding: false, leaving: null });
    expect(line(s, cart, WOOD)).toEqual({ current: 0, wanted: 0, reserved: 0 });
  });

  it('survives a save with a booking in flight and finishes the trip after the restore', () => {
    const s = sim();
    const cart = spawnCart(s);
    const carrier = attachCarrier(s, cart);
    dropPile(s, WOOD, SOURCE_AT, 2);
    want(s, cart, WOOD, 1);
    for (let tick = 0; tick < TRIP_TICKS && !s.world.has(carrier, CargoRun); tick++) s.step();
    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(s)))), {
      content: testContent(),
      map: grassNodeMap(MAP_NODES, MAP_NODES),
    });
    expect(restored.hashState()).toBe(s.hashState());
    expect(restored.world.get(carrier, CargoRun)).toEqual({
      vehicle: cart,
      goodType: WOOD,
      direction: 'load',
    });
    restored.run(TRIP_TICKS);
    s.run(TRIP_TICKS);
    expect(line(restored, cart, WOOD)).toEqual({ current: 1, wanted: 1, reserved: 1 });
    expect(restored.hashState()).toBe(s.hashState());
  });
});

describe('a moored ship unloading beside a full warehouse', () => {
  it('empties the hold onto the ground, where the seat still counts it, and no hand keeps a unit', () => {
    const typeIds = new Array<number>(SHORE_CELLS * SHORE_CELLS).fill(GRASS);
    for (let row = 0; row < SHORE_CELLS; row++)
      for (let col = SEA_CELL; col < SHORE_CELLS; col++) typeIds[row * SHORE_CELLS + col] = WATER;
    const s = new Simulation({
      seed: 3,
      content: testContent(),
      map: halfCellMapFromCells({ width: SHORE_CELLS, height: SHORE_CELLS, typeIds }),
    });
    s.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const hq = placeHq(s, { hx: 8, hy: 8 });
    const capacity = stockCapacity(s.world, ctxOf(s), hq, WOOD);
    s.world.mut(hq, Stockpile).amounts.set(WOOD, capacity);
    const ship = spawnCart(s, { hx: 22, hy: 8 }, [{ good: WOOD, amount: HOLD_UNITS }], SHIP_SMALL);
    const hands = HAND_ROWS.map((y) => {
      const hand = spawnSettler(s, 12, y);
      s.enqueue(playerCommand(P0, { kind: 'attachToVehicle', entity: hand, vehicle: ship }));
      s.enqueue(playerCommand(P0, { kind: 'boardVehicle', entity: hand }));
      return hand;
    });
    s.run(BOARD_TICKS);
    expect(line(s, ship, WOOD).current).toBe(HOLD_UNITS);
    expect(s.world.get(ship, Vehicle).moored).toBe(true);
    want(s, ship, WOOD, 0);
    s.run(UNLOAD_TICKS);
    expect(line(s, ship, WOOD)).toEqual({ current: 0, wanted: 0, reserved: 0 });
    expect(pileAmount(s, WOOD)).toBe(HOLD_UNITS);
    expect(s.world.get(hq, Stockpile).amounts.get(WOOD)).toBe(capacity);
    expect(seatStockOf(s.world, P0).units(WOOD)).toBe(capacity + HOLD_UNITS);
    expect(hands.some((hand) => s.world.has(hand, Carrying))).toBe(false);
  });
});

describe("the trader's own write", () => {
  it('books and stows in one step and keeps wanted on the actual amount, so an attached carrier idles', () => {
    const s = sim();
    const cart = spawnCart(s);
    const carrier = attachCarrier(s, cart);
    dropPile(s, WOOD, SOURCE_AT, 5);
    placeHq(s, { hx: 30, hy: 20 });
    expect(tradeVehicleStock(s.world, cart, s.content, BREAD, 3)).toBe(3);
    expect(line(s, cart, FOOD_SIMPLE)).toEqual({ current: 3, wanted: 3, reserved: 3 });
    expect(tradeVehicleStock(s.world, cart, s.content, WOOD, HANDCART_SLOTS)).toBe(HANDCART_SLOTS - 3);
    expect(tradeVehicleStock(s.world, cart, s.content, WOOD, -1)).toBe(-1);
    expect(line(s, cart, WOOD)).toEqual({
      current: HANDCART_SLOTS - 4,
      wanted: HANDCART_SLOTS - 4,
      reserved: HANDCART_SLOTS - 4,
    });
    expect(tradeVehicleStock(s.world, cart, s.content, STONE, 1)).toBe(0);
    expect(tradeVehicleStock(s.world, cart, s.content, PLANK, -1)).toBe(0);
    s.run(3 * TRIP_TICKS);
    expect(line(s, cart, WOOD).current).toBe(HANDCART_SLOTS - 4);
    expect(line(s, cart, FOOD_SIMPLE).current).toBe(3);
    expect(s.world.has(carrier, CargoRun)).toBe(false);
    expect(pileAmount(s, WOOD)).toBe(5);
  });
});

describe('the script paths', () => {
  it('addgoods stows and books the amount under the budget and, with no carrier seated, asks for it', () => {
    const s = sim();
    const cart = spawnCart(s, CART_AT, [
      { good: BREAD, amount: 4 },
      { good: WOOD, amount: 20 },
    ]);
    expect(line(s, cart, FOOD_SIMPLE)).toEqual({ current: 4, wanted: 4, reserved: 4 });
    expect(line(s, cart, WOOD)).toEqual({
      current: HANDCART_SLOTS - 4,
      wanted: HANDCART_SLOTS - 4,
      reserved: HANDCART_SLOTS - 4,
    });
    expect(stockVehicleGoods(s.world, cart, s.content, WOOD, 1)).toBe(0);
  });

  it('AddGoodsToVehicle books and stows the amount, then asks for the new actual plus the amount', () => {
    const MISSION_ID = 7;
    const s = new Simulation({
      seed: 1,
      content: testContent(),
      map: grassNodeMap(MAP_NODES, MAP_NODES),
      missions: {
        missions: [
          {
            successfullIf: SUCCESSFUL_IF.all,
            active: true,
            visible: false,
            goals: [],
            results: [{ opcode: 'AddGoodsToVehicle', vehicleId: MISSION_ID, good: WOOD, amount: 4 }],
          },
        ],
      },
    });
    s.enqueueSetup({ kind: 'setMissionsEnabled', enabled: true });
    s.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
    const stamped = createVehicle(s.world, ctxOf(s), {
      vehicleType: HANDCART,
      x: CART_AT.hx,
      y: CART_AT.hy,
      tribe: VIKING,
      owner: P0,
      missionId: MISSION_ID,
      goods: [{ good: WOOD, amount: 2 }],
    });
    const other = spawnCart(s, { hx: 40, hy: 40 });
    s.run(LOAD_PASS);
    if (stamped === null) throw new Error('handcart not in the fixture');
    // No carrier attached: the stow sets wanted to the new actual amount before the request is raised.
    expect(line(s, stamped, WOOD)).toEqual({ current: 6, wanted: 10, reserved: 6 });
    expect(line(s, other, WOOD)).toEqual({ current: 0, wanted: 0, reserved: 0 });
  });
});
