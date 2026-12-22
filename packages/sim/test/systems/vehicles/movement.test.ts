import { type ContentSet, hexDistanceBetween, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  Health,
  MoveGoal,
  Palisade,
  Position,
  Settler,
  seatPassenger,
  Vehicle,
  VehicleDrive,
  VehicleMarchRoute,
  VehicleRoute,
  WALK_DIRECTION,
} from '../../../src/components/index.js';
import { contentIndex } from '../../../src/core/content-index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  exportSaveGame,
  type HalfCellNode,
  halfCellMapFromCells,
  nodeOfPosition,
  parseSaveGame,
  playerCommand,
  positionOfNode,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
  type TerrainMap,
} from '../../../src/index.js';
import { stampResourceFootprintData, vehicleBlockedCells } from '../../../src/systems/footprint/index.js';
import { vehicleClearance } from '../../../src/systems/footprint/vehicle-clearance.js';
import {
  boardRider,
  createVehicle,
  facingOfStep,
  snapVehicleTarget,
  VEHICLE_TARGET_SNAP_RADIUS,
  vehicleProgressPerTick,
} from '../../../src/systems/vehicles/index.js';
import { cutRouteAtRest, vacateSeat, vehicleWalkBlocks } from '../../../src/systems/vehicles/movement.js';
import { placing } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { testContent } from '../../fixtures/content.js';
import { ctxOf } from '../../fixtures/context.js';
import { grassCellMap, waterColumnMap } from '../../fixtures/terrain.js';
import { routeAhead } from '../../fixtures/vehicle-route.js';

/**
 * The land mover of docs/formats/VEHICLES.md "Movement": the goto's refusals (no commander, off the
 * continent, no route) and its reach past the original walk range, the target snap, the per-node move period, the
 * footprint travelling with the anchor through every placement cache, the shove, and a golden drive.
 */

const VIKING = 1;
const P0 = 0;
const P1 = 1;
const HANDCART = 1;
const CATAPULT = 5;
/** The fixture catapult's `logicsize`: the hex-disc radius its body covers. */
const CATAPULT_LOGIC_SIZE = 1;
const SCOUT = 27;
const MAP_CELLS = 16;
const GRASS = 0;
const WATER = 1;
/** The fixture grass reads the default land roughness 2: a cart's map point takes 8 ticks, a catapult's 16. */
const CART_PERIOD_GRASS = 8;
/** One map-point direction of turning holds the vehicle this long. */
const ONE_DIRECTION_TURN = 2;
const { E, SE, S, SW, W, NW, N, NE } = WALK_DIRECTION;
/** A one-node wall row a `placePalisade` stands up. */
const WALL_TYPE = 1;
const WALL_HITPOINTS = 100;

function sim(map: TerrainMap = grassCellMap(MAP_CELLS, MAP_CELLS), seed = 3): Simulation {
  return new Simulation({ seed, content: testContent(), map });
}

/** The left half grass, the right half open water, at cell resolution. */
function shoreMap(): TerrainMap {
  const typeIds = new Array<number>(MAP_CELLS * MAP_CELLS).fill(GRASS);
  for (let row = 0; row < MAP_CELLS; row++) {
    for (let col = MAP_CELLS / 2; col < MAP_CELLS; col++) typeIds[row * MAP_CELLS + col] = WATER;
  }
  return halfCellMapFromCells({ width: MAP_CELLS, height: MAP_CELLS, typeIds });
}

function spawn(s: Simulation, vehicleType: number, x: number, y: number, owner = P0): Entity {
  const e = createVehicle(s.world, ctxOf(s), { vehicleType, x, y, tribe: VIKING, owner });
  if (e === null) throw new Error(`vehicle type ${vehicleType} not in the fixture`);
  return e;
}

function spawnSettler(s: Simulation, x: number, y: number, owner = P0): Entity {
  s.enqueueSetup({ kind: 'spawnSettler', jobType: SCOUT, x, y, tribe: VIKING, owner });
  s.step();
  const settlers = [...s.world.query(Settler)];
  const settler = settlers[settlers.length - 1];
  if (settler === undefined) throw new Error('settler missing');
  return settler;
}

