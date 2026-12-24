import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AiControl,
  Building,
  type ColonyScout,
  ComputerColony,
  type ComputerColonyState,
  computerModuleEnables,
  JobAssignment,
  Owner,
  Settler,
  setStockAmount,
  Vehicle,
} from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation, type TerrainMap } from '../../../../src/index.js';
import { NO_COMPONENT } from '../../../../src/nav/terrain/index.js';
import { anchorNodeOf } from '../../../../src/systems/ai-shared/node-geometry.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import { AI_PROFILES } from '../../../../src/systems/computer-player/difficulty.js';
import {
  type BuildOrderEntry,
  buildOrderModule,
  DEFAULT_BUILD_ORDER,
  orderSteps,
  SeatSupply,
} from '../../../../src/systems/computer-player/index.js';
import {
  type JoineryRole,
  joineryRoles,
  SHIP_JOINERY_SHORE_RINGS,
} from '../../../../src/systems/computer-player/joinery-role.js';
import * as seaRoute from '../../../../src/systems/computer-player/sea-route.js';
import {
  landingFleetShips,
  tuneCraftCounters,
} from '../../../../src/systems/computer-player/workforce/craft.js';
import { findVehicleSite } from '../../../../src/systems/footprint/index.js';
import type { SystemContext } from '../../../../src/systems/index.js';
import { createVehicle, removeVehicle } from '../../../../src/systems/vehicles/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placedType, placing } from '../../../fixtures/buildings.js';
import { blankColony, editColony } from '../../../fixtures/colony-islands.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import {
  BARRACKS_TYPE,
  BUILDER,
  CARRIER,
  completeSites,
  ctxOf,
  HQ_TYPE,
  IRON,
  JOINER,
  JOINERY_TYPE,
  oneLine,
  postGatherer,
  SEAT,
  spawnMen,
  TOOL_IRON,
  TOWER_TYPE,
  VIKING,
  WOOD,
} from '../support.js';

