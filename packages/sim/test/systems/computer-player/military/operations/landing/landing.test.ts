import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  aiControlEntity,
  Building,
  COMPUTER_MODULE_IDS,
  ComputerColony,
  type ComputerModuleEnables,
  ComputerNoWay,
  ComputerOperations,
  FOG_MODE,
  MoveGoal,
  Owner,
  PathFollow,
  PlayerOrder,
  Position,
  Rider,
  Settler,
  Vehicle,
  VehicleDrive,
  vehiclePassengers,
} from '../../../../../../src/components/index.js';
import type { DeepReadonly, Entity } from '../../../../../../src/ecs/world.js';
import {
  exportSaveGame,
  halfCellMapFromCells,
  nodeOfPosition,
  parseSaveGame,
  restoreSimulation,
  Simulation,
  serializeSaveGame,
  type TerrainMap,
} from '../../../../../../src/index.js';
import {
  type HalfCellNode,
  hexagonRing,
  nodeManhattan,
  positionOfNode,
} from '../../../../../../src/nav/halfcell.js';
import type { TerrainGraph } from '../../../../../../src/nav/terrain/index.js';
import { COMPUTER_DECISION_INTERVAL_TICKS } from '../../../../../../src/systems/ai-shared/cadence.js';
import { computerProfileOf } from '../../../../../../src/systems/computer-player/difficulty.js';
import { type OperationView, seatOperationsOf } from '../../../../../../src/systems/computer-player/index.js';
import {
  COLONY_RAID_LEAST_MEN,
  LANDING_EDGE,
} from '../../../../../../src/systems/computer-player/military/operations/landing/aim.js';
import {
  LANDING_ASHORE_ALONE_TICKS,
  LANDING_FORM_TIMEOUT_TICKS,
  LANDING_SHORE_STAY_TICKS,
} from '../../../../../../src/systems/computer-player/military/operations/landing/landing.js';
import {
  nodeOfEntity,
  RAID_TOWER_CLEARANCE_NODES,
} from '../../../../../../src/systems/computer-player/military/operations/raid-target.js';
import { SHIP_SAIL_TIMEOUT_TICKS } from '../../../../../../src/systems/computer-player/sea-ships.js';
import { militaryOrdersOf } from '../../../../../../src/systems/computer-player/strategy/military.js';
import {
  LANDING_BIG_SHIPS,
  landingFleetShips,
} from '../../../../../../src/systems/computer-player/workforce/craft.js';
import { spawnSettler } from '../../../../../../src/systems/spawn/index.js';
import { createVehicle } from '../../../../../../src/systems/vehicles/index.js';
import { crewInside } from '../../../../../../src/systems/vehicles/movement.js';
import { aiContent } from '../../../../../fixtures/ai-content.js';
import { placing } from '../../../../../fixtures/buildings.js';
import { blankColony } from '../../../../../fixtures/colony-islands.js';
import { withLooks } from '../../../../../fixtures/content/looks.js';
import { ctxOf } from '../../../../../fixtures/context.js';

const VIKING = 1;
const SEAT = 2;
const FOE = 3;
/** A second rival, whose headquarters stands on the colony island south of the foe's. */
const SECOND_FOE = 4;
const HQ_TYPE = 1;
const BARRACKS_TYPE = 12;
const SPEARMAN = 32;
const SHIP = 3;
/** The ship's seats besides the commander's: each ship carries one more man than this. */
const SHIP_SEATS = 3;
/** The ship's door distance: it moors this many hex steps off its shore point. */
const SHIP_DOOR_DISTANCE = 4;
const MEN_PER_SHIP = SHIP_SEATS + 1;

/** Cells: the west island, the strait, the east island. */
const MAP_CELLS = { width: 70, height: 60 };
const STRAIT_FROM = 22;
const STRAIT_TO = 42;
const SEAT_HQ = { x: 16, y: 20 };
const BARRACKS = { x: 22, y: 50 };
const FOE_HQ = { x: 120, y: 40 };
const TOWER_TYPE = 15;
const FARM_TYPE = 5;
/** A foe farm out of reach of his headquarters. */
const FOE_FARM = { x: 104, y: 100 };
/** A foe tower that covers his headquarters from far enough off that the men's rings round the two do not
 *  meet. */
const FOE_FAR_TOWER = { x: 120, y: 68 };
/** The farm's life pool here, so a landing can strike it. */
const FARM_HITPOINTS = 300;
/** The strait column beside the west shore where the seat's ships lie moored, a ship every
 *  {@link SHIP_SPACING} rows from {@link FIRST_SHIP_ROW}. */
const SHIP_COLUMN = 46;
const FIRST_SHIP_ROW = 10;
const SHIP_SPACING = 10;
/** The foe's spearmen that wait at the first ship's shore, {@link GUARD_FACTOR} times the wave,
 *  {@link GUARD_RANK} abreast from {@link GUARD_OFFSET} nodes before it. */
const GUARD_FACTOR = 2;
const GUARD_RANK = 8;
const GUARD_OFFSET = 6;
const ARMY_RANK = 6;
/** The foe's band that lands on the seat's colony. */
const RAIDERS = 6;
/** The seat's building on its colony island, by its west shore. */
const COLONY_STORE = { x: 96, y: 114 };
/** Where an enemy ship lies off the colony island and its men stand ashore: in the strait by the colony,
 *  and in the channel at the island's far corner. */
const NEAR_BERTH = { water: { x: 80, y: 104 }, landed: { x: 92, y: 100 } };
const FAR_BERTH = { water: { x: 134, y: 72 }, landed: { x: 130, y: 82 } };
/** A tick just before the decision a full fleet's landing opens on here. */
const BOTH_OPEN_AT = 200;
/** A spot on the colony island past the watch of its building ({@link COLONY_STORE}), by the channel. */
const BEYOND_WATCH = { x: 96, y: 78 };
/** The colony island's channel shore west of {@link BEYOND_WATCH}, and how many men abreast stand on the
 *  strip of it beyond the watch. */