/** A vehicle with a commander seated and inside, the way the boarding drive leaves it. */
function commanded(s: Simulation, vehicleType: number, x: number, y: number, owner = P0): Entity {
  const vehicle = spawn(s, vehicleType, x, y, owner);
  const rider = spawnSettler(s, x, y, owner);
  if (!seatPassenger(s.world, vehicle, rider)) throw new Error('no seat');
  boardRider(s.world, rider, vehicle);
  return vehicle;
}

function anchorOf(s: Simulation, e: Entity): HalfCellNode {
  const p = s.world.get(e, Position);
  return nodeOfPosition(p.x, p.y);
}

function sameNode(a: HalfCellNode, b: HalfCellNode): boolean {
  return a.hx === b.hx && a.hy === b.hy;
}

function order(s: Simulation, vehicle: Entity, x: number, y: number, player = P0): void {
  s.enqueue(playerCommand(player, { kind: 'moveVehicle', vehicle, x, y }));
}

function refusals(s: Simulation): string[] {
  return s.events
    .current()
    .flatMap((ev) => (ev.kind === 'vehicleMoveRefused' ? [`${ev.entity}:${ev.reason}:${ev.player}`] : []));
}

/** A map wide enough for a drive past the original's 60-node vehicle walk range, and its drive time. */
const LONG_MAP_CELLS = 80;
const OLD_WALK_RANGE_NODES = 60;
const LONG_DRIVE_TICKS = 2000;

/** Sixteen map points at the catapult's grass period, with room for its turns. */
const CATAPULT_CROSSING_TICKS = 400;
/** Ticks a shoved settler's walk may take once the drive has ended. */
const SHOVE_WALK_TICKS = 20;

/** Step until the drive ends, returning the ticks taken. */
function driveOut(s: Simulation, vehicle: Entity, limit = 400): number {
  let ticks = 0;
  while (s.world.has(vehicle, VehicleDrive) || ticks === 0) {
    s.step();
    ticks++;
    if (ticks > limit) throw new Error('drive never ended');
  }
  return ticks;
}

/** Step until `vehicle` stands still with no goal held for its crew, returning every refusal on the way. */
function settle(s: Simulation, vehicle: Entity, limit = 600): string[] {
  const seen: string[] = [];
  for (let ticks = 0; ; ticks++) {
    s.step();
    seen.push(...refusals(s));
    if (!s.world.has(vehicle, VehicleDrive) && s.world.get(vehicle, Vehicle).heldGoal === null) return seen;
    if (ticks > limit) throw new Error('vehicle never settled');
  }
}

/** The one row a fence of posts across the map leaves open. */
const GAP_ROW = 20;
/** An odd node row a fence closes from edge to edge, which a column step north from an even row skips. */
const FENCE_ROW = 15;

/** A half-cell map's size, and the column whose odd-row node is the shore's first water node. */
const WATERLINE_NODES = 32;
const SHORE_COLUMN = 15;
/** A column step north along the shore: of the two nodes it skips, (15, 21) is water. */
const SQUEEZE_FROM: HalfCellNode = { hx: SHORE_COLUMN, hy: 22 };
const SQUEEZE_TO: HalfCellNode = { hx: SHORE_COLUMN, hy: 20 };
const SQUEEZE_MIDDLE: HalfCellNode = { hx: SHORE_COLUMN - 1, hy: 21 };

/** Grass west of a straight north-south shore: water from column 16 on an even row, 15 on an odd one. */
function waterlineMap(): TerrainMap {
  const typeIds = new Array<number>(WATERLINE_NODES * WATERLINE_NODES).fill(GRASS);
  for (let hy = 0; hy < WATERLINE_NODES; hy++) {
    const shore = (hy & 1) === 0 ? SHORE_COLUMN + 1 : SHORE_COLUMN;
    for (let hx = shore; hx < WATERLINE_NODES; hx++) typeIds[hy * WATERLINE_NODES + hx] = WATER;
  }
  return { resolution: 'half-cell', width: WATERLINE_NODES, height: WATERLINE_NODES, typeIds };
}

