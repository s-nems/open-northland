import {
  CHEST_TYPES,
  HALF_CELLS_PER_CELL,
  NEUTRAL_TINT,
  nameOfChestType,
  ROUGHNESS_MAX,
  SEAT_MAX,
  SHADE_MAX,
  TINT_COLOUR_MAX,
} from '@open-northland/data';
import {
  type DecodedTerrain,
  type ReloweredSource,
  type TerrainDocument,
  TRANSITION_VARIANTS,
} from '@open-northland/map-format';
import type { ModelPart } from './parts.js';

// A lane's largest value marks a cell or node that holds nothing in it.
export const NO_SHADE_EXCEPTION = 0xffff;
export const NO_ROUGHNESS_EXCEPTION = 0xff;
export const NO_OBJECT = 0xffff_ffff;
export const NO_OWNER = 0xff;
export const NO_ROAD_KIND = 0xffff;
/** No chest type has number 0. */
export const NO_CHEST = 0;
/** A road node or a hand-picked cell, and one outside the set. */
export const IN_SET = 1;
export const OUT_OF_SET = 0;

/**
 * The lanes of a terrain, each dense over the `width x height` cells or the `2W x 2H` nodes
 * (MAP-FORMAT.md "Units") and row-major, so an edit writes in place and an index set of the document is
 * a lane holding `IN_SET` or an exception. A lane keeps its array until a resize.
 */
export interface TerrainLanes {
  /** The ground material at the cell's vertex, an index into `names.materials`. */
  readonly materials: Uint16Array;
  /** The pattern of the cell's top and bottom triangle, an index into `names.patterns`. */
  readonly groundA: Uint16Array;
  readonly groundB: Uint16Array;
  /** An overlay layer of a triangle as the document holds it: `NO_OVERLAY`, or `overlayValue` of a
   *  record of `names.transitions` and its pair. */
  readonly transitionsA1: Uint16Array;
  readonly transitionsB1: Uint16Array;
  readonly transitionsA2: Uint16Array;
  readonly transitionsB2: Uint16Array;
  readonly elevation: Uint8Array;
  /** The cell's tint colour, `NEUTRAL_TINT` untinted. */
  readonly tints: Uint32Array;
  /** The cell's shade where it differs from the shading rule's, else `NO_SHADE_EXCEPTION`. */
  readonly shade: Uint16Array;
  /** `IN_SET` where the author picked the cell's transition overlays by hand. */
  readonly picks: Uint8Array;
  /** The node's roughness where it differs from the roughness rule's, else `NO_ROUGHNESS_EXCEPTION`. */
  readonly roughness: Uint8Array;
  /** `IN_SET` on the painted road. */
  readonly roads: Uint8Array;
  /** The road's kind at a road node, an index into `names.roadKinds`; `NO_ROAD_KIND` for the game's own
   *  stone road, and off the road. */
  readonly roadKind: Uint16Array;
  /** The landscape object at the node, an index into `names.objects`, or `NO_OBJECT`. */
  readonly objectType: Uint32Array;
  /** The level, the owning seat (or `NO_OWNER`), the contents of a chest, the number of its
   *  `CHEST_TYPES` name (or `NO_CHEST`), and the tint colour (or `NEUTRAL_TINT`) of the object at the
   *  node; 0, `NO_OWNER`, `NO_CHEST` and `NEUTRAL_TINT` where no object stands, so a removed object
   *  leaves nothing for the next. */
  readonly objectLevel: Uint8Array;
  readonly objectOwner: Uint8Array;
  readonly objectChest: Uint8Array;
  readonly objectTint: Uint32Array;
  readonly objectInfinite: Uint8Array;
}

export type TerrainLane = keyof TerrainLanes;