const CHANNEL_SHORE = { x: 88, y: 76 };
const BEYOND_WATCH_RANK = 24;
/** A spot just inside the watch of the colony's building, nearer the channel shore than the strait one. */
const WATCH_EDGE_BAND = { x: 100, y: 84 };
/** The ships beyond the landing fleet a rescue may sail in. */
const RESCUE_SHIPS = 3;
/** A foe army that outweighs the seat's whole fleet load several times over. */
const OUTMATCHING_FOES = 120;
const FOE_ARMY = { x: 110, y: 0 };
/** The most a landing may take to board, cross and sail home: a run ending sooner stops at once. */
const LANDING_LIMIT_TICKS = LANDING_FORM_TIMEOUT_TICKS + 2 * SHIP_SAIL_TIMEOUT_TICKS;
/** The most a landing may take besides to walk on each building it strikes. */
const STRIKE_LIMIT_TICKS = 2 * LANDING_LIMIT_TICKS;
/** Twice the decisions a full fleet with its full band takes to open its landing here. */
const DECISIONS_TO_OPEN = 8;

/** A spear's blow on every armour, so an armed spearman weighs his share of a fight. */
const SPEAR_DAMAGE = 100;
const ARMOUR_MATERIALS = ['0', '1', '2', '3', '4'];
/** A ship's seats for a wave big enough to storm one tower. */
const STORM_SHIP_SEATS = 9;

interface ContentOptions {
  /** Keep the house bow, so the foe's headquarters fires on a landing. */
  readonly shelterFire: boolean;
  /** Give the spear its blow ({@link SPEAR_DAMAGE}); else every man weighs a bare man's point. */
  readonly armed: boolean;
  readonly seats: number;
}

/** {@link aiContent} with a small ship of `seats` that admits spearmen and, unless `shelterFire`, no house
 *  bow, so the foe's headquarters shelters its people without the fire a landing weighs. */
function landingContent({ shelterFire, armed, seats }: ContentOptions): ContentSet {
  const base = aiContent();
  const damage = Object.fromEntries(ARMOUR_MATERIALS.map((m) => [m, SPEAR_DAMAGE]));
  return parseContentSet(
    withLooks({
      ...base,
      weapons: base.weapons
        .filter((w) => shelterFire || w.id !== 'house_bow')
        .map((w) => (armed && w.jobType === SPEARMAN ? { ...w, damage } : w)),
      buildings: base.buildings.map((b) =>
        b.typeId === FARM_TYPE ? { ...b, hitpoints: FARM_HITPOINTS } : b,
      ),
      vehicles: [
        {
          typeId: SHIP,
          id: 'ship_small',
          jobId: 52,
          stockSlots: 0,
          passengerSlots: seats,
          logicSize: 2,
          passengerJobs: [SPEARMAN],
          commanderJob: 24,
          passengerVector: { direction: 2, distance: SHIP_DOOR_DISTANCE },
          hitpoints: 5000,
        },
      ],
    }),
  );
}

/** Cell rows of the channel that, with `colony`, cuts the east island in two: the foe's headquarters north
 *  of it, his farm on a colony island south of it. */
const CHANNEL_FROM = 30;
const CHANNEL_TO = 38;

function islands(colony: boolean): TerrainMap {
  const GRASS = 0;
  const WATER = 1;
  const { width, height } = MAP_CELLS;
  const typeIds = new Array<number>(width * height).fill(GRASS);
  for (let row = 0; row < height; row++)
    for (let col = STRAIT_FROM; col < STRAIT_TO; col++) typeIds[row * width + col] = WATER;
  if (colony)
    for (let row = CHANNEL_FROM; row < CHANNEL_TO; row++)
      for (let col = STRAIT_TO; col < width; col++) typeIds[row * width + col] = WATER;
  return halfCellMapFromCells({ width, height, typeIds });
}

/** Only the military module decides, so the seat's men are its army and nothing else orders them. */
function militaryOnly(): Partial<ComputerModuleEnables> {
  const modules: Partial<ComputerModuleEnables> = {};
  for (const id of COMPUTER_MODULE_IDS) modules[id] = id === 'military';
  return modules;
}

function terrainOf(sim: Simulation): TerrainGraph {
  if (sim.terrain === undefined) throw new Error('setup: the fixture map builds no terrain graph');
  return sim.terrain;
}

interface LandingWorld {
  readonly sim: Simulation;
  /** The seat's landing fleet ({@link landingFleetShips}). */
  readonly fleet: number;
}

/** The seat on the west island with `ships` ships moored, its whole landing fleet by default, and `men`
 *  men at the barracks door, as many as fill the fleet by default; the foe's headquarters on the east
 *  island. */
function landingWorld({
  ships,
  men,
  shelterFire = false,
  armed = false,
  seats = SHIP_SEATS,
  colony = false,
  fog = FOG_MODE.OFF,
  foe = [],
}: {
  /** A `FOG_MODE` id. */
  fog?: number;
  ships?: number;
  men?: number;
  shelterFire?: boolean;
  armed?: boolean;
  /** Each ship's seats besides the commander's. */
  seats?: number;
  /** Cut the east island in two ({@link islands}). */
  colony?: boolean;
  /** More foe buildings on the east island. */
  foe?: readonly {
    readonly buildingType: number;
    readonly at: { x: number; y: number };
    /** {@link FOE} by default. */
    readonly owner?: number;
  }[];
} = {}): LandingWorld {
  const sim = new Simulation({
    seed: 7,
    content: landingContent({ shelterFire, armed, seats }),
    map: islands(colony),
  });
  sim.enqueueSetup({ kind: 'setNeedsEnabled', enabled: false });
  sim.enqueueSetup({ kind: 'setFogMode', mode: fog });
  sim.enqueueSetup({ kind: 'setAiControl', player: SEAT, enabled: true, modules: militaryOnly() });
  for (const player of [SEAT, FOE, SECOND_FOE])
    sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player, tribes: [VIKING] });
  const place = (buildingType: number, at: { x: number; y: number }, owner: number) =>
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, buildingType, VIKING),
      ...at,
      owner,
      force: true,
      underConstruction: false,
    });
  place(HQ_TYPE, SEAT_HQ, SEAT);
  place(BARRACKS_TYPE, BARRACKS, SEAT);
  place(HQ_TYPE, FOE_HQ, FOE);
  for (const b of foe) place(b.buildingType, b.at, b.owner ?? FOE);
  sim.step();
  const fleet = landingFleetShips(sim.world, ctxOf(sim), SEAT, computerProfileOf(sim.world, SEAT));
  launchShips(sim, ships ?? fleet);
  spawnBand(sim, men ?? fleet * (seats + 1), { x: BARRACKS.x - 6, y: BARRACKS.y + 8 }, ARMY_RANK, SEAT);
  return { sim, fleet };
}