/** A one-node wall post: the walk cell of a resource footprint. */
function post(s: Simulation, x: number, y: number): Entity {
  const e = s.world.create();
  s.world.add(e, Position, positionOfNode(x, y));
  stampResourceFootprintData(s.world, e, { walk: [{ dx: 0, dy: 0 }], build: [], work: [] });
  return e;
}

describe('vehicle move period', () => {
  it('faces the screen heading of a step, the row parity deciding a single row-crossing edge', () => {
    expect(facingOfStep({ hx: 4, hy: 4 }, { hx: 5, hy: 4 })).toBe(E);
    expect(facingOfStep({ hx: 4, hy: 4 }, { hx: 3, hy: 4 })).toBe(W);
    expect(facingOfStep({ hx: 4, hy: 4 }, { hx: 5, hy: 6 })).toBe(SE);
    expect(facingOfStep({ hx: 4, hy: 4 }, { hx: 3, hy: 2 })).toBe(NW);
    // The same column: an odd row sits a quarter cell east, so the step leans by the parity.
    expect(facingOfStep({ hx: 4, hy: 4 }, { hx: 4, hy: 5 })).toBe(SE);
    expect(facingOfStep({ hx: 4, hy: 5 }, { hx: 4, hy: 6 })).toBe(SW);
    expect(facingOfStep({ hx: 4, hy: 4 }, { hx: 4, hy: 3 })).toBe(NE);
    expect(facingOfStep({ hx: 4, hy: 5 }, { hx: 4, hy: 4 })).toBe(NW);
    // A column step, two rows straight.
    expect(facingOfStep({ hx: 4, hy: 4 }, { hx: 4, hy: 6 })).toBe(S);
    expect(facingOfStep({ hx: 4, hy: 5 }, { hx: 4, hy: 3 })).toBe(N);
  });

  it('drives up a column straight north, each column step in one period, the last edges single', () => {
    const s = sim();
    const cart = commanded(s, HANDCART, 8, 12);
    order(s, cart, 8, 4);
    s.step(); // the command applies and the first leg starts
    const nodes = s.world.get(cart, VehicleRoute).nodes;
    // Eight row edges: three column steps, then the goal tail's two edges.
    expect(nodes.slice(0, 3)).toEqual([
      { hx: 8, hy: 10 },
      { hx: 8, hy: 8 },
      { hx: 8, hy: 6 },
    ]);
    expect(nodes.at(-1)).toEqual({ hx: 8, hy: 4 });
    expect(nodes).toHaveLength(5);
    // The first leg turns from the spawn's east through NE to N, then the column steps hold N.
    const turn = 2 * ONE_DIRECTION_TURN;
    for (let t = 0; t < turn + 3 * CART_PERIOD_GRASS; t++) {
      expect(s.world.get(cart, Vehicle).facing).toBe(N);
      s.step();
    }
    expect(anchorOf(s, cart)).toEqual({ hx: 7, hy: 5 });
    expect(s.world.get(cart, Vehicle).facing).toBe(NW);
  });
});