/** Which grid a lane covers, and the model part a change to it touches. */
export const TERRAIN_LANES = {
  materials: { grid: 'cells', part: 'terrain' },
  groundA: { grid: 'cells', part: 'terrain' },
  groundB: { grid: 'cells', part: 'terrain' },
  transitionsA1: { grid: 'cells', part: 'terrain' },
  transitionsB1: { grid: 'cells', part: 'terrain' },
  transitionsA2: { grid: 'cells', part: 'terrain' },
  transitionsB2: { grid: 'cells', part: 'terrain' },
  elevation: { grid: 'cells', part: 'terrain' },
  tints: { grid: 'cells', part: 'terrain' },
  shade: { grid: 'cells', part: 'terrain' },
  picks: { grid: 'cells', part: 'terrain' },
  roughness: { grid: 'nodes', part: 'terrain' },
  roads: { grid: 'nodes', part: 'terrain' },
  roadKind: { grid: 'nodes', part: 'terrain' },
  objectType: { grid: 'nodes', part: 'objects' },
  objectLevel: { grid: 'nodes', part: 'objects' },
  objectOwner: { grid: 'nodes', part: 'objects' },
  objectChest: { grid: 'nodes', part: 'objects' },
  objectTint: { grid: 'nodes', part: 'objects' },
  objectInfinite: { grid: 'nodes', part: 'objects' },
} as const satisfies {
  readonly [Lane in TerrainLane]: { readonly grid: 'cells' | 'nodes'; readonly part: ModelPart };
};

type LanesOn<Grid> = {
  [Lane in TerrainLane]: (typeof TERRAIN_LANES)[Lane]['grid'] extends Grid ? Lane : never;
}[TerrainLane];
export type CellLane = LanesOn<'cells'>;
export type NodeLane = LanesOn<'nodes'>;

/** The terrain's name dictionaries: `materials.names`, `ground.names`, `transitions.names`,
 *  `objects.names` and `roads.kinds.names` of the document. An edit appends names and its undo takes them off, so an index
 *  names the same thing only while its name stays in the dictionary. */
export interface TerrainNames {
  readonly materials: readonly string[];
  readonly patterns: readonly string[];
  readonly transitions: readonly string[];
  readonly objects: readonly string[];
  readonly roadKinds: readonly string[];
}

export type TerrainDictionary = keyof TerrainNames;

/** The model part a change to each dictionary touches. */
export const DICTIONARY_PARTS: { readonly [Dictionary in TerrainDictionary]: ModelPart } = {
  materials: 'terrain',
  patterns: 'terrain',
  transitions: 'terrain',
  objects: 'objects',
  roadKinds: 'terrain',
};

/** A fish shoal: its node and how many fish it holds. */
export type FishShoal = TerrainDocument['fish'][number];

/** The terrain of the main map or a sub-map as the editor holds it. */
export interface EditorTerrain {
  readonly header: TerrainDocument['header'];
  readonly width: number;
  readonly height: number;
  readonly names: TerrainNames;
  readonly lanes: TerrainLanes;
  /** The document's shoals in its order, which an edit changes in place. */
  readonly fish: readonly FishShoal[];
}

/** The terrain as the model owns it: a dictionary gains names at its end and the shoals change while
 *  an edit runs. */
export interface TerrainState extends EditorTerrain {
  readonly names: { readonly [Dictionary in TerrainDictionary]: string[] };
  readonly fish: FishShoal[];
}

/**
 * Whether `lane` may hold `value` under the terrain's dictionaries as they stand. The lane's width
 * bounds the rest: elevation and levels take any value their array holds.
 */
