import { parseContentSet } from '@open-northland/data';
import {
  addPerson,
  Building,
  Owner,
  Position,
  RoadSite,
  Stockpile,
  UnderConstruction,
} from '../../../src/components/index.js';
import type { Entity } from '../../../src/ecs/world.js';
import {
  fx,
  nodeOfPosition,
  ONE,
  playerCommand,
  positionOfNode,
  type ScriptLandscapeType,
  Simulation,
} from '../../../src/index.js';
import type { ScriptLandscapePlacement, TerrainMap } from '../../../src/nav/terrain/index.js';
import { roadNodes } from '../../../src/systems/roads/index.js';
import { standingHouse } from '../../fixtures/buildings.js';
import { withLooks } from '../../fixtures/content/looks.js';
import { TEST_MANIFEST } from '../../fixtures/content.js';
import { grassNodeMap } from '../../fixtures/terrain.js';

// The road site scenes' content, map and helpers, shared by the road site and build run tests.

export const VIKING = 1;
export const HUMAN = 0;
export const RIVAL = 1;
export const STONE = 1;
export const WOOD = 2;
/** A tool the assistant may hand out, stocked by no store unless a scene puts it there. */
export const TOOL = 3;
const IDLE = 0;
const BUILDER = 7;
const BUILD_HOUSE_ATOMIC = 39;
export const BUILD_ROAD_ATOMIC = 41;
export const BUILD_WALL_ATOMIC = 42;
export const BUILD_ROAD_CLIP = 'viking_builder_build_road';
const BUILD_WALL_CLIP = 'viking_builder_build_wall';
/** The mod's build-road and build-wall clip length, which a road or wall strike runs for. */
export const BUILD_STRIKE_TICKS = 15;
const STORE = 1;
const HOUSE = 2;
/** A home built of wood alone, which a store short of wood leaves waiting. */
export const WOODEN_HOUSE = 4;
const GRASS = 0;
const WATER = 1;
export const ROW = 6;
export const STORE_HX = 4;
export const MAP_WIDTH = 48;
export const MAP_HEIGHT = 16;
/** Long enough for a builder to fetch a stone across the test map and swing once. */
export const BUILD_TICKS = 3000;
export const FAR_HX = 40;
export const HUT = 3;
/** A two-node body over which a road site is cancelled, with a one-node margin a road may keep. */
const HUT_FOOTPRINT = {
  blocked: [
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 },
  ],
  familyBody: [
    { dx: 0, dy: 0 },
    { dx: 1, dy: 0 },
  ],
  reserved: [-1, 0, 1, 2].flatMap((dy) => [-1, 0, 1, 2].map((dx) => ({ dx, dy }))),
  door: { dx: -1, dy: 0 },
};
export const HANDCART = 1;
const HANDCART_JOB = 50;
const HANDCART_SLOTS = 15;
const HANDCART_HITPOINTS = 100;
/** A disc one node out from its anchor, so the cart covers its neighbours too. */
const HANDCART_LOGIC_SIZE = 1;

/** A tree's landscape record, which blocks walking only full-grown, and a mushroom's, which never does. */
export const TREE_GFX = 801;
export const MUSHROOM_GFX = 802;
const TREE_LOGIC = 4;
const MUSHROOM_LOGIC = 36;
const FULL_GROWN = 3;

export const WALL: ScriptLandscapeType = {
  typeId: 691,
  walk: [{ dx: 0, dy: 0 }],
  build: [],
  groups: [],
  wall: { maxHitpoints: 100, repairPerStrike: 3, construction: [{ goodType: WOOD, amount: 1 }] },
};

function roadContent() {
  return parseContentSet(
    withLooks({
      manifest: TEST_MANIFEST,
      goods: [
        { typeId: 0, id: 'none' },
        { typeId: STONE, id: 'stone' },
        { typeId: WOOD, id: 'wood' },
        {
          typeId: TOOL,
          id: 'tool_wooden',
          weight: 1,
          equip: { category: 'tool', wears: true, productionBonusPct: 20, workFactorPct: 125, uses: 100 },
        },
      ],
      jobs: [
        { typeId: IDLE, id: 'idle' },
        {
          typeId: BUILDER,
          id: 'builder',
          allowedAtomics: [BUILD_HOUSE_ATOMIC, BUILD_ROAD_ATOMIC, BUILD_WALL_ATOMIC],
        },
      ],
      landscape: [
        { typeId: GRASS, id: 'grass', walkable: true, buildable: true },
        { typeId: WATER, id: 'water', walkable: false, buildable: false },
        { typeId: TREE_LOGIC, id: 'tree', walkable: true, buildable: true },
        { typeId: MUSHROOM_LOGIC, id: 'mushroom', walkable: true, buildable: true },
      ],
      landscapeGfx: [
        {
          index: TREE_GFX,
          editName: 'pine 01',
          logicType: TREE_LOGIC,
          walkBlockAreas: [[FULL_GROWN, 0, 0, 1]],
        },
        { index: MUSHROOM_GFX, editName: 'mushroom grey 01', logicType: MUSHROOM_LOGIC },
      ],
      tribes: [
        {
          typeId: VIKING,
          id: 'viking',
          kind: 'civilization',
          atomicBindings: [
            { jobType: BUILDER, atomicId: BUILD_ROAD_ATOMIC, animation: BUILD_ROAD_CLIP },
            { jobType: BUILDER, atomicId: BUILD_WALL_ATOMIC, animation: BUILD_WALL_CLIP },
          ],
        },
      ],
      vehicles: [
        {
          typeId: HANDCART,
          id: 'handcart',
          jobId: HANDCART_JOB,
          stockSlots: HANDCART_SLOTS,
          logicSize: HANDCART_LOGIC_SIZE,
          passengerJobs: [],
          hitpoints: HANDCART_HITPOINTS,
        },
      ],
      atomicAnimations: [
        { id: BUILD_ROAD_CLIP, name: BUILD_ROAD_CLIP, length: BUILD_STRIKE_TICKS },
        { id: BUILD_WALL_CLIP, name: BUILD_WALL_CLIP, length: BUILD_STRIKE_TICKS },
      ],
      buildings: [
        {
          typeId: STORE,
          id: 'headquarters',
          kind: 'storage',
          stock: [
            { goodType: STONE, capacity: 20 },
            { goodType: WOOD, capacity: 20 },
            { goodType: TOOL, capacity: 20 },
          ],
        },
        {
          typeId: HOUSE,
          id: 'home_small',
          kind: 'home',
          homeSize: 1,
          construction: [{ goodType: STONE, amount: 1 }],
        },
        {
          typeId: WOODEN_HOUSE,
          id: 'home_wooden',
          kind: 'home',
          homeSize: 1,
          construction: [{ goodType: WOOD, amount: 1 }],
        },
        {
          typeId: HUT,
          id: 'hut',
          kind: 'home',
          homeSize: 1,
          construction: [{ goodType: STONE, amount: 1 }],
          footprint: HUT_FOOTPRINT,
        },
      ],
    }),
  );
}