describe('moveVehicle', () => {
  it('drives a commanded cart node by node at its period, turning to face each step, and arrives', () => {
    const s = sim();
    const cart = commanded(s, HANDCART, 4, 8);
    order(s, cart, 12, 8);
    s.step(); // the command applies; the first leg starts on this tick's movement pass
    expect(s.world.has(cart, VehicleDrive)).toBe(true);
    expect(anchorOf(s, cart)).toEqual({ hx: 5, hy: 8 });
    expect(s.world.get(cart, Vehicle).facing).toBe(E);
    const view = s.vehicleView(cart);
    expect(view?.goal).toEqual({ hx: 12, hy: 8 });
    expect(view?.leg).toEqual({
      from: { hx: 4, hy: 8 },
      progress: vehicleProgressPerTick(CART_PERIOD_GRASS),
    });
    // One node per period: the anchor has moved on exactly every CART_PERIOD_GRASS ticks.
    for (let leg = 2; leg <= 8; leg++) {
      for (let t = 0; t < CART_PERIOD_GRASS - 1; t++) {
        s.step();
        expect(anchorOf(s, cart)).toEqual({ hx: leg + 3, hy: 8 });
      }
      s.step();
      expect(anchorOf(s, cart)).toEqual({ hx: leg + 4, hy: 8 });
    }
    // The last leg runs its period out, then the drive ends on the tick after.
    for (let t = 0; t < CART_PERIOD_GRASS - 1; t++) s.step();
    expect(s.world.has(cart, VehicleDrive)).toBe(true);
    expect(s.vehicleView(cart)?.leg).toBeNull();
    s.step();
    expect(s.world.has(cart, VehicleDrive)).toBe(false);
    expect(refusals(s)).toEqual([]);
  });

  it('refuses a vehicle nobody commands with the no-commander note and leaves it standing', () => {
    const s = sim();
    const cart = spawn(s, HANDCART, 4, 4);
    order(s, cart, 12, 4);
    s.step();
    expect(refusals(s)).toEqual([`${cart}:noCommander:${P0}`]);
    expect(s.world.has(cart, VehicleDrive)).toBe(false);
    expect(anchorOf(s, cart)).toEqual({ hx: 4, hy: 4 });
  });

  it("refuses another seat's vehicle at the authority gate, silently", () => {
    const s = sim();
    const cart = commanded(s, HANDCART, 4, 4, P1);
    order(s, cart, 12, 4, P0);
    s.step();
    expect(refusals(s)).toEqual([]);
    expect(s.world.has(cart, VehicleDrive)).toBe(false);
  });

  it('refuses a target on another continent with the no-path note', () => {
    const s = sim(waterColumnMap(MAP_CELLS, MAP_CELLS, MAP_CELLS / 2));
    const cart = commanded(s, HANDCART, 4, 8);
    order(s, cart, 28, 8);
    s.step();
    expect(refusals(s)).toEqual([`${cart}:noPath:${P0}`]);
    expect(s.world.has(cart, VehicleDrive)).toBe(false);
  });

  it('snaps a target on the water to the shore within the snap radius and refuses one beyond it', () => {
    const s = sim(shoreMap());
    const shoreX = MAP_CELLS - 1; // the last grass node column
    const cart = commanded(s, HANDCART, 4, 8);
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const reach = { hx: shoreX + VEHICLE_TARGET_SNAP_RADIUS, hy: 8 };
    expect(hexDistanceBetween(reach.hx, reach.hy, shoreX, 8)).toBe(VEHICLE_TARGET_SNAP_RADIUS);
    const snapped = snapVehicleTarget(s.world, ctxOf(s), terrain, cart, reach);
    if (snapped === null) throw new Error('the shore is within the snap radius');
    // The first shore node in the original's ring order: on the last grass column, the full radius out.
    expect(terrain.xOf(snapped)).toBe(shoreX);
    expect(hexDistanceBetween(reach.hx, reach.hy, terrain.xOf(snapped), terrain.yOf(snapped))).toBe(
      VEHICLE_TARGET_SNAP_RADIUS,
    );
    expect(snapVehicleTarget(s.world, ctxOf(s), terrain, cart, { hx: reach.hx + 1, hy: 8 })).toBeNull();
    order(s, cart, reach.hx, 8);
    driveOut(s, cart);
    expect(anchorOf(s, cart)).toEqual({ hx: terrain.xOf(snapped), hy: terrain.yOf(snapped) });
    order(s, cart, reach.hx + 1, 8);
    s.step();
    expect(refusals(s)).toEqual([`${cart}:noPath:${P0}`]);
  });

  it('drives to a target across its continent, past the original walk range', () => {
    const s = sim(grassCellMap(LONG_MAP_CELLS, 4));
    const cart = commanded(s, HANDCART, 2, 2);
    const far = { hx: 2 * LONG_MAP_CELLS - 4, hy: 2 };
    expect(far.hx - 2).toBeGreaterThan(OLD_WALK_RANGE_NODES);
    order(s, cart, far.hx, far.hy);
    s.step();
    expect(refusals(s)).toEqual([]);
    driveOut(s, cart, LONG_DRIVE_TICKS);
    expect(anchorOf(s, cart)).toEqual(far);
  });

  it('lets no unrelated drive of the same tick borrow a long route, whoever owns it', () => {
    const s = sim(grassCellMap(LONG_MAP_CELLS, 40));
    const lead = commanded(s, CATAPULT, 4, 6);
    const own = commanded(s, CATAPULT, 60, 40);
    const rival = commanded(s, CATAPULT, 60, 50, P1);
    order(s, lead, 2 * LONG_MAP_CELLS - 10, 6);
    order(s, own, 90, 40);
    order(s, rival, 90, 50, P1);
    s.step();
    expect(refusals(s)).toEqual([]);
    // Alone, each runs its own 30 nodes; a borrowed corridor would drag it up to row 6 and back.
    expect(routeAhead(s, own).every(({ hy }) => hy >= 36)).toBe(true);
    expect(routeAhead(s, rival).every(({ hy }) => hy >= 46)).toBe(true);
  });

  it('closes a wall stood up after the clearance field was read, and reopens it once razed', () => {
    const wallAt = { hx: 10, hy: 8 };
    const wall = { maxHitpoints: WALL_HITPOINTS, repairPerStrike: 1, construction: [] };
    const s = sim({
      ...grassCellMap(MAP_CELLS, MAP_CELLS),
      landscapes: {
        types: [{ typeId: WALL_TYPE, walk: [{ dx: 0, dy: 0 }], build: [], groups: [], wall }],
        placements: [],
      },
    });
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const node = terrain.nodeAt(wallAt.hx, wallAt.hy);
    expect(vehicleClearance(s.world, ctxOf(s), terrain).classOf(node)).toBeGreaterThan(0);
    s.enqueueSetup({
      kind: 'placePalisade',
      gfxIndex: WALL_TYPE,
      x: wallAt.hx,
      y: wallAt.hy,
      tribe: VIKING,
      owner: P0,
    });
    s.step();
    const [palisade] = s.world.query(Palisade);
    if (palisade === undefined) throw new Error('no wall stood up');
    expect(vehicleClearance(s.world, ctxOf(s), terrain).classOf(node)).toBe(0);
    expect(s.world.verifyCaches()).toEqual([]);
    s.world.mut(palisade, Health).hitpoints = 0;
    s.step();
    expect(s.world.isAlive(palisade)).toBe(false);
    expect(vehicleClearance(s.world, ctxOf(s), terrain).classOf(node)).toBeGreaterThan(0);
    expect(s.world.verifyCaches()).toEqual([]);
  });

  it('routes a catapult through nodes wide enough for it and refuses one walled off by clearance', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    // A fence three posts thick with a one-row gap at y 8: a cart's width, while the catapult's disc at
    // (10, 8) takes four posts, past the tree tolerance.
    for (let y = 0; y < 2 * MAP_CELLS; y++) {
      if (y !== 8) for (const x of [9, 10, 11]) post(s, x, y);
    }
    const cart = commanded(s, HANDCART, 4, 8);
    const catapult = commanded(s, CATAPULT, 4, 12);
    expect(vehicleClearance(s.world, ctxOf(s), terrain).classOf(terrain.nodeAt(10, 8))).toBe(0);
    expect(vehicleClearance(s.world, ctxOf(s), terrain).classOf(terrain.nodeAt(4, 8))).toBe(4); // the map's west edge
    order(s, cart, 20, 8);
    order(s, catapult, 20, 12);
    s.step();
    expect(refusals(s)).toEqual([`${catapult}:noPath:${P0}`]);
    driveOut(s, cart);
    expect(anchorOf(s, cart)).toEqual({ hx: 20, hy: 8 });
  });

  it('stops on the node it is crossing with the interrupted task and takes a fresh order after', () => {
    const s = sim();
    const cart = commanded(s, HANDCART, 4, 8);
    order(s, cart, 12, 8);
    s.step();
    s.step(); // mid-leg toward (5, 8)
    s.enqueue(playerCommand(P0, { kind: 'stopVehicle', vehicle: cart }));
    s.step();
    expect(s.world.get(cart, Vehicle).task).toBe('interrupted');
    expect(routeAhead(s, cart)).toEqual([]);
    driveOut(s, cart);
    expect(anchorOf(s, cart)).toEqual({ hx: 5, hy: 8 });
    order(s, cart, 8, 8);
    s.step();
    expect(s.world.get(cart, Vehicle).task).toBe('none');
    driveOut(s, cart);
    expect(anchorOf(s, cart)).toEqual({ hx: 8, hy: 8 });
  });

  it('shoves the settlers standing inside the arriving footprint off it', () => {
    const s = sim();
    const catapult = commanded(s, CATAPULT, 4, 8);
    const bystander = spawnSettler(s, 8, 8);
    const traveller = spawnSettler(s, 20, 8);
    s.enqueue(playerCommand(P0, { kind: 'moveUnit', entity: traveller, x: 20, y: 12 }));
    order(s, catapult, 8, 8);
    driveOut(s, catapult);
    const bystanderAt = anchorOf(s, bystander);
    expect(hexDistanceBetween(bystanderAt.hx, bystanderAt.hy, 8, 8)).toBeGreaterThan(1);
    // The shove's walk runs at the settler's own pace, so it may end a few ticks after the drive.
    for (let t = 0; t < SHOVE_WALK_TICKS && s.world.has(bystander, MoveGoal); t++) s.step();
    expect(s.world.has(bystander, MoveGoal)).toBe(false);
  });

  it('parks where another vehicle stands only outside its cells and routes around it', () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const parked = spawn(s, CATAPULT, 12, 8);
    const cart = commanded(s, HANDCART, 4, 8);
    // The target sits on the parked catapult's ring: the snap moves it to the nearest open node.
    const snapped = snapVehicleTarget(s.world, ctxOf(s), terrain, cart, { hx: 11, hy: 8 });
    expect(snapped).not.toBeNull();
    if (snapped === null) throw new Error('unreachable');
    expect(vehicleBlockedCells(s.world, ctxOf(s), terrain).has(snapped)).toBe(false);
    order(s, cart, 11, 8);
    driveOut(s, cart);
    const at = anchorOf(s, cart);
    expect(hexDistanceBetween(at.hx, at.hy, 12, 8)).toBeGreaterThan(1); // outside the catapult's ring
    expect(anchorOf(s, parked)).toEqual({ hx: 12, hy: 8 });
    // Beyond it: the route passes around the ring rather than through it.
    order(s, cart, 20, 8);
    driveOut(s, cart);
    expect(anchorOf(s, cart)).toEqual({ hx: 20, hy: 8 });
  });

  it("never creeps into another vehicle's cells where its own ring already overlaps them", () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    const parked = spawn(s, CATAPULT, 10, 8);
    const catapult = commanded(s, CATAPULT, 8, 8); // two map points off: the two rings share cells
    const type = contentIndex(s.content).vehicles.get(CATAPULT);
    if (type === undefined) throw new Error('catapult type missing');
    const shared = terrain.nodeAt(9, 8);
    expect(vehicleWalkBlocks(s.world, ctxOf(s), terrain, catapult, type).has(shared)).toBe(true);
    for (let attempt = 0; attempt < 2; attempt++) {
      order(s, catapult, 10, 8); // onto the parked one's anchor: the snap and the drive keep it outside
      driveOut(s, catapult);
      const at = anchorOf(s, catapult);
      expect(hexDistanceBetween(at.hx, at.hy, 10, 8)).toBeGreaterThan(CATAPULT_LOGIC_SIZE);
    }
    expect(anchorOf(s, parked)).toEqual({ hx: 10, hy: 8 });
  });

  it('re-routes when a blocker closes its route and gives up with the no-path note when nothing leads on', () => {
    const s = sim();
    const cart = commanded(s, HANDCART, 4, 8);
    order(s, cart, 12, 8);
    s.step();
    for (let y = 0; y < 2 * MAP_CELLS; y++) {
      if (y !== GAP_ROW) post(s, 8, y); // a fence with a gap far to the south
    }
    driveOut(s, cart);
    expect(anchorOf(s, cart)).toEqual({ hx: 12, hy: 8 });
    expect(refusals(s)).toEqual([]);
    order(s, cart, 4, 8);
    s.step();
    post(s, 8, GAP_ROW);
    driveOut(s, cart);
    expect(refusals(s)).toEqual([`${cart}:noPath:${P0}`]);
    expect(s.world.has(cart, VehicleDrive)).toBe(false);
  });

  it('never slips a column step between two posts of a fence closed across the row it skips', () => {
    const s = sim();
    const cart = commanded(s, HANDCART, 8, 24);
    order(s, cart, 8, 4);
    s.step();
    for (let x = 0; x < 2 * MAP_CELLS; x++) post(s, x, FENCE_ROW);
    const seen: string[] = [];
    for (let ticks = 0; s.world.has(cart, VehicleDrive); ticks++) {
      if (ticks > CATAPULT_CROSSING_TICKS) throw new Error('drive never ended');
      s.step();
      seen.push(...refusals(s));
      expect(anchorOf(s, cart).hy).toBeGreaterThan(FENCE_ROW);
    }
    expect(seen).toEqual([`${cart}:noPath:${P0}`]);
  });

  it('never squeezes a column step past a post on its one land middle with water on the other', () => {
    const s = sim(waterlineMap());
    const cart = commanded(s, HANDCART, SHORE_COLUMN, 26);
    order(s, cart, SHORE_COLUMN, 4);
    s.step();
    const route = s.world.get(cart, VehicleRoute).nodes;
    const squeezes = route.some(
      (n, i) => sameNode(n, SQUEEZE_TO) && sameNode(route[i - 1] ?? n, SQUEEZE_FROM),
    );
    expect(squeezes).toBe(true);
    post(s, SQUEEZE_MIDDLE.hx, SQUEEZE_MIDDLE.hy);
    let last = anchorOf(s, cart);
    for (let ticks = 0; s.world.has(cart, VehicleDrive); ticks++) {
      if (ticks > LONG_DRIVE_TICKS) throw new Error('drive never ended');
      s.step();
      const here = anchorOf(s, cart);
      expect(sameNode(last, SQUEEZE_FROM) && sameNode(here, SQUEEZE_TO)).toBe(false);
      last = here;
    }
  });

  it('parks beside a goal another vehicle reached first instead of giving up', () => {
    const s = sim();
    const first = commanded(s, HANDCART, 16, 8);
    const second = commanded(s, HANDCART, 4, 8);
    order(s, first, 20, 8);
    order(s, second, 20, 8);
    expect(settle(s, second)).toEqual([]);
    expect(s.world.has(first, VehicleDrive)).toBe(false);
    expect(anchorOf(s, first)).toEqual({ hx: 20, hy: 8 });
    const beside = anchorOf(s, second);
    expect(hexDistanceBetween(beside.hx, beside.hy, 20, 8)).toBe(1);
  });

  it('passes a vehicle that parks in the only gap after the route was found', () => {
    const s = sim();
    for (let y = 0; y < 2 * MAP_CELLS; y++) {
      if (y !== GAP_ROW) post(s, 8, y);
    }
    const cart = commanded(s, HANDCART, 4, 8);
    order(s, cart, 12, 8);
    s.step();
    spawn(s, HANDCART, 8, GAP_ROW);
    expect(settle(s, cart)).toEqual([]);
    expect(anchorOf(s, cart)).toEqual({ hx: 12, hy: 8 });
  });

  it('rolls off a vehicle it was passing through when its commander leaves mid-pass', () => {
    const s = sim();
    for (let y = 0; y < 2 * MAP_CELLS; y++) {
      if (y !== GAP_ROW) post(s, 8, y);
    }
    const parked = spawn(s, HANDCART, 8, GAP_ROW);
    const cart = commanded(s, HANDCART, 4, 8);
    order(s, cart, 12, 8);
    for (let tick = 0; !sameNode(anchorOf(s, cart), anchorOf(s, parked)); tick++) {
      if (tick > CATAPULT_CROSSING_TICKS) throw new Error('the cart never reached the parked one');
      s.step();
    }
    const commander = s.world.get(cart, Vehicle).passengers[0];
    if (commander === null || commander === undefined) throw new Error('no commander');
    vacateSeat(s.world, cart, commander.entity);
    settle(s, cart);
    expect(sameNode(anchorOf(s, cart), anchorOf(s, parked))).toBe(false);
  });
});