export function laneAccepts(terrain: EditorTerrain, lane: TerrainLane, value: number): boolean {
  const { names } = terrain;
  switch (lane) {
    case 'materials':
      return value < names.materials.length;
    case 'groundA':
    case 'groundB':
      return value < names.patterns.length;
    case 'transitionsA1':
    case 'transitionsB1':
    case 'transitionsA2':
    case 'transitionsB2':
      return value <= names.transitions.length * TRANSITION_VARIANTS;
    case 'shade':
      return value <= SHADE_MAX || value === NO_SHADE_EXCEPTION;
    case 'roughness':
      return value <= ROUGHNESS_MAX || value === NO_ROUGHNESS_EXCEPTION;
    case 'picks':
    case 'roads':
      return value <= IN_SET;
    case 'objectType':
      return value < names.objects.length || value === NO_OBJECT;
    case 'roadKind':
      return value < names.roadKinds.length || value === NO_ROAD_KIND;
    case 'objectOwner':
      return value <= SEAT_MAX || value === NO_OWNER;
    case 'objectChest':
      return value === NO_CHEST || nameOfChestType(value) !== undefined;
    case 'tints':
    case 'objectTint':
      return value <= TINT_COLOUR_MAX;
    case 'objectInfinite':
      return value === OUT_OF_SET || value === IN_SET;
    case 'elevation':
    case 'objectLevel':
      return true;
  }
}

/** Whether `node` holds a level, an owner, a chest's contents or a tint without an object. */
export function strayObjectFields({ lanes }: EditorTerrain, node: number): boolean {
  return (
    lanes.objectType[node] === NO_OBJECT &&
    (lanes.objectLevel[node] !== 0 ||
      lanes.objectOwner[node] !== NO_OWNER ||
      lanes.objectChest[node] !== NO_CHEST ||
      lanes.objectTint[node] !== NEUTRAL_TINT ||
      lanes.objectInfinite[node] !== OUT_OF_SET)
  );
}

/**
 * The terrain of a decoded document in the editor's form. It takes the decoded cell lanes as its
 * own, so the caller hands them over; a document without tints gets an untinted lane.
 */
export function editorTerrainOf(decoded: DecodedTerrain): TerrainState {
  const { width, height, objects } = decoded;
  const roadKinds = decoded.roads.kinds;
  const cells = width * height;
  const nodes = cells * HALF_CELLS_PER_CELL * HALF_CELLS_PER_CELL;
  const objectChest = new Uint8Array(nodes);
  for (const { hx, hy, contents } of objects.chests)
    objectChest[hy * width * HALF_CELLS_PER_CELL + hx] = CHEST_TYPES[contents];
  return {
    header: decoded.header,
    width,
    height,
    names: {
      materials: [...decoded.materials.names],
      patterns: [...decoded.ground.names],
      transitions: [...decoded.transitions.names],
      objects: [...objects.names],
      roadKinds: [...(roadKinds?.names ?? [])],
    },
    lanes: {
      materials: decoded.materials.cells,
      groundA: decoded.ground.a,
      groundB: decoded.ground.b,
      transitionsA1: decoded.transitions.layers[0].a,
      transitionsB1: decoded.transitions.layers[0].b,
      transitionsA2: decoded.transitions.layers[1].a,
      transitionsB2: decoded.transitions.layers[1].b,
      elevation: decoded.elevation,
      tints: decoded.tints ?? new Uint32Array(cells).fill(NEUTRAL_TINT),
      shade: spread(
        new Uint16Array(cells).fill(NO_SHADE_EXCEPTION),
        decoded.shade.cells,
        decoded.shade.values,
      ),
      picks: spread(new Uint8Array(cells), decoded.picks.transitions, IN_SET),
      roughness: spread(
        new Uint8Array(nodes).fill(NO_ROUGHNESS_EXCEPTION),
        decoded.roughness.nodes,
        decoded.roughness.values,
      ),
      roads: spread(new Uint8Array(nodes), decoded.roads.nodes, IN_SET),
      roadKind: spread(
        new Uint16Array(nodes).fill(NO_ROAD_KIND),
        roadKinds?.nodes ?? new Uint32Array(0),
        roadKinds?.values ?? NO_ROAD_KIND,
      ),
      objectType: spread(new Uint32Array(nodes).fill(NO_OBJECT), objects.nodes, objects.types),
      objectLevel: spread(new Uint8Array(nodes), objects.nodes, objects.levels),
      objectOwner: spread(new Uint8Array(nodes).fill(NO_OWNER), objects.owners.nodes, objects.owners.seats),
      objectChest,
      objectTint: spread(
        new Uint32Array(nodes).fill(NEUTRAL_TINT),
        objects.tints?.nodes ?? new Uint32Array(0),
        objects.tints?.values ?? NEUTRAL_TINT,
      ),
      objectInfinite: spread(new Uint8Array(nodes), objects.infinite ?? new Uint32Array(0), IN_SET),
    },
    fish: [...decoded.fish],
  };
}