/** The seat's colony on `land` with its one building ({@link COLONY_STORE}) and the band its garrison
 *  noted, if any. */
function settleColony(
  sim: Simulation,
  land: number,
  threat: { men: number; at: HalfCellNode; since: number } | null,
): void {
  const carrier = aiControlEntity(sim.world, SEAT);
  if (carrier === null) throw new Error('setup: no AI seat');
  sim.enqueueSetup({
    kind: 'placeBuilding',
    ...placing(sim.content, FARM_TYPE, VIKING),
    ...COLONY_STORE,
    owner: SEAT,
    force: true,
    underConstruction: false,
  });
  sim.step();
  sim.world.add(carrier, ComputerColony, {
    colonies: [blankColony(land, { threat })],
    rejected: [],
    retryAt: 0,
  });
}

/** `count` of the seat's ships moored down the strait beside the west shore. */
function launchShips(sim: Simulation, count: number): void {
  for (let i = 0; i < count; i++) {
    const at = { x: SHIP_COLUMN, y: FIRST_SHIP_ROW + SHIP_SPACING * i };
    createVehicle(sim.world, ctxOf(sim), { vehicleType: SHIP, ...at, tribe: VIKING, owner: SEAT });
  }
}

function spawnBand(
  sim: Simulation,
  count: number,
  from: { x: number; y: number },
  rank: number,
  owner: number,
): void {
  for (let i = 0; i < count; i++) {
    const at = { x: from.x + 2 * (i % rank), y: from.y + 2 * Math.floor(i / rank) };
    spawnSettler(sim.world, ctxOf(sim), {
      kind: 'spawnSettler',
      jobType: SPEARMAN,
      ...at,
      tribe: VIKING,
      owner,
    });
  }
}

function landings(sim: Simulation): OperationView[] {
  return seatOperationsOf(sim.world, SEAT).filter((op) => op.kind === 'landing');
}

function rescues(sim: Simulation): OperationView[] {
  return seatOperationsOf(sim.world, SEAT).filter((op) => op.kind === 'rescue');
}

function seatShips(sim: Simulation): Entity[] {
  return [...sim.world.query(Vehicle, Owner)].filter((e) => sim.world.get(e, Owner).player === SEAT);
}

/** The seat's men standing on the foe's island. */
function menAcross(sim: Simulation): Entity[] {
  const terrain = terrainOf(sim);
  const across = terrain.componentOf(terrain.nodeAtClamped(FOE_HQ.x, FOE_HQ.y + 10));
  return [...sim.world.query(Settler, Owner, Position)].filter((e) => {
    if (sim.world.get(e, Owner).player !== SEAT) return false;
    const p = sim.world.get(e, Position);
    const node = nodeOfPosition(p.x, p.y);
    return terrain.componentOf(terrain.nodeAtClamped(node.hx, node.hy)) === across;
  });
}

/** `owner`'s live men standing on `land`. */
function menOf(sim: Simulation, owner: number, land: number): Entity[] {
  const terrain = terrainOf(sim);
  return [...sim.world.query(Settler, Owner, Position)].filter((e) => {
    if (sim.world.get(e, Owner).player !== owner) return false;
    const node = nodeOfEntity(sim.world, e);
    return node !== null && terrain.componentOf(terrain.nodeAtClamped(node.hx, node.hy)) === land;
  });
}

function foeHeadquarters(sim: Simulation): Entity | null {
  for (const e of sim.world.query(Building, Owner)) if (sim.world.get(e, Owner).player === FOE) return e;
  return null;
}

/** Step the sim at most `ticks`, calling `watch` after every tick, until it answers true. */
function runUntil(sim: Simulation, ticks: number, watch: () => boolean): void {
  const end = sim.tick + ticks;
  while (sim.tick < end) {
    sim.step();
    if (watch()) return;
  }
}

/** Water nodes off the colony island's coast, the strait side and the channel side, a hull's breadth
 *  apart: the strait side from its north end, the channel side from the strait. */
const COAST_HULL_SPACING = 6;
const STRAIT_SIDE = { x: 80, from: 78, hulls: 8 };
const CHANNEL_SIDE = { y: 72, from: 88, hulls: 9 };
const COLONY_COAST_WATER = [
  ...Array.from({ length: STRAIT_SIDE.hulls }, (_, i) => ({
    x: STRAIT_SIDE.x,
    y: STRAIT_SIDE.from + COAST_HULL_SPACING * i,
  })),
  ...Array.from({ length: CHANNEL_SIDE.hulls }, (_, i) => ({
    x: CHANNEL_SIDE.from + COAST_HULL_SPACING * i,
    y: CHANNEL_SIDE.y,
  })),
];
/** A spot on the foe's island far from his headquarters, where a landed man stands with no order. */
const STRAGGLER_AT = { x: 100, y: 100 };
/** A foe tower on the seat's own island, in reach of its first ships' berths, and the few men the seat
 *  sends past it. */
const BERTH_TOWER = { x: 30, y: 4 };
const BERTH_TOWER_MEN = 8;
/** Foe towers that cover his west coast and the channel's mouth, so the only shores of his land clear of
 *  fire lie deep in the channel with no clear way to them, and a farm on his colony far from them. */
const BLOCKING_TOWERS = [
  { x: 96, y: 14 },
  { x: 96, y: 50 },
  { x: 100, y: 58 },
  { x: 100, y: 78 },
];
const FAR_COLONY_FARM = { x: 120, y: 110 };
/** A foe tower on his island's west coast, by the shores nearest the seat. */
const COAST_TOWER = { x: 90, y: 30 };

