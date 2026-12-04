import {
  GROUND_LAND,
  GROUND_WATER,
  HALF_CELLS_PER_CELL,
  hexDistanceBetween,
  type MapNode,
} from '@open-northland/data';
import { type MapModel, openMapModel } from '@open-northland/editor/model';
import type { BuildingHouse } from '@open-northland/editor/objects';
import { type BuildingGround, offsetNode, type StartGround } from '@open-northland/editor/players';
import {
  type DecodedTerrain,
  groundLatticeOf,
  groundTable,
  MAP_FORMAT_VERSION,
  ScriptDocument,
} from '@open-northland/map-format';
import { openedFixture } from '../../../editor/test/fixtures/map.js';
import { blockNames, GROUND_VIEW } from '../../../editor/test/support/ground.js';
import type { NodeTaker, PlacementGround, PlacementPort } from '../../src/ports/index.js';
import { agentMapPort, agentPorts, type TestPorts } from './agent-map.js';

/**
 * A map of 20 x 14 cells (40 x 28 nodes): meadow but for a water channel down cell columns 8 to 11,
 * which splits the land into a western and an eastern continent; the lattice leaves a frame of two
 * cells round the map unwalked. On the western land a ring of trees (blocked nodes) two hexes round
 * 11,8 closes a pocket no walk reaches, and the nodes 6-8,18-20 are too steep. Seat 0 has its
 * headquarters at 8,14 and a carrier at 10,16; seat 1 only a carrier at 30,14; a wild wolf stands at
 * 32,8. Point p1 "Hill" is at 6,10, point p2 "Bay" on the water at 20,14, area a1 "Camp" at 31,18
 * range 2. A stone road runs along row 12 from 6 to 11, an earth road on 12,12.
 */
export const TERRAIN_WIDTH = 20;
export const TERRAIN_HEIGHT = 14;
const NODE_WIDTH = TERRAIN_WIDTH * HALF_CELLS_PER_CELL;
const NODE_HEIGHT = TERRAIN_HEIGHT * HALF_CELLS_PER_CELL;
const WATER_COLUMNS: ReadonlySet<number> = new Set([8, 9, 10, 11]);
const MEADOW = 0;
const WATER = 1;
export const POCKET: MapNode = { hx: 11, hy: 8 };
const POCKET_RING = 2;
const STEEP = { minHx: 6, maxHx: 8, minHy: 18, maxHy: 20 };
const ROAD_ROW = 12;
const ROAD_FROM = 6;
const ROAD_TO = 11;
const EARTH_ROAD: MapNode = { hx: 12, hy: 12 };
export const HQ: MapNode = { hx: 8, hy: 14 };
/** The headquarters' look: the one house type of the test map, in the vikings' set. */
const HQ_TYPE = 'headquarters';
const HQ_LOOK = { houseType: HQ_TYPE, set: 'viking' } as const;
/** The headquarters' walls on its anchor and the node east, a kept ring round them, its door south. */
const HQ_WALLS = [
  { dx: 0, dy: 0 },
  { dx: 1, dy: 0 },
];
const HQ_KEPT = [...HQ_WALLS, { dx: -1, dy: 0 }, { dx: 2, dy: 0 }, { dx: 0, dy: -1 }, { dx: 0, dy: 1 }];
const HQ_DOOR = { dx: 0, dy: 2 };
const OBJECTS = ['tree 01'];
const TREE_TAKER: NodeTaker = { kind: 'object', name: 'tree 01' };

const node = (hx: number, hy: number) => hy * NODE_WIDTH + hx;