const ENEMY = SEAT + 1;
const GRASS = 0;
/** Walkable ground no building stands on. */
const SCREE = 18;
const WATER = 1;
const JOINERY_02_TYPE = 60;
const JOINERY_03_TYPE = 61;
const DRUID_TYPE = 62;
const SHIP_HOUSE_TYPE = 63;
const CATAPULT_HOUSE_TYPE = 64;
const SHIP_SMALL = 3;
const CATAPULT = 5;
/** The real small ship's and catapult's free-size classes. */
const SHIP_LOGIC_SIZE = 2;
const CATAPULT_LOGIC_SIZE = 1;
/** The vehicle goods the top-tier joinery's crew builds on a yard. */
const SHIP_GOOD = 40;
const TRADE_SHIP_GOOD = 43;
const TRADE_SHIP_HOUSE_TYPE = 65;
const SHIP_BIG = 4;
const CATAPULT_GOOD = 41;
/** A good no collector gathers, in the small ship's bill under {@link fleetContent}'s `hidesInShips`. */
const HIDE_GOOD = 42;
/** The real top-tier joinery's joiner seats. */
const TOP_JOINERY_JOINERS = 3;
/** The real small-ship yard body, rows -2..2 and five wide at the middle, its door on the shore. */
const SHIP_HULL = [
  [-1, -2],
  [0, -2],
  [1, -2],
  [-2, -1],
  [-1, -1],
  [0, -1],
  [1, -1],
  [-2, 0],
  [-1, 0],
  [0, 0],
  [1, 0],
  [2, 0],
  [-2, 1],
  [-1, 1],
  [0, 1],
  [1, 1],
  [-1, 2],
  [0, 2],
  [1, 2],
].map(([dx, dy]) => ({ dx: dx as number, dy: dy as number }));
const SHIP_DOOR = { dx: -2, dy: 3 };
/** The real catapult yard body and door. */
const CATAPULT_BODY = [
  [-1, -1],
  [0, -1],
  [-1, 0],
  [0, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
].map(([dx, dy]) => ({ dx: dx as number, dy: dy as number }));
const CATAPULT_DOOR = { dx: -1, dy: 2 };

/** The AI fixture with the joinery chain up to its top tier, the druid hut, and the yards of a small ship
 *  raised on water, whose `logicSize` the shore affinity reads, and of a catapult. The top tier's three
 *  joiners build the two vehicles out of the stores' wood, and iron tools; with `hidesInShips` the ship's
 *  bill and the iron tool also take a hide each. */
function fleetContent(hidesInShips = false): ContentSet {
  const base = aiContent();
  const bill = [{ goodType: WOOD, amount: 2 }];
  const hide = { goodType: HIDE_GOOD, amount: 1 };
  return parseContentSet(
    withLooks({
      ...base,
      landscape: [
        ...(base.landscape ?? []),
        { typeId: SCREE, id: 'scree', walkable: true, buildable: false },
      ],
      goods: [
        ...base.goods,
        { typeId: SHIP_GOOD, id: 'ship_small', weight: 0, vehicleHouse: SHIP_HOUSE_TYPE },
        { typeId: TRADE_SHIP_GOOD, id: 'ship_big', weight: 0, vehicleHouse: TRADE_SHIP_HOUSE_TYPE },
        { typeId: CATAPULT_GOOD, id: 'catapult', weight: 0, vehicleHouse: CATAPULT_HOUSE_TYPE },
        { typeId: HIDE_GOOD, id: 'leather', weight: 1 },
      ],
      buildings: [
        ...base.buildings.map((b) =>
          b.typeId === JOINERY_TYPE ? { ...b, upgradeTarget: JOINERY_02_TYPE } : b,
        ),
        {
          typeId: JOINERY_02_TYPE,
          id: 'work_joinery_02',
          kind: 'workplace',
          upgradeTarget: JOINERY_03_TYPE,
          construction: bill,
        },
        {
          typeId: JOINERY_03_TYPE,
          id: 'work_joinery_03',
          kind: 'workplace',
          construction: bill,
          workers: [
            { jobType: JOINER, count: TOP_JOINERY_JOINERS },
            { jobType: CARRIER, count: 1 },
          ],
          produces: [SHIP_GOOD, TRADE_SHIP_GOOD, CATAPULT_GOOD, TOOL_IRON],
          recipes: [SHIP_GOOD, TRADE_SHIP_GOOD, CATAPULT_GOOD, TOOL_IRON].map((goodType) => ({
            inputs: hidesInShips && goodType === TOOL_IRON ? [hide] : [],
            outputs: [{ goodType, amount: 1 }],
            ticks: 180,
          })),
        },
        { typeId: DRUID_TYPE, id: 'work_druid_01', kind: 'workplace', construction: bill },
        {
          typeId: SHIP_HOUSE_TYPE,
          id: 'ship_small',
          kind: 'vehicle',
          vehicleType: SHIP_SMALL,
          ignoreContinents: true,
          construction: hidesInShips ? [...bill, hide] : bill,
          footprint: { blocked: SHIP_HULL, familyBody: SHIP_HULL, reserved: SHIP_HULL, door: SHIP_DOOR },
        },
        {
          typeId: TRADE_SHIP_HOUSE_TYPE,
          id: 'ship_big',
          kind: 'vehicle',
          vehicleType: SHIP_BIG,
          ignoreContinents: true,
          construction: bill,
          footprint: { blocked: SHIP_HULL, familyBody: SHIP_HULL, reserved: SHIP_HULL, door: SHIP_DOOR },
        },
        {
          typeId: CATAPULT_HOUSE_TYPE,
          id: 'catapult',
          kind: 'vehicle',
          vehicleType: CATAPULT,
          construction: bill,
          footprint: {
            blocked: CATAPULT_BODY,
            familyBody: CATAPULT_BODY,
            reserved: CATAPULT_BODY,
            door: CATAPULT_DOOR,
          },
        },
      ],
      vehicles: [
        {
          typeId: SHIP_SMALL,
          id: 'ship_small',
          jobId: 52,
          hitpoints: 5000,
          stockSlots: 50,
          passengerSlots: 19,
          logicSize: SHIP_LOGIC_SIZE,
          cargoGoods: [WOOD],
        },
        {
          typeId: SHIP_BIG,
          id: 'ship_big',
          jobId: 53,
          hitpoints: 5000,
          stockSlots: 200,
          passengerSlots: 9,
          logicSize: SHIP_LOGIC_SIZE,
          cargoGoods: [WOOD],
        },
        {
          typeId: CATAPULT,
          id: 'catapult',
          jobId: 54,
          hitpoints: 3000,
          stockSlots: 0,
          passengerSlots: 0,
          logicSize: CATAPULT_LOGIC_SIZE,
          cargoGoods: [],
        },
      ],
    }),
  );
}

/** A colony waiting for its second ship; the case adds the scout ship. */
const fittingOutColony = (scout: ColonyScout): ComputerColonyState => ({
  colonies: [blankColony(NO_COMPONENT, { phase: 'fittingOut', scout })],
  rejected: [],
  retryAt: 0,
});

const MAP_W = 128;
const MAP_H = 64;
/** Our shore: the sea fills half-cell columns `SEA_WEST..SEA_EAST - 1` from top to bottom. */
const SEA_WEST = 56;
const SEA_EAST = 80;
const HOME = { x: 24, y: 32 };
const ENEMY_HOME = { x: 104, y: 32 };
/** A lake on our side, nearer the base than the sea. */
const LAKE = { x0: 28, x1: 40, y0: 2, y1: 14 };
/** A bay the sea reaches into our land by: its south shore is where a ship yard fits, since the yard's
 *  door stands south of its hull and the sea's straight west shore admits none. */
const BAY = { x0: 44, x1: SEA_WEST, y0: 36, y1: 44 };
/** The same bay further south, far from the barracks. */
const FAR_BAY = { ...BAY, y0: 50, y1: 58 };

interface MapShape {
  readonly bridge?: boolean;
  readonly lake?: boolean;
  readonly bay?: typeof BAY | null;
}

/** A sea between our land and the enemy's reaching into ours by a bay, with a land bridge over it or a
 *  lake on our side on request. */
function seaMap({ bridge = false, lake = false, bay = BAY }: MapShape = {}): TerrainMap {
  const typeIds = new Array<number>(MAP_W * MAP_H).fill(GRASS);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const sea = x >= SEA_WEST && x < SEA_EAST && !(bridge && y >= HOME.y - 2 && y < HOME.y + 2);
      const pond = lake && x >= LAKE.x0 && x < LAKE.x1 && y >= LAKE.y0 && y < LAKE.y1;
      const inlet = bay !== null && x >= bay.x0 && x < bay.x1 && y >= bay.y0 && y < bay.y1;
      if (sea || pond || inlet) typeIds[y * MAP_W + x] = WATER;
    }
  }
  return { resolution: 'half-cell', width: MAP_W, height: MAP_H, typeIds };
}