/** How far a placed building's anchor may lie from the spot it was placed at. */
const PLACED_SLACK_NODES = 4;

/** The foe's building standing at `at`, or null once it fell. */
function foeBuildingAt(sim: Simulation, at: { x: number; y: number }): Entity | null {
  let best: { readonly e: Entity; readonly distance: number } | null = null;
  for (const e of sim.world.query(Building, Owner)) {
    if (sim.world.get(e, Owner).player !== FOE) continue;
    const node = nodeOfEntity(sim.world, e);
    if (node === null) continue;
    const distance = Math.abs(node.hx - at.x) + Math.abs(node.hy - at.y);
    if (distance <= PLACED_SLACK_NODES && (best === null || distance < best.distance)) best = { e, distance };
  }
  return best?.e ?? null;
}

/**
 * Run the seat's landing through to its end while its landed men strike `targets`, the foe's buildings
 * nearest each spot: once a landed man walks on the ring round the one of them his attack-move aims nearest
 * (the men here fell no building themselves), it falls by hand. Returns the targets in the order the men
 * marched on them and the landing as last seen.
 */
function strikeInTurn(
  sim: Simulation,
  targets: readonly { x: number; y: number }[],
): { readonly order: { x: number; y: number }[]; readonly seen: OperationView | undefined } {
  const terrain = terrainOf(sim);
  const order: { x: number; y: number }[] = [];
  let seen: OperationView | undefined;
  runUntil(sim, STRIKE_LIMIT_TICKS, () => {
    seen = landings(sim)[0] ?? seen;
    if (seen?.state === 'done') return shipsHomeEmpty(sim);
    for (const e of seen?.members ?? []) {
      const goal = sim.world.tryGet(e, PlayerOrder)?.attackMove?.goal;
      if (goal === undefined) continue;
      const { x, y } = terrain.coordsOf(goal);
      const standing = targets.filter((t) => !order.includes(t) && foeBuildingAt(sim, t) !== null);
      const aimed = standing.reduce<{ x: number; y: number } | null>(
        (best, t) =>
          best === null || Math.abs(t.x - x) + Math.abs(t.y - y) < Math.abs(best.x - x) + Math.abs(best.y - y)
            ? t
            : best,
        null,
      );
      if (aimed === null) continue;
      order.push(aimed);
      const building = foeBuildingAt(sim, aimed);
      if (building !== null) sim.world.destroy(building);
      break;
    }
    return false;
  });
  return { order, seen };
}

/** Whether every one of the seat's ships lies moored empty. */
function shipsHomeEmpty(sim: Simulation): boolean {
  return seatShips(sim).every((e) => {
    const state = sim.world.get(e, Vehicle);
    return state.moored && vehiclePassengers(state).length === 0;
  });
}