function terrainOf(header: DecodedTerrain['header']): DecodedTerrain {
  const cells = TERRAIN_WIDTH * TERRAIN_HEIGHT;
  const ground = Uint16Array.from({ length: cells }, (_, cell) =>
    WATER_COLUMNS.has(cell % TERRAIN_WIDTH) ? WATER : MEADOW,
  );
  const ring: number[] = [];
  for (let hy = POCKET.hy - POCKET_RING; hy <= POCKET.hy + POCKET_RING; hy++)
    for (let hx = POCKET.hx - POCKET_RING; hx <= POCKET.hx + POCKET_RING; hx++)
      if (hexDistanceBetween(POCKET.hx, POCKET.hy, hx, hy) === POCKET_RING) ring.push(node(hx, hy));
  ring.sort((a, b) => a - b);
  const roads = [];
  for (let hx = ROAD_FROM; hx <= ROAD_TO; hx++) roads.push(node(hx, ROAD_ROW));
  roads.push(node(EARTH_ROAD.hx, EARTH_ROAD.hy));
  const none = new Uint32Array(0);
  return {
    header,
    width: TERRAIN_WIDTH,
    height: TERRAIN_HEIGHT,
    materials: { names: ['meadow green', 'water shallow'], cells: Uint16Array.from(ground) },
    ground: { names: ['meadow 01', blockNames('water shallow', 1)[0] ?? ''], a: ground, b: ground },
    transitions: {
      names: [],
      layers: [
        { a: new Uint16Array(cells), b: new Uint16Array(cells) },
        { a: new Uint16Array(cells), b: new Uint16Array(cells) },
      ],
    },
    elevation: Uint8Array.from({ length: cells }, (_, cell) => cell % TERRAIN_WIDTH),
    shade: { cells: none, values: new Uint8Array(0) },
    roughness: { nodes: none, values: new Uint8Array(0) },
    roads: {
      nodes: Uint32Array.from(roads),
      kinds: {
        names: ['overlay road earth'],
        nodes: Uint32Array.of(node(EARTH_ROAD.hx, EARTH_ROAD.hy)),
        values: Uint16Array.of(0),
      },
    },
    objects: {
      names: OBJECTS,
      nodes: Uint32Array.from(ring),
      types: new Uint16Array(ring.length),
      levels: new Uint8Array(ring.length),
      owners: { nodes: none, seats: new Uint8Array(0) },
      chests: [],
    },
    fish: [],
    picks: { transitions: none },
  };
}

export function terrainScript(): ScriptDocument {
  const { map } = openedFixture();
  return ScriptDocument.parse({
    header: { document: 'script', format: MAP_FORMAT_VERSION, map: map.meta.header.map },
    seats: [
      { seat: 0, control: 'human', tribe: 'viking', color: 'blue' },
      { seat: 1, control: 'computer', tribe: 'viking', color: 'red' },
    ],
    victory: [],
    relations: [],
    relationFlags: [],
    places: [
      { id: 'p1', kind: 'point', hx: 6, hy: 10, label: 'Hill' },
      { id: 'p2', kind: 'point', hx: 20, hy: 14, label: 'Bay' },
      { id: 'a1', kind: 'area', hx: 31, hy: 18, range: 2, label: 'Camp' },
    ],
    groups: [],
    signals: [],
    tributes: [],
    units: [
      { id: 'u1', kind: 'building', hx: HQ.hx, hy: HQ.hy, seat: 0, ...HQ_LOOK },
      { id: 'u2', kind: 'person', hx: 10, hy: 16, seat: 0, profession: 'carrier' },
      { id: 'u3', kind: 'person', hx: 30, hy: 14, seat: 1, profession: 'carrier' },
      { id: 'u4', kind: 'animal', hx: 32, hy: 8, seat: 'wild', species: 'wolf' },
    ],
    families: [],
    start: { papers: [], bans: [], weather: [] },
    folders: [{ id: 'f1', rules: [] }],
    computer: [],
    modules: {},
  });
}

/** The terrain map open in a model, without sub-maps. */
export function terrainModel(script: ScriptDocument = terrainScript()): MapModel {
  const { map } = openedFixture();
  const terrain = terrainOf(map.main.terrain.header);
  return openMapModel({
    ...map,
    meta: { ...map.meta, subMaps: [] },
    main: { ...map.main, terrain, script },
    subMaps: new Map(),
  });
}

const footprint = (house: BuildingHouse, at: MapNode): BuildingGround | null =>
  house.houseType === HQ_TYPE
    ? {
        kept: HQ_KEPT.map((cell) => offsetNode(at, cell)),
        walls: HQ_WALLS.map((cell) => offsetNode(at, cell)),
        door: offsetNode(at, HQ_DOOR),
        grass: [],
      }
    : null;

/**
 * The ground a host's world would give `model`'s main map, made by hand: the lattice's kinds and edges,
 * the trees' ring blocked, the steep nodes and those no edge opens taking nothing, the buildings' walls
 * blocked and their kept ring kept, and every other unit holding its node, each node naming its taker;
 * `without` waives what the units given take.
 */