function landMap(): TerrainMap {
  return {
    resolution: 'half-cell',
    width: MAP_W,
    height: MAP_H,
    typeIds: new Array(MAP_W * MAP_H).fill(GRASS),
  };
}

interface Site {
  readonly buildingType: number;
  readonly x: number;
  readonly y: number;
  readonly owner?: number;
}

/** Our HQ, the enemy's unless `enemyHq` is false, and `sites`, all standing. */
function world(
  map: TerrainMap,
  sites: readonly Site[] = [],
  enemyHq = true,
  content = fleetContent(),
): Simulation {
  const sim = new Simulation({ seed: 1, content, map });
  for (const player of [SEAT, ENEMY])
    sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player, tribes: [VIKING] });
  const all: Site[] = [
    { buildingType: HQ_TYPE, ...HOME },
    ...(enemyHq ? [{ buildingType: HQ_TYPE, ...ENEMY_HOME, owner: ENEMY }] : []),
    ...sites,
  ];
  for (const { owner = SEAT, buildingType, ...at } of all) {
    sim.enqueueSetup({
      kind: 'placeBuilding',
      ...placing(sim.content, buildingType, VIKING),
      ...at,
      owner,
      force: true,
    });
  }
  sim.step();
  return sim;
}

function fleetCtx(sim: Simulation): SystemContext {
  return { ...ctxOf(sim), content: fleetContent() };
}

function first(sim: Simulation, order: readonly BuildOrderEntry[]): Command | undefined {
  return [...buildOrderModule(oneLine(order)).run(sim.world, fleetCtx(sim), SEAT)][0];
}