/**
 * The terrain as the format decodes it, its index sets gathered from the lanes in ascending order. It
 * costs a pass over every set lane, node lanes included. It shares the terrain's cell lanes and
 * dictionaries, so it holds only until the next edit, and a worker gets a structured clone of it,
 * never its buffers transferred.
 */
export function decodedTerrainOf(terrain: EditorTerrain): DecodedTerrain {
  const { lanes, names } = terrain;
  return decodedFrom(terrain, {
    shade: shadeOf(lanes),
    roughness: roughnessOf(lanes),
    roads: roadsOf(lanes, names.roadKinds),
    objects: decodedObjectsOf(terrain),
    picks: { transitions: gather(lanes.picks, OUT_OF_SET) },
  });
}

/** What a terrain changed in: the lanes written and the dictionaries that gained or lost names. */
export interface TerrainChanges {
  readonly lanes: ReadonlySet<TerrainLane>;
  readonly names: ReadonlySet<TerrainDictionary>;
}

/** The lanes and dictionary that feed the landscape objects of a decoding. */
const OBJECT_SOURCES: readonly TerrainLane[] = [
  'objectType',
  'objectLevel',
  'objectOwner',
  'objectChest',
  'objectTint',
  'objectInfinite',
];

/**
 * {@link decodedTerrainOf} of `terrain`, which has the size of the terrain `previous` was decoded of and
 * differs from it only in `changed`: only the sets the changed lanes and dictionaries feed are gathered
 * again, at the cost of a pass over their lanes.
 */
export function redecodedTerrainOf(
  previous: DecodedTerrain,
  terrain: EditorTerrain,
  changed: TerrainChanges,
): DecodedTerrain {
  const { lanes, names } = terrain;
  const wrote = (lane: TerrainLane): boolean => changed.lanes.has(lane);
  return decodedFrom(terrain, {
    shade: wrote('shade') ? shadeOf(lanes) : previous.shade,
    roughness: wrote('roughness') ? roughnessOf(lanes) : previous.roughness,
    roads:
      wrote('roads') || wrote('roadKind') || changed.names.has('roadKinds')
        ? roadsOf(lanes, names.roadKinds)
        : previous.roads,
    objects:
      OBJECT_SOURCES.some(wrote) || changed.names.has('objects')
        ? decodedObjectsOf(terrain)
        : previous.objects,
    picks: wrote('picks') ? { transitions: gather(lanes.picks, OUT_OF_SET) } : previous.picks,
  });
}

/** The index sets a decoding gathers from the lanes. */
type GatheredSets = Pick<DecodedTerrain, 'shade' | 'roughness' | 'roads' | 'objects' | 'picks'>;

/** The decoding of `terrain` with `sets` gathered from it, its other lanes and its names shared. */
function decodedFrom(terrain: EditorTerrain, sets: GatheredSets): DecodedTerrain {
  const { lanes, names } = terrain;
  return {
    header: terrain.header,
    width: terrain.width,
    height: terrain.height,
    materials: { names: names.materials, cells: lanes.materials },
    ground: { names: names.patterns, a: lanes.groundA, b: lanes.groundB },
    transitions: transitionsOf(terrain),
    elevation: lanes.elevation,
    tints: lanes.tints,
    shade: sets.shade,
    roughness: sets.roughness,
    roads: sets.roads,
    objects: sets.objects,
    fish: [...terrain.fish],
    picks: sets.picks,
  };
}