/** A small house the march test stands up beside a catapult's goal, closing it into a gap. */
const NOTCHED_HOUSE = 90;
const NOTCHED_BODY = [
  { dx: -1, dy: -1 },
  { dx: 0, dy: -1 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 0 },
  { dx: 1, dy: 0 },
  { dx: -1, dy: 1 },
  { dx: 1, dy: 1 },
];
/** Well past the catapult's drive across the map and any roll-off after it. */
const MARCH_BUDGET_TICKS = 3000;

function houseContent(): ContentSet {
  const base = testContent();
  return parseContentSet(
    withLooks({
      ...base,
      buildings: [
        ...base.buildings,
        {
          typeId: NOTCHED_HOUSE,
          id: 'notched_house',
          kind: 'workplace',
          hitpoints: 100,
          footprint: {
            blocked: NOTCHED_BODY,
            familyBody: NOTCHED_BODY,
            reserved: NOTCHED_BODY,
            door: { dx: 0, dy: 1 },
          },
        },
      ],
    }),
  );
}

describe('settling', () => {
  it('ends an attack-move whose goal closed into a gap once it rolls off, instead of driving back', () => {
    const s = new Simulation({ seed: 3, content: houseContent(), map: grassCellMap(MAP_CELLS, MAP_CELLS) });
    const catapult = commanded(s, CATAPULT, 4, 20);
    const goal = { hx: 20, hy: 20 };
    s.enqueue(
      playerCommand(P0, { kind: 'moveVehicle', vehicle: catapult, x: goal.hx, y: goal.hy, attackMove: true }),
    );
    s.step();
    expect(s.world.get(catapult, Vehicle).march?.goal).toEqual(goal);
    // The house's body ends one row north of the goal, so a catapult's disc no longer fits there.
    s.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(s.content, NOTCHED_HOUSE, VIKING),
      x: goal.hx,
      y: goal.hy - 2,
      owner: P0,
      force: true,
    });
    let drives = 0;
    let driving = false;
    for (let t = 0; t < MARCH_BUDGET_TICKS; t++) {
      s.step();
      const now = s.world.has(catapult, VehicleDrive);
      if (now && !driving) drives++;
      driving = now;
    }
    expect(drives).toBeLessThanOrEqual(1); // the drive out runs on into the roll-off
    expect(s.world.get(catapult, Vehicle).march).toBeNull();
    expect(anchorOf(s, catapult)).not.toEqual(goal);
  });

  it("saves a march cut inside another vehicle's cells, whose drive still leads out of them", () => {
    const s = sim();
    const terrain = s.terrain;
    if (terrain === undefined) throw new Error('map missing');
    spawn(s, CATAPULT, 10, 8);
    const catapult = commanded(s, CATAPULT, 10, 8); // set down on the same node: it may not rest here
    s.enqueue(playerCommand(P0, { kind: 'moveVehicle', vehicle: catapult, x: 24, y: 8, attackMove: true }));
    s.step();
    expect(cutRouteAtRest(s.world, ctxOf(s), terrain, catapult)).toBe(true);
    expect(s.world.has(catapult, VehicleMarchRoute)).toBe(true);
    expect(s.world.get(catapult, VehicleRoute).nodes.length).toBeGreaterThan(0);
    const restored = restoreSimulation(parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(s)))), {
      content: testContent(),
      map: grassCellMap(MAP_CELLS, MAP_CELLS),
    });
    expect(restored.hashState()).toBe(s.hashState());
  });
});