function placeEntry(
  test: (entry: Extract<BuildOrderEntry, { kind: 'place' }>) => boolean,
): Extract<BuildOrderEntry, { kind: 'place' }> {
  for (const entry of orderSteps(DEFAULT_BUILD_ORDER))
    if (entry.kind === 'place' && test(entry)) return entry;
  throw new Error('entry missing from the default list');
}

const shipJoinery = placeEntry((e) => e.role === 'ship');
const heldCatapultJoinery = placeEntry((e) => e.role === 'catapult');
/** The catapult joinery's step without its hold for the late game's settlement and clock, which these
 *  seats never reach. */
const { holdUntil: _lateGame, ...catapultJoinery } = heldCatapultJoinery;
/** The ship joinery's placement without its sea gate, so the shore affinity is tested on any map. */
const shoreJoinery: BuildOrderEntry = {
  kind: 'place',
  building: 'work_joinery_03',
  count: 1,
  near: [{ kind: 'shore' }],
};

function isWaterAt(map: TerrainMap, x: number, y: number): boolean {
  return map.typeIds[y * MAP_W + x] === WATER;
}

describe('build order - the sea route', () => {
  it('needs a ship only when the nearest enemy headquarters stands on another continent', () => {
    const overSea = world(seaMap());
    expect(seaRoute.rivalOverSea(overSea.world, fleetCtx(overSea), SEAT)).toBe(true);
    const bridged = world(seaMap({ bridge: true }));
    expect(seaRoute.rivalOverSea(bridged.world, fleetCtx(bridged), SEAT)).toBe(false);
    // Only a tower stands over the sea: no headquarters to sail for.
    const towerOnly = world(seaMap(), [{ buildingType: TOWER_TYPE, ...ENEMY_HOME, owner: ENEMY }], false);
    expect(seaRoute.rivalOverSea(towerOnly.world, fleetCtx(towerOnly), SEAT)).toBe(false);
  });
});

describe('build order - the shore affinity', () => {
  it('puts the ship joinery on our shore where its ship yard search finds a site', () => {
    const map = seaMap();
    const sim = world(map);
    const spot = first(sim, [shipJoinery]);
    if (spot?.kind !== 'placeBuilding') throw new Error('expected the ship joinery placement');
    expect(placedType(sim.content, spot)).toBe(JOINERY_03_TYPE);
    expect(spot.x).toBeLessThan(SEA_WEST);
    const terrain = sim.terrain;
    if (terrain === undefined) throw new Error('mapped sim');
    const yard = findVehicleSite(
      sim.world,
      fleetCtx(sim),
      terrain,
      SHIP_HOUSE_TYPE,
      VIKING,
      { hx: spot.x, hy: spot.y },
      terrain.nodeAt(spot.x, spot.y),
    );
    expect(yard.kind).toBe('site');
  });

  it('prefers the sea that reaches the enemy over a nearer lake, and takes the lake when no enemy lies over the sea', () => {
    const map = seaMap({ lake: true });
    const toSea = first(world(map), [shoreJoinery]);
    if (toSea?.kind !== 'placeBuilding') throw new Error('expected a shore placement');
    expect(toSea.x).toBeGreaterThan(LAKE.x1);
    const noEnemy = first(world(map, [], false), [shoreJoinery]);
    if (noEnemy?.kind !== 'placeBuilding') throw new Error('expected a lake placement');
    expect(noEnemy.y).toBeLessThan(LAKE.y1 + SHIP_JOINERY_SHORE_RINGS);
    expect(isWaterAt(map, noEnemy.x, noEnemy.y)).toBe(false);
  });
});

/** Each top-tier joinery of the seat with its role this decision, ascending id. */
function rolesOf(sim: Simulation): JoineryRole[] {
  const ctx = fleetCtx(sim);
  const roleOf = joineryRoles(sim.world, ctx, SEAT, () => seaRoute.rivalOverSea(sim.world, ctx, SEAT));
  return ownedBuildings(sim.world, SEAT)
    .filter((e) => sim.world.get(e, Building).buildingType === JOINERY_03_TYPE)
    .map(roleOf);
}