export function handGround(model: MapModel): PlacementGround {
  const { terrain, script } = model.main;
  const ground = { names: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB };
  const lattice = groundLatticeOf(TERRAIN_WIDTH, TERRAIN_HEIGHT, ground, groundTable(GROUND_VIEW));
  const kindAt = (hx: number, hy: number) => lattice.kinds[node(hx, hy)];
  const steep = (hx: number, hy: number) =>
    hx >= STEEP.minHx && hx <= STEEP.maxHx && hy >= STEEP.minHy && hy <= STEEP.maxHy;
  const trees = new Set<number>();
  for (let at = 0; at < terrain.lanes.objectType.length; at++)
    if (terrain.lanes.objectType[at] === 0) trees.add(at);
  // A node no lattice edge opens, as in the map's frame, takes nobody.
  const bareWalks = (hx: number, hy: number) =>
    kindAt(hx, hy) === GROUND_LAND && !steep(hx, hy) && lattice.edges[node(hx, hy)] !== 0;
  const startOf = (leaving: ReadonlySet<string>) => {
    const blocked = new Set(trees);
    const kept = new Set<number>();
    const held = new Set<number>();
    const takers = new Map<number, NodeTaker>([...trees].map((at) => [at, TREE_TAKER]));
    for (const unit of script.units) {
      if (leaving.has(unit.id)) continue;
      const taker: NodeTaker = { kind: 'unit', at: { hx: unit.hx, hy: unit.hy } };
      if (unit.kind !== 'building') {
        held.add(node(unit.hx, unit.hy));
        takers.set(node(unit.hx, unit.hy), taker);
        continue;
      }
      const taken = footprint(unit, unit);
      for (const wall of taken?.walls ?? [unit]) blocked.add(node(wall.hx, wall.hy));
      for (const each of taken?.kept ?? []) kept.add(node(each.hx, each.hy));
      for (const each of [...(taken?.kept ?? []), ...(taken?.walls ?? [unit])])
        takers.set(node(each.hx, each.hy), taker);
    }
    const walks = (hx: number, hy: number) => bareWalks(hx, hy) && !blocked.has(node(hx, hy));
    const keeps = (hx: number, hy: number) =>
      walks(hx, hy) && !kept.has(node(hx, hy)) && !held.has(node(hx, hy));
    const start: StartGround = {
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      footprint,
      keeps,
      walls: keeps,
      stands: (hx, hy) => walks(hx, hy) && !held.has(node(hx, hy)),
      walks,
      water: (hx, hy) => kindAt(hx, hy) === GROUND_WATER,
      plants: bareWalks,
    };
    return { start, taker: (hx: number, hy: number) => takers.get(node(hx, hy)) ?? null };
  };
  const { start, taker } = startOf(new Set());
  return {
    start,
    walking: {
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      edges: lattice.edges,
      enters: (at) => start.walks(at % NODE_WIDTH, Math.floor(at / NODE_WIDTH)),
    },
    bare: { walks: bareWalks, builds: bareWalks },
    without: (units) => startOf(new Set(units.map((unit) => unit.id))).start,
    taker,
  };
}

/** The placement a host gives: `ground` for the main map, a headquarters for every people, ships of
 *  type `longship`. */
export function handPlacement(ground: PlacementGround | null): PlacementPort {
  return {
    ground: async (scope) => (scope === null ? ground : null),
    unavailable: 'The test host has no ground for this scope.',
    houseOf: (houseType) => (houseType === HQ_TYPE ? HQ_LOOK : undefined),
    sails: (vehicle) => vehicle === 'longship',
  };
}

/** Ports over the terrain map, its ground made by hand. */
export function terrainPorts(model: MapModel = terrainModel()): TestPorts {
  const ports = agentPorts(agentMapPort(model), handPlacement(handGround(model)));
  return {
    ...ports,
    content: {
      ...ports.content,
      objectKind: (name) => (name === OBJECTS[0] ? 'tree' : undefined),
      checks: { ...ports.content.checks, isHeadquarters: ({ houseType }) => houseType === HQ_TYPE },
      names: {
        ...ports.content.names,
        buildings: [HQ_TYPE],
        buildingSets: [HQ_LOOK.set],
        buildingLooks: [{ ...HQ_LOOK, stages: 1 }],
        vehicles: ['longship', 'cart'],
      },
    },
  };
}