describe('landing operations', () => {
  it('lands the wave on the rival island and takes it home once nothing is left to strike', () => {
    const { sim, fleet } = landingWorld();
    const terrain = terrainOf(sim);
    const landOf = (at: DeepReadonly<HalfCellNode> | null) =>
      at === null ? null : terrain.componentOf(terrain.nodeAt(at.hx, at.hy));
    const homes = new Map(seatShips(sim).map((e) => [e, landOf(sim.world.get(e, Vehicle).mooring)]));
    let landedMost = 0;
    let seen: OperationView | undefined;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      landedMost = Math.max(landedMost, menAcross(sim).length);
      // The foe's headquarters falls once the men are ashore.
      const hq = foeHeadquarters(sim);
      if (landedMost > 0 && hq !== null) sim.world.destroy(hq);
      seen = landings(sim)[0] ?? seen;
      return landedMost > 0 && shipsHomeEmpty(sim);
    });
    expect(seen?.landing?.startShips).toBe(fleet);
    // Every man but the commanders went ashore.
    expect(seen?.landing?.landed).toBe(fleet * SHIP_SEATS);
    expect(landedMost).toBe(fleet * SHIP_SEATS);
    // The headquarters gone, the men walked back aboard the waiting ships and came home.
    expect(seen?.reason).toBe('nothingToStrike');
    expect(menAcross(sim)).toEqual([]);
    for (const [ship, home] of homes) {
      const state = sim.world.get(ship, Vehicle);
      expect(state.moored).toBe(true);
      expect(landOf(state.mooring)).toBe(home);
      expect(vehiclePassengers(state)).toEqual([]);
    }
    for (const e of sim.world.query(Settler, Owner)) expect(sim.world.has(e, Rider)).toBe(false);
  });

  it('lets its men go where they stand once they fought on alone past their time, the ships home', () => {
    // The men fell no building here, so the headquarters outlasts them.
    const { sim } = landingWorld();
    let seen: OperationView | undefined;
    const until = (reached: (view: OperationView) => boolean): void =>
      runUntil(sim, LANDING_LIMIT_TICKS, () => {
        seen = landings(sim)[0] ?? seen;
        return seen !== undefined && reached(seen);
      });
    const onlyHelms = (view: OperationView): boolean =>
      (view.landing?.ships ?? []).every(
        (ship) => vehiclePassengers(sim.world.get(ship.vehicle, Vehicle)).length === 1,
      );
    until((view) => view.state === 'acting' && onlyHelms(view));
    expect(seen?.state).toBe('acting');
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no AI seat');
    /** As if they had already stood ashore `ticks` longer. */
    const age = (ticks: number): void => {
      for (const op of sim.world.mut(carrier, ComputerOperations).operations) op.since -= ticks;
    };
    age(LANDING_SHORE_STAY_TICKS);
    until(() => shipsHomeEmpty(sim));
    expect(seen?.state).toBe('acting');
    age(LANDING_ASHORE_ALONE_TICKS);
    until((view) => view.state === 'done');
    expect(seen?.reason).toBe('timedOut');
    expect(seen?.members).toEqual([]);
    expect(foeHeadquarters(sim)).not.toBeNull();
    expect(shipsHomeEmpty(sim)).toBe(true);
  });

  it('sets ashore again a man back aboard a waiting ship, and orders the rest the while', () => {
    const { sim } = landingWorld();
    let seen: OperationView | undefined;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      seen = landings(sim)[0] ?? seen;
      return seen?.state === 'acting' && menAcross(sim).length > 1;
    });
    const [boarder, straggler] = menAcross(sim);
    const ship = seen?.landing?.ships.find((s) => s.leg === 'waiting');
    if (boarder === undefined || straggler === undefined || ship === undefined)
      throw new Error('setup: no men ashore or no waiting ship');
    sim.enqueueSetup({ kind: 'attachToVehicle', entity: boarder, vehicle: ship.vehicle });
    const inside = (): boolean =>
      vehiclePassengers(sim.world.get(ship.vehicle, Vehicle)).some((p) => p.entity === boarder && p.inside);
    runUntil(sim, LANDING_LIMIT_TICKS, inside);
    expect(inside()).toBe(true);
    // A man far off the objective with no order left, who the next decision must order on.
    sim.world.mut(straggler, Position).x = positionOfNode(STRAGGLER_AT.x, STRAGGLER_AT.y).x;
    sim.world.mut(straggler, Position).y = positionOfNode(STRAGGLER_AT.x, STRAGGLER_AT.y).y;
    sim.world.remove(straggler, PlayerOrder);
    sim.world.remove(straggler, MoveGoal);
    sim.world.remove(straggler, PathFollow);
    runUntil(sim, COMPUTER_DECISION_INTERVAL_TICKS, () => false);
    expect(sim.world.tryGet(straggler, PlayerOrder)?.attackMove).toBeDefined();
    runUntil(sim, 2 * COMPUTER_DECISION_INTERVAL_TICKS, () => false);
    expect(sim.world.has(boarder, Rider)).toBe(false);
  });

  it('takes the survivors home once half the men set ashore fell', () => {
    const { sim, fleet } = landingWorld();
    let seen: OperationView | undefined;
    let struck = false;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      seen = landings(sim)[0] ?? seen;
      if (seen?.state === 'done') return shipsHomeEmpty(sim);
      const across = menAcross(sim);
      if (struck || seen?.state !== 'acting' || across.length < fleet * SHIP_SEATS) return false;
      struck = true;
      for (const e of across.slice(0, Math.ceil(across.length / 2))) sim.world.destroy(e);
      return false;
    });
    expect(struck).toBe(true);
    expect(seen?.reason).toBe('losses');
    expect(foeHeadquarters(sim)).not.toBeNull();
    expect(menAcross(sim)).toEqual([]);
    expect(shipsHomeEmpty(sim)).toBe(true);
    for (const e of sim.world.query(Settler, Owner)) expect(sim.world.has(e, Rider)).toBe(false);
  });

  it('casts the fleet off together and sets the wave ashore once every ship lies at its shore', () => {
    const { sim } = landingWorld();
    let castOff = false;
    let landedFirst = false;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      const op = landings(sim)[0];
      if (op?.landing == null) return false;
      const states = op.landing.ships.map((ship) => ({ ship, state: sim.world.get(ship.vehicle, Vehicle) }));
      if (!castOff && states.some(({ state }) => !state.moored)) {
        castOff = true;
        for (const { state } of states) expect(crewInside(state)).toBe(true);
      }
      if (menAcross(sim).length === 0) return false;
      landedFirst = true;
      for (const { ship, state } of states) {
        const atShore = state.mooring?.hx === ship.shore.hx && state.mooring.hy === ship.shore.hy;
        expect(ship.leg !== 'out' || (state.moored && atShore)).toBe(true);
      }
      return true;
    });
    expect(castOff).toBe(true);
    expect(landedFirst).toBe(true);
  });

  it('docks once more at a shore it was refused at with no other to try, then sails home', () => {
    const { sim } = landingWorld({
      ships: LANDING_BIG_SHIPS - 1,
      seats: STORM_SHIP_SEATS,
      colony: true,
      foe: [{ buildingType: FARM_TYPE, at: FOE_FARM }],
    });
    let seen: OperationView | undefined;
    let walled = false;
    let refusedAt: number | null = null;
    let retried = false;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      seen = landings(sim)[0] ?? seen;
      const ship = seen?.landing?.ships[0];
      if (ship === undefined) return false;
      if (!walled && seen?.state === 'moving') {
        walled = true;
        // Hulls of the seat's own on every water node the ship could moor from at its shore, and along
        // the whole coast of the colony island, so every other berth is taken.
        const terrain = terrainOf(sim);
        const ring = [...hexagonRing(ship.shore, SHIP_DOOR_DISTANCE)]
          .map(({ point }) => ({ x: point.hx, y: point.hy }))
          .filter(({ x, y }) => terrain.inBounds(x, y) && terrain.isWater(terrain.nodeAt(x, y)));
        for (const at of [...ring, ...COLONY_COAST_WATER])
          createVehicle(sim.world, ctxOf(sim), { vehicleType: SHIP, ...at, tribe: VIKING, owner: SEAT });
      }
      const state = sim.world.get(ship.vehicle, Vehicle);
      const atShore =
        state.moored && state.mooring?.hx === ship.shore.hx && state.mooring.hy === ship.shore.hy;
      const still = !sim.world.has(ship.vehicle, VehicleDrive) && state.heldGoal === null && !atShore;
      if (walled && refusedAt === null && ship.leg === 'out' && still) refusedAt = sim.tick;
      if (refusedAt !== null && sim.tick === refusedAt + COMPUTER_DECISION_INTERVAL_TICKS)
        retried = ship.leg === 'out';
      return ship.leg === 'back';
    });
    expect(refusedAt).not.toBeNull();
    expect(retried).toBe(true);
    expect(seen?.landing?.ships[0]?.leg).toBe('back');
  });

  it('holds the landing back while the fire of the shelters it believes the foe holds outweighs it', () => {
    const { sim } = landingWorld({ men: LANDING_BIG_SHIPS * MEN_PER_SHIP, shelterFire: true });
    runUntil(sim, DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS, () => {
      expect(landings(sim)).toEqual([]);
      return false;
    });
  });

  it('plays a restored game as the one it was saved from, its berth tower and shore choices included', () => {
    const { sim } = landingWorld({
      men: BERTH_TOWER_MEN,
      foe: [{ buildingType: TOWER_TYPE, at: BERTH_TOWER }],
    });
    runUntil(sim, DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS, () => false);
    // The ship nearest the tower leaves the fleet, and the game is saved and restored.
    const first = seatShips(sim).sort((a, b) => a - b)[0];
    if (first !== undefined) sim.world.destroy(first);
    sim.step();
    const save = parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim))));
    const restored = restoreSimulation(save, { content: sim.content, map: islands(false) });
    expect(restored.hashState()).toBe(sim.hashState());
    for (let i = 0; i < DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS; i++) {
      sim.step();
      restored.step();
    }
    expect(restored.hashState()).toBe(sim.hashState());
  });

  it('plays a game restored on the tick a land was found no way to as the one it was saved from', () => {
    const { sim } = landingWorld({
      colony: true,
      foe: [
        ...BLOCKING_TOWERS.map((at) => ({ buildingType: TOWER_TYPE, at })),
        { buildingType: FARM_TYPE, at: FAR_COLONY_FARM },
      ],
    });
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no AI seat');
    runUntil(
      sim,
      DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS,
      () => (sim.world.tryGet(carrier, ComputerNoWay)?.lands.length ?? 0) > 0,
    );
    expect(sim.world.tryGet(carrier, ComputerNoWay)?.lands.length).toBeGreaterThan(0);
    const save = parseSaveGame(JSON.parse(serializeSaveGame(exportSaveGame(sim))));
    const restored = restoreSimulation(save, { content: sim.content, map: islands(true) });
    expect(restored.hashState()).toBe(sim.hashState());
    let opened: OperationView | undefined;
    let reopened: OperationView | undefined;
    for (let i = 0; i < DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS; i++) {
      sim.step();
      restored.step();
      opened ??= landings(sim)[0];
      reopened ??= landings(restored)[0];
    }
    expect(restored.hashState()).toBe(sim.hashState());
    expect(opened).toBeDefined();
    expect(reopened?.since).toBe(opened?.since);
    expect(reopened?.target).toEqual(opened?.target);
  });

  it('sails and moors out of the reach of the tower it believes guards the coast', () => {
    const { sim } = landingWorld({ foe: [{ buildingType: TOWER_TYPE, at: COAST_TOWER }] });
    const tower = foeBuildingAt(sim, COAST_TOWER);
    const at = tower === null ? null : nodeOfEntity(sim.world, tower);
    if (at === null) throw new Error('setup: no coast tower');
    let seen: OperationView | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      seen = landings(sim)[0] ?? seen;
      for (const ship of seen?.landing?.ships ?? []) {
        const node = nodeOfEntity(sim.world, ship.vehicle);
        if (node !== null) nearest = Math.min(nearest, nodeManhattan(node, at));
      }
      return (seen?.landing?.landed ?? 0) > 0;
    });
    expect(seen?.landing?.landed).toBeGreaterThan(0);
    for (const ship of seen?.landing?.ships ?? [])
      expect(nodeManhattan(ship.shore, at)).toBeGreaterThan(RAID_TOWER_CLEARANCE_NODES);
    expect(nearest).toBeGreaterThan(RAID_TOWER_CLEARANCE_NODES);
  });

  it('storms the headquarters first, then the tower covering it, and sails home once both fell', () => {
    const { sim } = landingWorld({
      armed: true,
      seats: STORM_SHIP_SEATS,
      foe: [{ buildingType: TOWER_TYPE, at: FOE_FAR_TOWER }],
    });
    const struck = strikeInTurn(sim, [FOE_HQ, FOE_FAR_TOWER]);
    expect(struck.order).toEqual([FOE_HQ, FOE_FAR_TOWER]);
    expect(struck.seen?.reason).toBe('nothingToStrike');
    expect(menAcross(sim)).toEqual([]);
    expect(shipsHomeEmpty(sim)).toBe(true);
  });

  it('sails no landing on a rival whose army it never saw, knowing no other', () => {
    const { sim } = landingWorld({
      fog: FOG_MODE.CLASSIC_FOG_OF_WAR,
      armed: true,
      seats: STORM_SHIP_SEATS,
    });
    runUntil(sim, DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS, () => {
      expect(landings(sim)).toEqual([]);
      return false;
    });
  });

  it('raids a rival colony with a band sized to it while too few ships lie free for his headquarters, and comes home', () => {
    const ships = LANDING_BIG_SHIPS - 1;
    const { sim } = landingWorld({ ships, colony: true, foe: [{ buildingType: FARM_TYPE, at: FOE_FARM }] });
    const terrain = terrainOf(sim);
    const colonyLand = terrain.componentOf(terrain.nodeAtClamped(FOE_FARM.x, FOE_FARM.y));
    const struck = strikeInTurn(sim, [FOE_FARM]);
    const target = struck.seen?.target;
    expect(
      target === undefined ? null : terrain.componentOf(terrain.nodeAtClamped(target.hx, target.hy)),
    ).toBe(colonyLand);
    expect(struck.seen?.landing?.startMen).toBe(COLONY_RAID_LEAST_MEN);
    // The band strikes the farm, and with nothing left there comes home.
    expect(struck.order).toEqual([FOE_FARM]);
    expect(struck.seen?.reason).toBe('nothingToStrike');
    expect(menOf(sim, SEAT, colonyLand)).toEqual([]);
    expect(shipsHomeEmpty(sim)).toBe(true);
  });

  it('rescues its colony with men ashore that outweigh the band, beats it and sails home', () => {
    const { sim } = landingWorld({ colony: true, armed: true });
    const terrain = terrainOf(sim);
    const colonyLand = terrain.componentOf(terrain.nodeAtClamped(FOE_FARM.x, FOE_FARM.y));
    // The colony saw the band land, as its own defence notes it.
    const threat = { men: RAIDERS, at: { hx: FOE_FARM.x, hy: FOE_FARM.y }, since: sim.tick };
    settleColony(sim, colonyLand, threat);
    spawnBand(sim, RAIDERS, FOE_FARM, GUARD_RANK, FOE);
    let seen: OperationView | undefined;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      seen = rescues(sim)[0] ?? seen;
      return seen?.state === 'done' && shipsHomeEmpty(sim);
    });
    const target = seen?.target;
    expect(
      target === undefined ? null : terrain.componentOf(terrain.nodeAtClamped(target.hx, target.hy)),
    ).toBe(colonyLand);
    // Every man weighs the same: the fewest set ashore that outweigh the band by the landing's edge.
    expect(seen?.landing?.landed).toBe(Math.ceil((RAIDERS * LANDING_EDGE.num) / LANDING_EDGE.den));
    expect(seen?.reason).toBe('nothingToStrike');
    expect(menOf(sim, FOE, colonyLand)).toEqual([]);
    expect(menOf(sim, SEAT, colonyLand)).toEqual([]);
  });

  it('rescues its colony while its posture holds the army home, and raids nothing', () => {
    const { sim } = landingWorld({ colony: true, foe: [{ buildingType: FARM_TYPE, at: FOE_FARM }] });
    const terrain = terrainOf(sim);
    const colonyLand = terrain.componentOf(terrain.nodeAtClamped(FOE_FARM.x, FOE_FARM.y));
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no AI seat');
    // A foe army far stronger than the seat's, beyond his headquarters from the colony, keeps the seat
    // defending at home.
    spawnBand(sim, OUTMATCHING_FOES, FOE_ARMY, GUARD_RANK, FOE);
    let seen: OperationView | undefined;
    runUntil(sim, DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS, () => {
      seen = landings(sim)[0] ?? seen;
      return seen !== undefined;
    });
    // Holding home, the seat raids no colony of the foe's.
    expect(seen).toBeUndefined();
    expect(militaryOrdersOf(sim.world, SEAT).launchRatio).toBeNull();
    const threat = { men: RAIDERS, at: { hx: FOE_FARM.x, hy: FOE_FARM.y }, since: sim.tick };
    settleColony(sim, colonyLand, threat);
    spawnBand(sim, RAIDERS, FOE_FARM, GUARD_RANK, FOE);
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      seen = rescues(sim)[0] ?? seen;
      return (seen?.landing?.landed ?? 0) > 0;
    });
    expect(seen?.kind).toBe('rescue');
    expect(seen?.landing?.landed).toBeGreaterThan(0);
  });

  it('rescues a colony still founding, before its first building, from a ship and band at its site', () => {
    // As for the moored ship by a standing colony, the seats carry men enough to outweigh its load.
    const { sim } = landingWorld({ colony: true, armed: true, shelterFire: true, seats: STORM_SHIP_SEATS });
    const terrain = terrainOf(sim);
    const colonyLand = terrain.componentOf(terrain.nodeAtClamped(COLONY_STORE.x, COLONY_STORE.y));
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no AI seat');
    // With no building yet, the garrison notes no band: the enemy ship moored by the site is the trigger.
    const site = { hx: COLONY_STORE.x, hy: COLONY_STORE.y };
    const colony = blankColony(colonyLand, { phase: 'founding', site, threat: null });
    sim.world.add(carrier, ComputerColony, { colonies: [colony], rejected: [], retryAt: 0 });
    createVehicle(sim.world, ctxOf(sim), {
      vehicleType: SHIP,
      ...NEAR_BERTH.water,
      tribe: VIKING,
      owner: FOE,
    });
    spawnBand(sim, RAIDERS, NEAR_BERTH.landed, GUARD_RANK, FOE);
    let seen: OperationView | undefined;
    runUntil(sim, DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS, () => {
      seen = rescues(sim)[0] ?? seen;
      return seen !== undefined;
    });
    expect(seen).toBeDefined();
  });

  it("waits before it sends again a rescue that turned back from a rival's men at its shore", () => {
    const { sim } = landingWorld({ colony: true, armed: true });
    const terrain = terrainOf(sim);
    const colonyLand = terrain.componentOf(terrain.nodeAtClamped(COLONY_STORE.x, COLONY_STORE.y));
    // The band stands inside the watch by the channel; more of the rival's men, outweighing the rescue, stand
    // on the shore just beyond it, where its sizing does not look.
    const threat = { men: RAIDERS, at: { hx: WATCH_EDGE_BAND.x, hy: WATCH_EDGE_BAND.y }, since: sim.tick };
    settleColony(sim, colonyLand, threat);
    spawnBand(sim, RAIDERS, WATCH_EDGE_BAND, GUARD_RANK, FOE);
    spawnBand(sim, 2 * BEYOND_WATCH_RANK, CHANNEL_SHORE, BEYOND_WATCH_RANK, FOE);
    let first: OperationView | undefined;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      first = rescues(sim)[0] ?? first;
      return first?.state === 'done';
    });
    expect(first?.reason).toBe('outmatched');
    runUntil(sim, DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS, () => {
      expect(rescues(sim).filter((op) => op.id !== first?.id)).toEqual([]);
      return false;
    });
  });

  it("sends no rescue at a rival's men on the colony's island beyond its watch", () => {
    const { sim } = landingWorld({ colony: true, armed: true });
    const terrain = terrainOf(sim);
    const colonyLand = terrain.componentOf(terrain.nodeAtClamped(COLONY_STORE.x, COLONY_STORE.y));
    // The garrison noted a band lately, and a rival's men stand on the island's north shore.
    const threat = { men: RAIDERS, at: { hx: COLONY_STORE.x, hy: COLONY_STORE.y }, since: sim.tick };
    settleColony(sim, colonyLand, threat);
    spawnBand(sim, RAIDERS, BEYOND_WATCH, GUARD_RANK, FOE);
    runUntil(sim, DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS, () => {
      expect(rescues(sim)).toEqual([]);
      return false;
    });
  });

  it('crews a rescue and a landing that open on one decision with ships and men of their own', () => {
    const { sim, fleet } = landingWorld({ colony: true, armed: true, ships: 0 });
    const terrain = terrainOf(sim);
    const colonyLand = terrain.componentOf(terrain.nodeAtClamped(FOE_FARM.x, FOE_FARM.y));
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no AI seat');
    launchShips(sim, fleet + RESCUE_SHIPS);
    spawnBand(sim, RESCUE_SHIPS * MEN_PER_SHIP, { x: BARRACKS.x - 6, y: BARRACKS.y - 8 }, ARMY_RANK, SEAT);
    // The band lands on the colony just before the decision the landing opens on.
    runUntil(sim, BOTH_OPEN_AT, () => sim.tick >= BOTH_OPEN_AT);
    const threat = { men: RAIDERS, at: { hx: FOE_FARM.x, hy: FOE_FARM.y }, since: sim.tick };
    settleColony(sim, colonyLand, threat);
    spawnBand(sim, RAIDERS, FOE_FARM, GUARD_RANK, FOE);
    let attack: OperationView | undefined;
    let rescue: OperationView | undefined;
    runUntil(sim, DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS, () => {
      attack = landings(sim)[0] ?? attack;
      rescue = rescues(sim)[0] ?? rescue;
      return attack !== undefined || rescue !== undefined;
    });
    if (attack === undefined || rescue === undefined) throw new Error('both must open on one decision');
    expect(attack.since).toBe(rescue.since);
    const rescueShips = new Set(rescue.landing?.ships.map((ship) => ship.vehicle));
    expect(attack.landing?.ships.filter((ship) => rescueShips.has(ship.vehicle))).toEqual([]);
    expect(attack.members.filter((e) => rescue?.members.includes(e))).toEqual([]);
  });

  it.each([
    ['by the colony', true],
    ['far off on its land', false],
  ])('rescues its colony from an enemy ship moored %s only within its watch', (_, near) => {
    // The house bow gives the colony's buildings their watch, and the seats carry men enough to outweigh
    // the load the seat reckons the ship still holds.
    const { sim } = landingWorld({ colony: true, armed: true, shelterFire: true, seats: STORM_SHIP_SEATS });
    const terrain = terrainOf(sim);
    const colonyLand = terrain.componentOf(terrain.nodeAtClamped(COLONY_STORE.x, COLONY_STORE.y));
    const carrier = aiControlEntity(sim.world, SEAT);
    if (carrier === null) throw new Error('setup: no AI seat');
    // No band noted by the colony's garrison: the ship and the men off it are all the seat sees.
    settleColony(sim, colonyLand, null);
    const berth = near ? NEAR_BERTH : FAR_BERTH;
    createVehicle(sim.world, ctxOf(sim), { vehicleType: SHIP, ...berth.water, tribe: VIKING, owner: FOE });
    spawnBand(sim, RAIDERS, berth.landed, GUARD_RANK, FOE);
    let seen: OperationView | undefined;
    runUntil(sim, DECISIONS_TO_OPEN * COMPUTER_DECISION_INTERVAL_TICKS, () => {
      seen = rescues(sim)[0] ?? seen;
      return seen !== undefined;
    });
    expect(seen !== undefined).toBe(near);
  });

  it('sails on and lands when its posture turns to defence against a far army while the fleet is out', () => {
    const { sim } = landingWorld();
    let seen: OperationView | undefined;
    let mustered = false;
    let defending = false;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      seen = landings(sim)[0] ?? seen;
      if (!mustered && seen?.state === 'moving') {
        mustered = true;
        spawnBand(sim, OUTMATCHING_FOES, FOE_ARMY, GUARD_RANK, FOE);
      }
      if (mustered && militaryOrdersOf(sim.world, SEAT).launchRatio === null) defending = true;
      return (seen?.landing?.landed ?? 0) > 0 || seen?.state === 'withdrawing' || seen?.state === 'done';
    });
    expect(defending).toBe(true);
    expect(seen?.reason).toBeNull();
    expect(seen?.landing?.landed).toBeGreaterThan(0);
  });

  it('turns the fleet home without landing once a band raids home', () => {
    const { sim } = landingWorld();
    let seen: OperationView | undefined;
    let raided = false;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      seen = landings(sim)[0] ?? seen;
      if (seen?.state === 'done') return shipsHomeEmpty(sim);
      if (!raided && seen?.state === 'moving') {
        raided = true;
        spawnBand(sim, RAIDERS, { x: SEAT_HQ.x + GUARD_OFFSET, y: SEAT_HQ.y }, GUARD_RANK, FOE);
      }
      return false;
    });
    expect(raided).toBe(true);
    expect(seen?.reason).toBe('defenceMode');
    expect(seen?.landing?.landed).toBe(0);
    expect(menAcross(sim)).toEqual([]);
  });

  it('turns back without landing when the enemy at the shore outweighs the wave', () => {
    const { sim, fleet } = landingWorld();
    let seen: OperationView | undefined;
    let guarded = false;
    runUntil(sim, LANDING_LIMIT_TICKS, () => {
      seen = landings(sim)[0] ?? seen;
      if (seen?.state === 'done') return shipsHomeEmpty(sim);
      // The guards arrive with the first ship at its shore, so neither the launch nor the posture saw them.
      const ashore = seen?.landing?.ships.find((ship) => {
        const state = sim.world.get(ship.vehicle, Vehicle);
        return state.moored && state.mooring?.hx === ship.shore.hx && state.mooring.hy === ship.shore.hy;
      });
      if (guarded || seen?.state !== 'moving' || ashore === undefined) return false;
      guarded = true;
      const shore = ashore.shore;
      const post = { x: shore.hx + GUARD_OFFSET / 2, y: shore.hy - GUARD_OFFSET };
      spawnBand(sim, GUARD_FACTOR * fleet * MEN_PER_SHIP, post, GUARD_RANK, FOE);
      return false;
    });
    expect(guarded).toBe(true);
    expect(seen?.reason).toBe('outmatched');
    expect(seen?.landing?.landed).toBe(0);
    expect(menAcross(sim)).toEqual([]);
    for (const ship of seatShips(sim)) expect(vehiclePassengers(sim.world.get(ship, Vehicle))).toEqual([]);
  });
});