/** The landscape objects of {@link decodedTerrainOf}, which a lowering of changed objects reads. */
export function decodedObjectsOf(terrain: EditorTerrain): DecodedTerrain['objects'] {
  const { lanes, names } = terrain;
  const objectNodes = gather(lanes.objectType, NO_OBJECT);
  const ownedNodes = ownedOf(objectNodes, lanes.objectOwner);
  const tintedNodes = tintedOf(objectNodes, lanes.objectTint);
  const infiniteNodes = infiniteOf(objectNodes, lanes.objectInfinite);
  return {
    names: names.objects,
    nodes: objectNodes,
    types: valuesAt(lanes.objectType, objectNodes, new Uint16Array(objectNodes.length)),
    levels: valuesAt(lanes.objectLevel, objectNodes, new Uint8Array(objectNodes.length)),
    owners: {
      nodes: ownedNodes,
      seats: valuesAt(lanes.objectOwner, ownedNodes, new Uint8Array(ownedNodes.length)),
    },
    ...(tintedNodes.length > 0 && {
      tints: {
        nodes: tintedNodes,
        values: valuesAt(lanes.objectTint, tintedNodes, new Uint32Array(tintedNodes.length)),
      },
    }),
    ...(infiniteNodes.length > 0 && { infinite: infiniteNodes }),
    chests: chestsOf(objectNodes, lanes.objectChest, terrain.width * HALF_CELLS_PER_CELL),
  };
}

/** The index sets a lowering of the terrain again reads, gathered from its lanes. */
export type GroundSets = Pick<ReloweredSource, 'shade' | 'roughness' | 'roads'>;

/** The part of {@link decodedTerrainOf} a lowering of the terrain again reads: all but the landscape
 *  objects and the parts lowering never reads, so it costs nothing per object. */
export function decodedGroundOf(terrain: EditorTerrain): ReloweredSource {
  const { lanes, names } = terrain;
  return groundFrom(terrain, {
    shade: shadeOf(lanes),
    roughness: roughnessOf(lanes),
    roads: roadsOf(lanes, names.roadKinds),
  });
}

/**
 * {@link decodedGroundOf} of `terrain`, which differs from the terrain `previous` was gathered of only in
 * `changed`: only the sets the changed lanes and dictionaries feed are gathered again, at the cost of a
 * pass over their lanes.
 */
export function redecodedGroundOf(
  previous: GroundSets,
  terrain: EditorTerrain,
  changed: TerrainChanges,
): ReloweredSource {
  const { lanes, names } = terrain;
  const wrote = (lane: TerrainLane): boolean => changed.lanes.has(lane);
  return groundFrom(terrain, {
    shade: wrote('shade') ? shadeOf(lanes) : previous.shade,
    roughness: wrote('roughness') ? roughnessOf(lanes) : previous.roughness,
    roads:
      wrote('roads') || wrote('roadKind') || changed.names.has('roadKinds')
        ? roadsOf(lanes, names.roadKinds)
        : previous.roads,
  });
}

/** The ground of `terrain` with `sets` gathered from it, its lanes and names shared. */
function groundFrom(terrain: EditorTerrain, sets: GroundSets): ReloweredSource {
  const { lanes, names } = terrain;
  return {
    width: terrain.width,
    height: terrain.height,
    ground: { names: names.patterns, a: lanes.groundA, b: lanes.groundB },
    transitions: transitionsOf(terrain),
    elevation: lanes.elevation,
    tints: lanes.tints,
    ...sets,
    fish: [...terrain.fish],
  };
}

function transitionsOf({ lanes, names }: EditorTerrain): DecodedTerrain['transitions'] {
  return {
    names: names.transitions,
    layers: [
      { a: lanes.transitionsA1, b: lanes.transitionsB1 },
      { a: lanes.transitionsA2, b: lanes.transitionsB2 },
    ],
  };
}

/** The cells whose shade differs from the shading rule's, with that shade. */
function shadeOf(lanes: TerrainLanes): DecodedTerrain['shade'] {
  const cells = gather(lanes.shade, NO_SHADE_EXCEPTION);
  return { cells, values: valuesAt(lanes.shade, cells, new Uint8Array(cells.length)) };
}