/** Runs `order` to the end, finishing each site. */
function buildOut(sim: Simulation, order: readonly BuildOrderEntry[]): void {
  for (let round = 0; round < 4; round++) {
    const command = first(sim, order);
    if (command === undefined) return;
    sim.enqueueSetup(command);
    sim.step();
    completeSites(sim);
  }
}

describe('build order - the top-tier joineries', () => {
  const BARRACKS_AT = { x: 30, y: 20 };

  function topJoineryRoles(map: TerrainMap, barracks = BARRACKS_AT): JoineryRole[] {
    const sim = world(map, [{ buildingType: BARRACKS_TYPE, ...barracks }]);
    buildOut(sim, [shipJoinery, catapultJoinery]);
    return rolesOf(sim);
  }

  it('raises a catapult joinery on a land map and a ship joinery besides on a sea map', () => {
    expect(topJoineryRoles(landMap())).toEqual(['catapult']);
    expect(topJoineryRoles(seaMap())).toEqual(['ship', 'catapult']);
  });
});

describe('workforce - the top-tier joineries’ roles', () => {
  const BARRACKS_AT = { x: 30, y: 20 };
  const BY_BARRACKS = { x: 30, y: 12 };
  const AWAY = { x: 44, y: 50 };
  /** Beside the far bay, whose yards lie past the yard search's reach from {@link BY_BARRACKS}. */
  const ABOVE_FAR_BAY = { x: 44, y: 46 };
  /** Wood in the headquarters for every yard bill a test runs. */
  const YARD_WOOD = 40;
  /** Long enough for a tuned crew to reach its vehicle and open the yard. */
  const YARD_OPENS_BY_TICKS = 400;
  /** Well past the crew's walk, the bill's fetch and the hammering. */
  const LAUNCH_BUDGET_TICKS = 6000;

  /** Hire `TOP_JOINERY_JOINERS` fresh men at `joinery` as its joiners, released to every product. */
  function crew(sim: Simulation, joinery: Entity): void {
    const hired = new Set([...sim.world.query(JobAssignment)]);
    spawnMen(sim, TOP_JOINERY_JOINERS, BUILDER);
    sim.step();
    for (const man of [...sim.world.query(Settler)].sort((a, b) => a - b)) {
      if (hired.has(man) || sim.world.get(man, Settler).jobType !== BUILDER) continue;
      sim.enqueueSetup({ kind: 'assignWorker', entity: man, building: joinery, jobPriority: [JOINER] });
      sim.enqueueSetup({ kind: 'setProductionGoods', entity: man, goods: [] });
    }
    sim.step();
  }

  function topJoineryAt(sim: Simulation, at: { x: number; y: number }): Entity {
    const found = ownedBuildings(sim.world, SEAT).find(
      (e) =>
        sim.world.get(e, Building).buildingType === JOINERY_03_TYPE &&
        anchorNodeOf(sim.world, e)?.hx === at.x &&
        anchorNodeOf(sim.world, e)?.hy === at.y,
    );
    if (found === undefined) throw new Error(`setup: no top-tier joinery at ${at.x}, ${at.y}`);
    return found;
  }

  /** One decision's craft selections, keyed by the joiners' workplace; applied to the sim. */
  function tuned(sim: Simulation): Map<Entity, (readonly number[])[]> {
    const ctx = fleetCtx(sim);
    const supply = SeatSupply.of(sim.world, ctx, SEAT, ownedBuildings(sim.world, SEAT), DEFAULT_BUILD_ORDER);
    const byWorkplace = new Map<Entity, (readonly number[])[]>();
    for (const c of tuneCraftCounters(sim.world, ctx, SEAT, supply, AI_PROFILES.hard)) {
      if (c.kind === 'demolish') sim.enqueueSetup(c);
      if (c.kind !== 'setProductionGoods') continue;
      const workplace = sim.world.get(c.entity, JobAssignment).workplace;
      byWorkplace.set(workplace, [...(byWorkplace.get(workplace) ?? []), c.goods]);
      sim.enqueueSetup(c);
    }
    sim.step();
    return byWorkplace;
  }

  function crewedJoineries(
    map: TerrainMap,
    spots: readonly { x: number; y: number }[],
    content = fleetContent(),
  ) {
    const sim = world(
      map,
      [
        { buildingType: BARRACKS_TYPE, ...BARRACKS_AT },
        ...spots.map((at) => ({ buildingType: JOINERY_03_TYPE, ...at })),
      ],
      true,
      content,
    );
    const joineries = spots.map((at) => topJoineryAt(sim, at));
    for (const joinery of joineries) crew(sim, joinery);
    // Iron comes in, so a crew past its fleet turns to iron tools.
    postGatherer(sim, IRON);
    return { sim, joineries };
  }

  const all = (good: number) => Array.from({ length: TOP_JOINERY_JOINERS }, () => [good]);

  it('puts a whole crew on catapults away from the water and another on ships by a sea seat’s shore', () => {
    const { sim, joineries } = crewedJoineries(seaMap({ bay: FAR_BAY }), [BY_BARRACKS, ABOVE_FAR_BAY]);
    const [byBarracks, away] = joineries;
    if (byBarracks === undefined || away === undefined) throw new Error('setup: two joineries');
    // The untuned crew has opened a yard on the water, whose body blocks it: the ship role holds.
    expect(
      ownedBuildings(sim.world, SEAT).some(
        (e) => sim.world.get(e, Building).buildingType === SHIP_HOUSE_TYPE,
      ),
    ).toBe(true);
    expect(tuned(sim)).toEqual(
      new Map([
        [byBarracks, all(CATAPULT_GOOD)],
        [away, all(SHIP_GOOD)],
      ]),
    );
    // Applied, the selections hold: the next decision issues nothing.
    expect(tuned(sim)).toEqual(new Map());
  });

  it('keeps the ship crew on its yard under the landing fleet, turns it to tools at the fleet, and back once one is lost', () => {
    const { sim, joineries } = crewedJoineries(seaMap(), [AWAY]);
    const [joinery] = joineries;
    if (joinery === undefined) throw new Error('setup: one joinery');
    expect(tuned(sim)).toEqual(new Map([[joinery, all(SHIP_GOOD)]]));
    // The untuned crew's yard on the water is no ship yet: one short of the fleet, the crew finishes it.
    expect(
      ownedBuildings(sim.world, SEAT).some(
        (e) => sim.world.get(e, Building).buildingType === SHIP_HOUSE_TYPE,
      ),
    ).toBe(true);
    const target = landingFleetShips(sim.world, fleetCtx(sim), SEAT, AI_PROFILES.hard);
    const fleet = Array.from({ length: target - 1 }, (_, i) => fleetShip(sim, i));
    expect(tuned(sim)).toEqual(new Map());
    fleet.push(fleetShip(sim, fleet.length));
    expect(tuned(sim)).toEqual(new Map([[joinery, all(TOOL_IRON)]]));
    const [sunk] = fleet;
    if (sunk === undefined) throw new Error('setup: a ship');
    removeVehicle(sim.world, fleetCtx(sim), sunk, 'script');
    expect(tuned(sim)).toEqual(new Map([[joinery, all(SHIP_GOOD)]]));
  });

  it('tears down the yard of a ship no crew in its reach works any more, and no other', () => {
    const { sim } = crewedJoineries(seaMap({ bay: FAR_BAY }), [BY_BARRACKS, ABOVE_FAR_BAY]);
    const yards = (house: number) =>
      ownedBuildings(sim.world, SEAT).filter((e) => sim.world.get(e, Building).buildingType === house);
    tuned(sim);
    for (let i = 0; i < YARD_OPENS_BY_TICKS && yards(CATAPULT_HOUSE_TYPE).length === 0; i++) sim.step();
    expect(yards(SHIP_HOUSE_TYPE)).toHaveLength(1);
    expect(yards(CATAPULT_HOUSE_TYPE)).toHaveLength(1);
    const target = landingFleetShips(sim.world, fleetCtx(sim), SEAT, AI_PROFILES.hard);
    for (let i = 0; i < target; i++) fleetShip(sim, i);
    tuned(sim);
    expect(yards(SHIP_HOUSE_TYPE)).toEqual([]);
    expect(yards(CATAPULT_HOUSE_TYPE)).toHaveLength(1);
  });

  it('turns the ship crew to the trade ship its colony owes, and back once the colony holds one', () => {
    const content = fleetContent();
    const { sim, joineries } = crewedJoineries(seaMap(), [AWAY], content);
    const [joinery] = joineries;
    if (joinery === undefined) throw new Error('setup: one joinery');
    expect(tuned(sim)).toEqual(new Map([[joinery, all(SHIP_GOOD)]]));
    const carrier = seatCarrier(sim);
    const scout = fleetShip(sim, 0);
    sim.world.add(
      carrier,
      ComputerColony,
      fittingOutColony({ ship: scout, helm: joinery, waypoints: [], leg: 0 }),
    );
    expect(tuned(sim)).toEqual(new Map([[joinery, all(TRADE_SHIP_GOOD)]]));
    editColony(sim).ship = scout;
    expect(tuned(sim)).toEqual(new Map([[joinery, all(SHIP_GOOD)]]));
  });

  /** A small ship of the seat's, the `i`-th of a column down the sea's middle, tied to the home shore. */
  function fleetShip(sim: Simulation, i: number): Entity {
    const e = createVehicle(sim.world, fleetCtx(sim), {
      vehicleType: SHIP_SMALL,
      x: (SEA_WEST + SEA_EAST) / 2,
      y: FLEET_SPACING * (i + 1),
      tribe: VIKING,
      owner: SEAT,
    });
    if (e === null) throw new Error('setup: no ship');
    const hull = sim.world.mut(e, Vehicle);
    hull.moored = true;
    hull.mooring = { hx: FLEET_ROW.x, hy: FLEET_ROW.y };
    return e;
  }

  /** The seat's computer-player carrier, which holds its colonies. */
  function seatCarrier(sim: Simulation): Entity {
    const carrier = sim.world.create();
    sim.world.add(carrier, AiControl, {
      player: SEAT,
      computerEnabled: true,
      modules: computerModuleEnables({}),
      mapAiEnabled: true,
      difficulty: 'hard',
    });
    return carrier;
  }
  const FLEET_ROW = { x: 4, y: 52 };
  const FLEET_SPACING = 6;

  function vehiclesOf(sim: Simulation, vehicleType: number): Entity[] {
    return [...sim.world.query(Vehicle)].filter((e) => sim.world.get(e, Vehicle).vehicleType === vehicleType);
  }

  /** Stock the yard wood, tune the crews once, and step until a `vehicleType` launches. */
  function launch(sim: Simulation, vehicleType: number): Entity | undefined {
    const hq = ownedBuildings(sim.world, SEAT).find(
      (e) => sim.world.get(e, Building).buildingType === HQ_TYPE,
    );
    if (hq === undefined) throw new Error('setup: our headquarters');
    setStockAmount(sim.world, hq, WOOD, YARD_WOOD);
    tuned(sim);
    for (let i = 0; i < LAUNCH_BUDGET_TICKS && vehiclesOf(sim, vehicleType).length === 0; i++) sim.step();
    return vehiclesOf(sim, vehicleType)[0];
  }

  it('launches a catapult from the joinery beside the barracks', () => {
    const { sim } = crewedJoineries(landMap(), [BY_BARRACKS]);
    const catapult = launch(sim, CATAPULT);
    if (catapult === undefined) throw new Error('no catapult launched');
    expect(sim.world.get(catapult, Owner).player).toBe(SEAT);
    expect(vehiclesOf(sim, SHIP_SMALL)).toEqual([]);
  });

  it('launches a small ship from the joinery the build order put by the shore', () => {
    const sim = world(seaMap(), [{ buildingType: BARRACKS_TYPE, ...BARRACKS_AT }]);
    const spot = first(sim, [shipJoinery]);
    if (spot?.kind !== 'placeBuilding') throw new Error('expected the ship joinery placement');
    sim.enqueueSetup(spot);
    sim.step();
    completeSites(sim);
    crew(sim, topJoineryAt(sim, spot));
    const ship = launch(sim, SHIP_SMALL);
    if (ship === undefined) throw new Error('no ship launched');
    expect(sim.world.get(ship, Owner).player).toBe(SEAT);
    expect(vehiclesOf(sim, CATAPULT)).toEqual([]);
  });
});
