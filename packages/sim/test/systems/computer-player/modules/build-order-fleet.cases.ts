import { type ContentSet, parseContentSet } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  AiControl,
  Building,
  type ColonyRoute,
  type ColonyScout,
  ComputerColony,
  type ComputerColonyState,
  computerModuleEnables,
  JobAssignment,
  Owner,
  Settler,
  setDiplomacyStance,
  setStockAmount,
  Upgrading,
  Vehicle,
} from '../../../../src/components/index.js';
import type { Command } from '../../../../src/core/commands/index.js';
import type { Entity } from '../../../../src/ecs/world.js';
import { Simulation, type TerrainMap } from '../../../../src/index.js';
import { withinNodeRadius } from '../../../../src/nav/node-circle.js';
import { NO_COMPONENT } from '../../../../src/nav/terrain/index.js';
import { anchorNodeOf } from '../../../../src/systems/ai-shared/node-geometry.js';
import { ownedBuildings } from '../../../../src/systems/ai-shared/seat-roster.js';
import { AI_PROFILES } from '../../../../src/systems/computer-player/difficulty.js';
import {
  type BuildOrderEntry,
  buildOrderModule,
  DEFAULT_BUILD_ORDER,
  entryStatuses,
  orderSteps,
  SeatSupply,
  WELL_REACH_NODES,
} from '../../../../src/systems/computer-player/index.js';
import {
  type JoineryRole,
  joineryRoles,
  SHIP_JOINERY_SHORE_RINGS,
} from '../../../../src/systems/computer-player/joinery-role.js';
import * as seaRoute from '../../../../src/systems/computer-player/sea-route.js';
import {
  AI_CATAPULT_CAP,
  AI_CATAPULT_RESUME,
  LANDING_FLEET_MAX_SHIPS,
  LANDING_FLEET_MIN_SHIPS,
  landingFleetShips,
  SOLDIERS_PER_SHIP,
  tuneCraftCounters,
} from '../../../../src/systems/computer-player/workforce/craft.js';
import { findVehicleSite } from '../../../../src/systems/footprint/index.js';
import type { SystemContext } from '../../../../src/systems/index.js';
import { createVehicle, removeVehicle } from '../../../../src/systems/vehicles/index.js';
import { aiContent } from '../../../fixtures/ai-content.js';
import { placedType, placing, typedPlacement } from '../../../fixtures/buildings.js';
import { blankColony, editColony } from '../../../fixtures/colony-islands.js';
import { withLooks } from '../../../fixtures/content/looks.js';
import {
  BARRACKS_TYPE,
  BUILDER,
  CARRIER,
  completeSites,
  ctxOf,
  entityOfBuilding,
  HQ_TYPE,
  IRON,
  JOINER,
  JOINERY_TYPE,
  MILL_TYPE,
  oneLine,
  postGatherer,
  SEAT,
  spawnMen,
  TOOL_IRON,
  TOWER_TYPE,
  VIKING,
  WELL_TYPE,
  WOOD,
} from '../support.js';

/** The fixture content, whose look rows every placement here names. */
const AI_CONTENT = aiContent();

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
/** The fresh top-tier joinery by the water where none could claim the shore. */
const topShipJoinery = placeEntry((e) => e.role === 'ship' && e.building === 'work_joinery_03');
const heldCatapultJoinery = placeEntry((e) => e.role === 'catapult');
/** The catapult joinery's step without its hold for the late game's settlement and clock, which these
 *  seats never reach. */
const { holdUntil: _lateGame, ...catapultJoinery } = heldCatapultJoinery;
/** The tools joinery's first upper tier, which the fixture's lowest joinery stands at. */
const toolsJoinery = orderSteps(DEFAULT_BUILD_ORDER).find(
  (e) => e.kind === 'upgrade' && e.building === 'work_joinery_01',
);
const druidWell = placeEntry(
  (e) => e.building === 'work_well_00' && e.unlessWithin?.building === 'work_druid_01',
);
/** The ship joinery's placement without its sea gate, so the shore affinity is tested on any map. */
const shoreJoinery: BuildOrderEntry = {
  kind: 'place',
  building: 'work_joinery_03',
  count: 1,
  near: [{ kind: 'shore' }],
};
/** The step lifting the seat's joinery by the water to the top tier. */
const shipUpgrade = orderSteps(DEFAULT_BUILD_ORDER).find(
  (e): e is Extract<BuildOrderEntry, { kind: 'upgrade' }> => e.kind === 'upgrade' && e.role === 'ship',
);
const toolsUpgrade = orderSteps(DEFAULT_BUILD_ORDER).find(
  (e) => e.kind === 'upgrade' && e.building === 'work_joinery_02',
);