/** The nodes whose roughness differs from the roughness rule's, with that roughness. */
function roughnessOf(lanes: TerrainLanes): DecodedTerrain['roughness'] {
  const nodes = gather(lanes.roughness, NO_ROUGHNESS_EXCEPTION);
  return { nodes, values: valuesAt(lanes.roughness, nodes, new Uint8Array(nodes.length)) };
}

/** The road nodes, and the kinds of those not stone, left out when every road is stone. A kind on a
 *  node off the road plays no part. */
function roadsOf(lanes: TerrainLanes, names: readonly string[]): DecodedTerrain['roads'] {
  const nodes = gather(lanes.roads, OUT_OF_SET);
  let count = 0;
  for (const node of nodes) if (lanes.roadKind[node] !== NO_ROAD_KIND) count++;
  if (count === 0) return { nodes };
  const kindNodes = new Uint32Array(count);
  let at = 0;
  for (const node of nodes) if (lanes.roadKind[node] !== NO_ROAD_KIND) kindNodes[at++] = node;
  return {
    nodes,
    kinds: { names, nodes: kindNodes, values: valuesAt(lanes.roadKind, kindNodes, new Uint16Array(count)) },
  };
}

/** Writes `values` (one per index, or one for all) at `indexes` of `lane`, and returns the lane. */
function spread<Lane extends Uint8Array | Uint16Array | Uint32Array>(
  lane: Lane,
  indexes: Uint32Array,
  values: ArrayLike<number> | number,
): Lane {
  for (let i = 0; i < indexes.length; i++) {
    lane[indexes[i] ?? 0] = typeof values === 'number' ? values : (values[i] ?? 0);
  }
  return lane;
}

/** The ascending indexes at which `lane` holds something other than `empty`. */
function gather(lane: ArrayLike<number>, empty: number): Uint32Array {
  let count = 0;
  for (let i = 0; i < lane.length; i++) if (lane[i] !== empty) count++;
  const indexes = new Uint32Array(count);
  let at = 0;
  for (let i = 0; i < lane.length; i++) if (lane[i] !== empty) indexes[at++] = i;
  return indexes;
}

/** The object nodes whose object has an owner. */
function ownedOf(objectNodes: Uint32Array, owners: Uint8Array): Uint32Array {
  let count = 0;
  for (const node of objectNodes) if (owners[node] !== NO_OWNER) count++;
  const owned = new Uint32Array(count);
  let at = 0;
  for (const node of objectNodes) if (owners[node] !== NO_OWNER) owned[at++] = node;
  return owned;
}

/** The object nodes whose object is tinted. */
function tintedOf(objectNodes: Uint32Array, tints: Uint32Array): Uint32Array {
  return objectNodes.filter((node) => tints[node] !== NEUTRAL_TINT);
}

/** The object nodes marked as infinite deposits. */
function infiniteOf(objectNodes: Uint32Array, infinite: Uint8Array): Uint32Array {
  return objectNodes.filter((node) => infinite[node] === IN_SET);
}

/** The contents of the chests among the object nodes, in node order, on a lattice `nodeWidth` across. */
function chestsOf(
  objectNodes: Uint32Array,
  chests: Uint8Array,
  nodeWidth: number,
): DecodedTerrain['objects']['chests'] {
  const found: DecodedTerrain['objects']['chests'][number][] = [];
  for (const node of objectNodes) {
    const contents = nameOfChestType(chests[node] ?? NO_CHEST);
    if (contents !== undefined)
      found.push({ hx: node % nodeWidth, hy: Math.floor(node / nodeWidth), contents });
  }
  return found;
}

/** Fills `values` with the value of `lane` at each of `indexes`, and returns it. */
function valuesAt<Values extends Uint8Array | Uint16Array | Uint32Array>(
  lane: ArrayLike<number>,
  indexes: Uint32Array,
  values: Values,
): Values {
  for (let i = 0; i < indexes.length; i++) values[i] = lane[indexes[i] ?? 0] ?? 0;
  return values;
}