/** A road scene on grass, but for water at the `water` nodes, with the map objects `objects` places and
 *  no road or wall allowed on the `noRoadsOrWalls` nodes. */
export function roadSim(
  seed = 1,
  width = MAP_WIDTH,
  water: readonly { hx: number; hy: number }[] = [],
  objects: {
    readonly types: readonly ScriptLandscapeType[];
    readonly placements: readonly ScriptLandscapePlacement[];
  } = { types: [], placements: [] },
  noRoadsOrWalls: readonly { hx: number; hy: number }[] = [],
): Simulation {
  const grass = grassNodeMap(width, MAP_HEIGHT);
  const typeIds = [...grass.typeIds];
  for (const { hx, hy } of water) typeIds[hy * width + hx] = WATER;
  const lane = new Uint8Array(width * MAP_HEIGHT);
  for (const { hx, hy } of noRoadsOrWalls) lane[hy * width + hx] = 1;
  const map: TerrainMap = {
    ...grass,
    typeIds,
    ...(noRoadsOrWalls.length === 0 ? {} : { noRoadsOrWalls: lane }),
  };
  const sim = new Simulation({
    seed,
    content: roadContent(),
    map: { ...map, landscapes: { types: [WALL, ...objects.types], placements: [...objects.placements] } },
  });
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: HUMAN, tribes: [VIKING] });
  sim.enqueueSetup({ kind: 'setPlayerPlacementTribes', player: RIVAL, tribes: [VIKING] });
  return sim;
}

export function storeAt(sim: Simulation, hx: number, stone = 10): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, ROW));
  sim.world.add(e, Building, { ...standingHouse(sim.content, STORE, VIKING), built: ONE, level: 0 });
  sim.world.add(e, Stockpile, {
    amounts: new Map([
      [STONE, stone],
      [WOOD, 10],
    ]),
  });
  sim.world.add(e, Owner, { player: HUMAN });
  return e;
}

export function houseSiteAt(sim: Simulation, hx: number, buildingType = HOUSE): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, ROW));
  sim.world.add(e, Building, {
    ...standingHouse(sim.content, buildingType, VIKING),
    built: fx.fromInt(0),
    level: 0,
  });
  sim.world.add(e, Stockpile, { amounts: new Map() });
  sim.world.add(e, UnderConstruction, { labor: fx.fromInt(0) });
  sim.world.add(e, Owner, { player: HUMAN });
  return e;
}

export function builderAt(sim: Simulation, hx: number, hy = ROW): Entity {
  const e = sim.world.create();
  sim.world.add(e, Position, positionOfNode(hx, hy));
  addPerson(sim.world, e, {
    tribe: VIKING,
    jobType: BUILDER,
    hunger: fx.fromInt(0),
    fatigue: fx.fromInt(0),
    piety: fx.fromInt(0),
    enjoyment: fx.fromInt(0),
  });
  sim.world.add(e, Owner, { player: HUMAN });
  return e;
}

/** Order road sites through the seat's own command path and apply them. */
export function orderRoads(
  sim: Simulation,
  nodes: readonly { hx: number; hy: number }[],
  player = HUMAN,
): void {
  for (const { hx, hy } of nodes) {
    sim.enqueue(playerCommand(player, { kind: 'placeRoadSite', x: hx, y: hy, tribe: VIKING }));
  }
  sim.step();
}

export function siteAt(sim: Simulation, hx: number, hy: number): Entity | undefined {
  return [...sim.world.query(RoadSite, Position)].find((e) => {
    const n = nodeOfPosition(sim.world.get(e, Position).x, sim.world.get(e, Position).y);
    return n.hx === hx && n.hy === hy;
  });
}

export function roadAt(sim: Simulation, hx: number, hy: number): boolean {
  const terrain = sim.terrain;
  if (terrain === undefined) throw new Error('expected a mapped simulation');
  const node = terrain.nodeAt(hx, hy);
  return [...roadNodes(sim.world)].includes(node);
}

export function roadMapOf(): TerrainMap {
  return { ...grassNodeMap(MAP_WIDTH, MAP_HEIGHT), landscapes: { types: [WALL], placements: [] } };
}