function isWaterAt(map: TerrainMap, x: number, y: number): boolean {
  return map.typeIds[y * MAP_W + x] === WATER;
}

describe('build order - the sea route', () => {
  it('sails for a neutral seat over the sea as for an enemy, never for a friend', () => {
    const neutral = world(seaMap());
    setDiplomacyStance(neutral.world, SEAT, ENEMY, 'neutral');
    expect(seaRoute.rivalOverSea(neutral.world, fleetCtx(neutral), SEAT)).toBe(true);
    const friend = world(seaMap());
    setDiplomacyStance(friend.world, SEAT, ENEMY, 'friend');
    expect(seaRoute.rivalOverSea(friend.world, fleetCtx(friend), SEAT)).toBe(false);
  });

  it('sails for the enemy over the sea past a nearer neutral seat on its own land', () => {
    const NEIGHBOUR = ENEMY + 1;
    const sim = world(seaMap(), [{ buildingType: HQ_TYPE, x: HOME.x + 12, y: HOME.y, owner: NEIGHBOUR }]);
    setDiplomacyStance(sim.world, SEAT, NEIGHBOUR, 'neutral');
    expect(seaRoute.rivalOverSea(sim.world, fleetCtx(sim), SEAT)).toBe(true);
  });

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

  it('places nothing by a straight shore, where no ship yard fits', () => {
    expect(first(world(seaMap({ bay: null })), [shipJoinery])).toBeUndefined();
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

  it('passes over ship water with no room beside it for the joinery', () => {
    // Scree, walkable but unbuildable, covers the land around the near bay but for the headquarters'
    // yard: a ship yard's door still fits there, the joinery does not. A second bay to the north has
    // open land.
    const NORTH_BAY = { x0: BAY.x0, x1: SEA_WEST, y0: 8, y1: 16 };
    const SCREE_FROM_Y = NORTH_BAY.y1 + 6;
    const HQ_YARD = 3;
    const map = seaMap();
    const typeIds = map.typeIds.map((id, i) => {
      const x = i % MAP_W;
      const y = Math.floor(i / MAP_W);
      if (x >= SEA_WEST) return id;
      if (x >= NORTH_BAY.x0 && y >= NORTH_BAY.y0 && y < NORTH_BAY.y1) return WATER;
      const yard = Math.abs(x - HOME.x) <= HQ_YARD && Math.abs(y - HOME.y) <= HQ_YARD;
      return id === WATER || y < SCREE_FROM_Y || yard ? id : SCREE;
    });
    const placed = first(world({ ...map, typeIds }), [shoreJoinery]);
    if (placed?.kind !== 'placeBuilding') throw new Error('expected a shore placement');
    expect(placed.y).toBeLessThan(SCREE_FROM_Y);
  });

  it('places nothing by the shore where no water lies in reach', () => {
    expect(first(world(landMap()), [shoreJoinery])).toBeUndefined();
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
  /** How near the barracks the catapult joinery's spot lands, in world-metric nodes. */
  const BESIDE_BARRACKS_NODES = 12;

  function topJoineryRoles(map: TerrainMap, barracks = BARRACKS_AT): JoineryRole[] {
    const sim = world(map, [{ buildingType: BARRACKS_TYPE, ...barracks }]);
    buildOut(sim, [shipJoinery, catapultJoinery]);
    return rolesOf(sim);
  }

  it('raises a catapult joinery on a land map and a ship joinery besides on a sea map', () => {
    expect(topJoineryRoles(landMap())).toEqual(['catapult']);
    expect(topJoineryRoles(seaMap())).toEqual(['ship', 'catapult']);
  });

  it('raises both where the barracks stands by the shore, the first one on the water building ships', () => {
    const BY_THE_BAY = { x: 46, y: 50 };
    expect(topJoineryRoles(seaMap(), BY_THE_BAY)).toEqual(['ship', 'catapult']);
    // Placed first, the catapult joinery by the water takes the ship role, and the next one catapults.
    const sim = world(seaMap(), [{ buildingType: BARRACKS_TYPE, ...BY_THE_BAY }]);
    buildOut(sim, [catapultJoinery, shipJoinery]);
    expect(rolesOf(sim)).toEqual(['ship', 'catapult']);
  });

  it('still raises the ship joinery by the bay after a catapult joinery stands away from the water', () => {
    const FROM_THE_BARRACKS = { x: 30, y: 12 };
    const sim = world(seaMap({ bay: FAR_BAY }), [
      { buildingType: BARRACKS_TYPE, ...BARRACKS_AT },
      { buildingType: JOINERY_03_TYPE, ...FROM_THE_BARRACKS },
    ]);
    expect(entryStatuses(sim.world, fleetCtx(sim), SEAT, [shipJoinery, catapultJoinery])).toEqual([
      'unmet',
      'satisfied',
    ]);
    buildOut(sim, [shipJoinery, catapultJoinery]);
    expect(rolesOf(sim)).toEqual(['catapult', 'ship']);
    expect(entryStatuses(sim.world, fleetCtx(sim), SEAT, [shipJoinery, catapultJoinery])).toEqual([
      'satisfied',
      'satisfied',
    ]);
  });

  it('keeps a joinery by the water on catapults and skips the ship joinery where the enemy lies over land', () => {
    const sim = world(seaMap({ bridge: true }), [
      { buildingType: BARRACKS_TYPE, ...BARRACKS_AT },
      { buildingType: JOINERY_03_TYPE, x: 44, y: 50 },
    ]);
    expect(rolesOf(sim)).toEqual(['catapult']);
    expect(entryStatuses(sim.world, fleetCtx(sim), SEAT, [shipJoinery, catapultJoinery])).toEqual([
      'skip',
      'satisfied',
    ]);
  });

  it('lifts a lower joinery by the water to the top tier for ships, not the one inland', () => {
    const INLAND = { x: 12, y: 20 };
    const BY_THE_BAY = { x: 44, y: 50 };
    const sim = world(seaMap(), [
      { buildingType: JOINERY_TYPE, ...INLAND },
      { buildingType: JOINERY_TYPE, ...BY_THE_BAY },
    ]);
    if (shipUpgrade === undefined) throw new Error('ship upgrade missing from the default list');
    const ctx = fleetCtx(sim);
    const roleOf = joineryRoles(sim.world, ctx, SEAT, () => seaRoute.rivalOverSea(sim.world, ctx, SEAT));
    const [inland, byTheBay] = ownedBuildings(sim.world, SEAT).filter(
      (e) => sim.world.get(e, Building).buildingType === JOINERY_TYPE,
    );
    if (inland === undefined || byTheBay === undefined) throw new Error('setup: joineries missing');
    expect([roleOf(inland), roleOf(byTheBay)]).toEqual(['catapult', 'ship']);
    const command = first(sim, [shipUpgrade]);
    if (command?.kind !== 'upgradeBuilding') throw new Error('expected the ship joinery upgrade');
    expect(command.building).toBe(byTheBay);
    // Where the enemy lies over land the step is skipped and no joinery takes the ship role.
    const bridged = world(seaMap({ bridge: true }), [{ buildingType: JOINERY_TYPE, ...BY_THE_BAY }]);
    expect(first(bridged, [shipUpgrade])).toBeUndefined();
  });

  it('raises no fresh ship joinery while the one by the water rises to the top tier', () => {
    const sim = world(seaMap(), [{ buildingType: JOINERY_TYPE, x: 44, y: 50 }]);
    const joinery = entityOfBuilding(sim, JOINERY_TYPE);
    sim.enqueueSetup({ kind: 'upgradeBuilding', building: joinery, target: JOINERY_03_TYPE });
    sim.step();
    expect(sim.world.tryGet(joinery, Upgrading)?.target).toBe(JOINERY_03_TYPE);
    expect(entryStatuses(sim.world, fleetCtx(sim), SEAT, [topShipJoinery])).toEqual(['satisfied']);
  });

  it('puts the catapult joinery beside the barracks', () => {
    const sim = world(landMap(), [{ buildingType: BARRACKS_TYPE, ...BARRACKS_AT }]);
    // The default step waits for the late game's settlement and clock.
    expect(first(sim, [heldCatapultJoinery])).toBeUndefined();
    const spot = first(sim, [catapultJoinery]);
    if (spot?.kind !== 'placeBuilding') throw new Error('expected the catapult joinery placement');
    expect(placedType(sim.content, spot)).toBe(JOINERY_03_TYPE);
    expect(withinNodeRadius(BARRACKS_AT.x, BARRACKS_AT.y, spot.x, spot.y, BESIDE_BARRACKS_NODES)).toBe(true);
  });

  it.each([
    ['a land map', 1],
    ['a sea map', 2],
  ])(
    'upgrades the tools joinery a tier on %s, the top-tier joineries counting for neither of its entries',
    (_, tops) => {
      if (toolsUpgrade === undefined || toolsJoinery === undefined)
        throw new Error('tools joinery steps missing from the default list');
      const TOOLS_AT = { x: 40, y: 16 };
      const topSites = [
        { buildingType: JOINERY_03_TYPE, x: 30, y: 44 },
        { buildingType: JOINERY_03_TYPE, x: 50, y: 44 },
      ].slice(0, tops);
      const onlyTops = world(landMap(), topSites);
      expect(entryStatuses(onlyTops.world, fleetCtx(onlyTops), SEAT, [toolsJoinery])).toEqual(['unmet']);

      const sim = world(landMap(), [{ buildingType: JOINERY_TYPE, ...TOOLS_AT }, ...topSites]);
      const upgrade = first(sim, [toolsUpgrade]);
      expect(upgrade).toEqual({
        kind: 'upgradeBuilding',
        building: entityOfBuilding(sim, JOINERY_TYPE),
        target: JOINERY_02_TYPE,
      });
      const upgraded = world(landMap(), [{ buildingType: JOINERY_02_TYPE, ...TOOLS_AT }, ...topSites]);
      expect(entryStatuses(upgraded.world, fleetCtx(upgraded), SEAT, [toolsJoinery, toolsUpgrade])).toEqual([
        'satisfied',
        'satisfied',
      ]);
    },
  );
});

describe('build order - the druid wells', () => {
  const DRUID_AT = { x: 44, y: 16 };
  const order: readonly BuildOrderEntry[] = [
    druidWell,
    { kind: 'place', building: 'work_mill_00', count: 1 },
  ];

  function druidSeat(wellX: number): Command | undefined {
    const sim = world(landMap(), [
      { buildingType: DRUID_TYPE, ...DRUID_AT },
      { buildingType: WELL_TYPE, x: wellX, y: DRUID_AT.y },
    ]);
    return first(sim, order);
  }

  it('raises a well beside a druid hut with none in reach', () => {
    const command = druidSeat(DRUID_AT.x - 3 * WELL_REACH_NODES);
    if (command?.kind !== 'placeBuilding') throw new Error('expected a well placement');
    expect(placedType(AI_CONTENT, command)).toBe(WELL_TYPE);
    expect(withinNodeRadius(DRUID_AT.x, DRUID_AT.y, command.x, command.y, WELL_REACH_NODES)).toBe(true);
  });

  it('skips the well while one stands beside the druid hut', () => {
    expect(typedPlacement(fleetContent(), druidSeat(DRUID_AT.x + 4))).toMatchObject({
      kind: 'placeBuilding',
      buildingType: MILL_TYPE,
    });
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

  it('takes a standing joinery as the ship joinery anywhere the yard search reaches water', () => {
    const PAST_SHORE_RINGS = { x: 44, y: 28 };
    const { sim, joineries } = crewedJoineries(seaMap({ bay: FAR_BAY }), [PAST_SHORE_RINGS]);
    const [joinery] = joineries;
    if (joinery === undefined) throw new Error('setup: one joinery');
    const node = anchorNodeOf(sim.world, joinery);
    expect(node === null ? 0 : FAR_BAY.y0 - node.hy).toBeGreaterThan(SHIP_JOINERY_SHORE_RINGS);
    expect(rolesOf(sim)).toEqual(['ship']);
  });

  it('puts a crew by the water on catapults where no enemy lies over the sea', () => {
    const { sim, joineries } = crewedJoineries(landMap(), [AWAY]);
    expect(tuned(sim)).toEqual(new Map([[joineries[0], all(CATAPULT_GOOD)]]));
  });

  it('puts one crew by the water on ships', () => {
    const { sim } = crewedJoineries(seaMap(), [AWAY, { x: 44, y: 46 }]);
    expect([...tuned(sim).values()]).toEqual([all(SHIP_GOOD), all(CATAPULT_GOOD)]);
  });

  it('turns the catapult crew to iron tools at the catapult cap, and back only once the fleet falls to the resume line', () => {
    const { sim, joineries } = crewedJoineries(landMap(), [BY_BARRACKS]);
    const [joinery] = joineries;
    if (joinery === undefined) throw new Error('setup: one joinery');
    expect(tuned(sim)).toEqual(new Map([[joinery, all(CATAPULT_GOOD)]]));
    const fleet = Array.from({ length: AI_CATAPULT_CAP - 1 }, (_, i) => fleetCatapult(sim, i));
    expect(tuned(sim)).toEqual(new Map());
    fleet.push(fleetCatapult(sim, fleet.length));
    expect(tuned(sim)).toEqual(new Map([[joinery, all(TOOL_IRON)]]));
    // Under the cap but over the resume line the crew stays on tools.
    const lose = (count: number): void => {
      for (const vehicle of fleet.splice(0, count))
        removeVehicle(sim.world, fleetCtx(sim), vehicle, 'script');
    };
    lose(AI_CATAPULT_CAP - AI_CATAPULT_RESUME - 1);
    expect(tuned(sim)).toEqual(new Map());
    lose(1);
    expect(fleet).toHaveLength(AI_CATAPULT_RESUME);
    expect(tuned(sim)).toEqual(new Map([[joinery, all(CATAPULT_GOOD)]]));
  });

  it('sizes the landing fleet to the planned army in ship loads, within the fleet band', () => {
    const sim = world(seaMap());
    const withArmy = (cap: number) => ({ ...AI_PROFILES.hard, army: { ...AI_PROFILES.hard.army, cap } });
    expect(landingFleetShips(sim.world, fleetCtx(sim), SEAT, withArmy(4 * SOLDIERS_PER_SHIP + 1))).toBe(5);
    expect(landingFleetShips(sim.world, fleetCtx(sim), SEAT, withArmy(SOLDIERS_PER_SHIP))).toBe(
      LANDING_FLEET_MIN_SHIPS,
    );
    expect(landingFleetShips(sim.world, fleetCtx(sim), SEAT, withArmy(100 * SOLDIERS_PER_SHIP))).toBe(
      LANDING_FLEET_MAX_SHIPS,
    );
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

  it('builds a trade ship for a relief or a second colony while the first route holds its own', () => {
    const content = fleetContent();
    const { sim, joineries } = crewedJoineries(seaMap(), [AWAY], content);
    const [joinery] = joineries;
    if (joinery === undefined) throw new Error('setup: one joinery');
    tuned(sim);
    const carrier = seatCarrier(sim);
    const held = tradeShip(sim);
    const route = (ship: Entity | null): ColonyRoute => ({
      trader: null,
      chosen: 0,
      ship,
      hull: 1,
      load: 0,
      behindSince: null,
    });
    sim.world.add(carrier, ComputerColony, {
      colonies: [blankColony(NO_COMPONENT, { route: route(held), relief: route(null) })],
      rejected: [],
      retryAt: 0,
    });
    expect(tuned(sim)).toEqual(new Map([[joinery, all(TRADE_SHIP_GOOD)]]));
    editColony(sim).relief = null;
    expect(tuned(sim)).toEqual(new Map([[joinery, all(SHIP_GOOD)]]));
    sim.world.mut(carrier, ComputerColony).colonies.push(blankColony(NO_COMPONENT, { route: route(null) }));
    expect(tuned(sim)).toEqual(new Map([[joinery, all(TRADE_SHIP_GOOD)]]));
  });

  it('builds no second trade ship while the first one scouts the site it will carry the party to', () => {
    const { sim, joineries } = crewedJoineries(seaMap(), [AWAY], fleetContent());
    const [joinery] = joineries;
    if (joinery === undefined) throw new Error('setup: one joinery');
    expect(tuned(sim)).toEqual(new Map([[joinery, all(SHIP_GOOD)]]));
    const scout = { ship: tradeShip(sim), helm: joinery, waypoints: [], leg: 0 };
    sim.world.add(seatCarrier(sim), ComputerColony, {
      colonies: [blankColony(NO_COMPONENT, { phase: 'scouting', scout })],
      rejected: [],
      retryAt: 0,
    });
    // The scout fills the trade ship the colony is owed: the crew stays on the landing fleet.
    expect(tuned(sim)).toEqual(new Map());
  });

  it('keeps the hides the missing ships of the landing fleet take out of every craft', () => {
    const content = fleetContent(true);
    const { sim, joineries } = crewedJoineries(
      seaMap({ bay: FAR_BAY }),
      [BY_BARRACKS, ABOVE_FAR_BAY],
      content,
    );
    const [byBarracks] = joineries;
    if (byBarracks === undefined) throw new Error('setup: two joineries');
    for (let i = 0; i < AI_CATAPULT_CAP; i++) fleetCatapult(sim, i);
    const hq = ownedBuildings(sim.world, SEAT).find(
      (e) => sim.world.get(e, Building).buildingType === HQ_TYPE,
    );
    if (hq === undefined) throw new Error('setup: our headquarters');
    const ctx = { ...ctxOf(sim), content };
    const catapultCrewOn = (hides: number): (readonly number[] | 'rest')[] => {
      setStockAmount(sim.world, hq, HIDE_GOOD, hides);
      const supply = SeatSupply.of(
        sim.world,
        ctx,
        SEAT,
        ownedBuildings(sim.world, SEAT),
        DEFAULT_BUILD_ORDER,
      );
      const commands = tuneCraftCounters(sim.world, ctx, SEAT, supply, AI_PROFILES.hard);
      const crew = [...sim.world.query(JobAssignment)]
        .filter((e) => sim.world.get(e, JobAssignment).workplace === byBarracks)
        .filter((e) => sim.world.get(e, Settler).jobType === JOINER);
      return crew.map((e) => {
        const mine = commands.filter((c) => 'entity' in c && c.entity === e);
        if (mine.some((c) => c.kind === 'setProductionCount')) return 'rest';
        const goods = mine.find((c) => c.kind === 'setProductionGoods');
        return goods?.kind === 'setProductionGoods' ? goods.goods : [];
      });
    };
    // No ship stands yet: the whole landing fleet's hides are held back, so the catapult crew past its
    // cap rests instead of making iron tools out of them, and takes them up once a hide is spare.
    const missing = landingFleetShips(sim.world, fleetCtx(sim), SEAT, AI_PROFILES.hard);
    expect(catapultCrewOn(missing)).toEqual(['rest', 'rest', 'rest']);
    expect(catapultCrewOn(missing + 1)).toEqual(all(TOOL_IRON));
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

  /** A catapult of the seat's standing in a row along the map's southern edge, the `i`-th of it. */
  function fleetCatapult(sim: Simulation, i: number): Entity {
    const e = createVehicle(sim.world, fleetCtx(sim), {
      vehicleType: CATAPULT,
      x: FLEET_ROW.x + FLEET_SPACING * (i % FLEET_ROW_LENGTH),
      y: FLEET_ROW.y + FLEET_SPACING * Math.floor(i / FLEET_ROW_LENGTH),
      tribe: VIKING,
      owner: SEAT,
    });
    if (e === null) throw new Error('setup: no catapult');
    return e;
  }
  /** The seat's trade ship, moored at the home shore at the head of the column {@link fleetShip} fills. */
  function tradeShip(sim: Simulation): Entity {
    const e = createVehicle(sim.world, fleetCtx(sim), {
      vehicleType: SHIP_BIG,
      x: (SEA_WEST + SEA_EAST) / 2,
      y: FLEET_SPACING,
      tribe: VIKING,
      owner: SEAT,
    });
    if (e === null) throw new Error('setup: no trade ship');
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
  const FLEET_ROW_LENGTH = 8;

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
