import { VERTEX_PALETTE_ENTRIES } from '../schema/landscape/vertex-palette.js';
import { TRANSITION_NONE, TRANSITION_PAIRS } from '../schema/maps/terrain/encoding.js';
import { HALF_CELLS_PER_CELL } from '../schema/maps/terrain/file.js';
import { ROUGHNESS_MAX, SHADE_MAX } from '../schema/maps/terrain/layers.js';
import { SEAT_MAX } from './ids.js';
import {
  decodeIndexSet,
  decodeLane,
  encodeIndexSet,
  encodeLane,
  type Lane,
  type LaneArrays,
  type LaneBound,
  type LaneEncoding,
  LaneError,
} from './lanes.js';
import type { TerrainDocument } from './terrain.js';

/** The width each value lane is kept at in memory: the widest a writer reaches on it, so an edit
 *  never meets an array too narrow for a valid value. Index sets decode to absolute u32 indexes. */
export const TERRAIN_LANE_MEMORY = {
  /** Indexes into the materials, patterns and object types: u16 past 256 names. */
  materials: 'u16',
  ground: 'u16',
  objectType: 'u16',
  /** 0 or `record * 6 + pair + 1`: u16 past 42 records. */
  transitions: 'u16',
  elevation: 'u8',
  tints: 'u8',
  shade: 'u8',
  roughness: 'u8',
  objectLevel: 'u8',
  ownerSeat: 'u8',
} as const satisfies Readonly<Record<string, LaneEncoding>>;
type Kept<Kind extends keyof typeof TERRAIN_LANE_MEMORY> = LaneArrays[(typeof TERRAIN_LANE_MEMORY)[Kind]];

/** The largest value of the u16 the index lanes are kept at. */
const KEPT_INDEX_MAX = 0xffff;
/** The most names a dictionary holds: every index its u16 lane reaches. */
export const MAX_DICTIONARY_NAMES = KEPT_INDEX_MAX + 1;
/** The most transition records whose values `record * 6 + pair + 1` stay within u16. */
export const MAX_TRANSITION_RECORDS = Math.floor(KEPT_INDEX_MAX / TRANSITION_PAIRS);

/** The transition value that draws no overlay; any other is `record * 6 + pair + 1`. */
export const NO_OVERLAY = 0;
/** How far a document's transition value sits above the stored `record * 6 + pair`. */
const OVERLAY_OFFSET = 1;

/** The transition value that draws pair `pair` of the record at `record` of the map's dictionary. */
export function overlayValue(record: number, pair: number): number {
  return record * TRANSITION_PAIRS + pair + OVERLAY_OFFSET;
}

/** The transition value a document holds for a stored `emt` value, whose 255 draws no overlay. */
export function documentTransition(stored: number): number {
  return stored === TRANSITION_NONE ? NO_OVERLAY : stored + OVERLAY_OFFSET;
}

/** The record and pair variant a document transition value draws; none for {@link NO_OVERLAY}. */
export function transitionRef(value: number): { readonly record: number; readonly pair: number } | undefined {
  if (value === NO_OVERLAY) return undefined;
  const stored = value - OVERLAY_OFFSET;
  return { record: Math.floor(stored / TRANSITION_PAIRS), pair: stored % TRANSITION_PAIRS };
}

const ELEVATION_MAX = 255;
/** An object's level, as its landscape class reads it (MAP-FORMAT.md "Terrain document"); no class
 *  takes 0. */
const OBJECT_LEVEL = { min: 1, max: 255 } as const satisfies LaneBound;

/** A terrain document with its lanes decoded: value lanes in their kept width, sets as ascending
 *  indexes. `tints` stays absent where the document leaves it out. */
export interface DecodedTerrain {
  readonly header: TerrainDocument['header'];
  readonly width: number;
  readonly height: number;
  readonly materials: { readonly names: readonly string[]; readonly cells: Kept<'materials'> };
  readonly ground: {
    readonly patterns: readonly string[];
    readonly a: Kept<'ground'>;
    readonly b: Kept<'ground'>;
  };
  readonly transitions: {
    readonly records: readonly string[];
    readonly a1: Kept<'transitions'>;
    readonly b1: Kept<'transitions'>;
    readonly a2: Kept<'transitions'>;
    readonly b2: Kept<'transitions'>;
  };
  readonly elevation: Kept<'elevation'>;
  readonly tints?: Kept<'tints'>;
  readonly shade: { readonly cells: Uint32Array; readonly values: Kept<'shade'> };
  readonly roughness: { readonly nodes: Uint32Array; readonly values: Kept<'roughness'> };
  readonly roads: { readonly nodes: Uint32Array };
  readonly objects: {
    readonly types: readonly string[];
    readonly nodes: Uint32Array;
    readonly type: Kept<'objectType'>;
    readonly level: Kept<'objectLevel'>;
    readonly owners: { readonly nodes: Uint32Array; readonly seats: Kept<'ownerSeat'> };
  };
  readonly fish: TerrainDocument['fish'];
  readonly picks: { readonly transitions: Uint32Array };
}

/** Decodes every lane of a parsed terrain document and checks its length and values, throwing a
 *  {@link LaneError} that names the lane's path. */
export function decodeTerrain(document: TerrainDocument): DecodedTerrain {
  const { width, height, materials, ground, transitions, objects, tints, shade, roughness } = document;
  const cellCount = width * height;
  const nodeCount = cellCount * HALF_CELLS_PER_CELL * HALF_CELLS_PER_CELL;
  const cellLane = <Memory extends LaneEncoding>(
    lane: Lane,
    bound: LaneBound,
    memory: Memory,
    path: string,
  ) => decodeLane(lane, { kind: 'cell', width, height }, bound, memory, path);
  const nameLane = <Memory extends LaneEncoding>(
    lane: Lane,
    names: readonly string[],
    dictionary: string,
    memory: Memory,
    path: string,
  ) => cellLane(lane, indexBound(names, cellCount, dictionary, path), memory, path);
  const transition = (lane: Lane, path: string) =>
    cellLane(
      lane,
      { max: transitions.records.length * TRANSITION_PAIRS },
      TERRAIN_LANE_MEMORY.transitions,
      path,
    );
  const objectNodes = decodeIndexSet(objects.nodes, nodeCount, 'objects.nodes');
  const shadeCells = decodeIndexSet(shade.cells, cellCount, 'shade.cells');
  const roughNodes = decodeIndexSet(roughness.nodes, nodeCount, 'roughness.nodes');
  return {
    header: document.header,
    width,
    height,
    materials: {
      names: materials.names,
      cells: nameLane(
        materials.cells,
        materials.names,
        'materials.names',
        TERRAIN_LANE_MEMORY.materials,
        'materials.cells',
      ),
    },
    ground: {
      patterns: ground.patterns,
      a: nameLane(ground.a, ground.patterns, 'ground.patterns', TERRAIN_LANE_MEMORY.ground, 'ground.a'),
      b: nameLane(ground.b, ground.patterns, 'ground.patterns', TERRAIN_LANE_MEMORY.ground, 'ground.b'),
    },
    transitions: {
      records: transitions.records,
      a1: transition(transitions.a1, 'transitions.a1'),
      b1: transition(transitions.b1, 'transitions.b1'),
      a2: transition(transitions.a2, 'transitions.a2'),
      b2: transition(transitions.b2, 'transitions.b2'),
    },
    elevation: cellLane(
      document.elevation,
      { max: ELEVATION_MAX },
      TERRAIN_LANE_MEMORY.elevation,
      'elevation',
    ),
    ...(tints !== undefined && {
      tints: cellLane(tints, { max: VERTEX_PALETTE_ENTRIES - 1 }, TERRAIN_LANE_MEMORY.tints, 'tints'),
    }),
    shade: {
      cells: shadeCells,
      values: column(shade.values, shadeCells, { max: SHADE_MAX }, TERRAIN_LANE_MEMORY.shade, 'shade.values'),
    },
    roughness: {
      nodes: roughNodes,
      values: column(
        roughness.values,
        roughNodes,
        { max: ROUGHNESS_MAX },
        TERRAIN_LANE_MEMORY.roughness,
        'roughness.values',
      ),
    },
    roads: { nodes: decodeIndexSet(document.roads.nodes, nodeCount, 'roads.nodes') },
    objects: {
      types: objects.types,
      nodes: objectNodes,
      type: column(
        objects.type,
        objectNodes,
        indexBound(objects.types, objectNodes.length, 'objects.types', 'objects.type'),
        TERRAIN_LANE_MEMORY.objectType,
        'objects.type',
      ),
      level: column(
        objects.level,
        objectNodes,
        OBJECT_LEVEL,
        TERRAIN_LANE_MEMORY.objectLevel,
        'objects.level',
      ),
      owners: owners(objects.owners, objectNodes, nodeCount),
    },
    fish: onLattice(document.fish, width * HALF_CELLS_PER_CELL, height * HALF_CELLS_PER_CELL),
    picks: { transitions: decodeIndexSet(document.picks.transitions, cellCount, 'picks.transitions') },
  };
}

/** The fish swarms, each on a node of the `nodeWidth` x `nodeHeight` lattice. */
function onLattice(
  fish: TerrainDocument['fish'],
  nodeWidth: number,
  nodeHeight: number,
): TerrainDocument['fish'] {
  for (const [index, { hx, hy }] of fish.entries()) {
    if (hx < 0 || hy < 0 || hx >= nodeWidth || hy >= nodeHeight)
      throw new LaneError(
        'fish',
        `(${hx}, ${hy}) lies outside the ${nodeWidth} x ${nodeHeight} lattice`,
        `[${index}]`,
      );
  }
  return fish;
}

/** The stored form of a decoded terrain: every lane at its narrowest width, sets gap-coded, and a
 *  tints lane left out when no cell is tinted. */
export function encodeTerrain(terrain: DecodedTerrain): TerrainDocument {
  const { materials, ground, transitions, objects, tints, shade, roughness } = terrain;
  return {
    header: terrain.header,
    width: terrain.width,
    height: terrain.height,
    materials: { names: [...materials.names], cells: encodeLane(materials.cells) },
    ground: { patterns: [...ground.patterns], a: encodeLane(ground.a), b: encodeLane(ground.b) },
    transitions: {
      records: [...transitions.records],
      a1: encodeLane(transitions.a1),
      b1: encodeLane(transitions.b1),
      a2: encodeLane(transitions.a2),
      b2: encodeLane(transitions.b2),
    },
    elevation: encodeLane(terrain.elevation),
    ...(tints?.some((tint) => tint !== 0) === true && { tints: encodeLane(tints) }),
    shade: { cells: encodeIndexSet(shade.cells), values: encodeLane(shade.values) },
    roughness: { nodes: encodeIndexSet(roughness.nodes), values: encodeLane(roughness.values) },
    roads: { nodes: encodeIndexSet(terrain.roads.nodes) },
    objects: {
      types: [...objects.types],
      nodes: encodeIndexSet(objects.nodes),
      type: encodeLane(objects.type),
      level: encodeLane(objects.level),
      owners: { nodes: encodeIndexSet(objects.owners.nodes), seats: encodeLane(objects.owners.seats) },
    },
    fish: terrain.fish,
    picks: { transitions: encodeIndexSet(terrain.picks.transitions) },
  };
}

/** The bound of `length` indexes into `names`; an index into an empty dictionary is refused by name. */
function indexBound(names: readonly string[], length: number, dictionary: string, path: string): LaneBound {
  if (names.length === 0 && length > 0)
    throw new LaneError(path, `indexes ${dictionary}, which holds no name`);
  return { max: names.length - 1 };
}

/** A column of a list: one value per index of the list's first column, `set`. */
function column<Memory extends LaneEncoding>(
  lane: Lane,
  set: Uint32Array,
  bound: LaneBound,
  memory: Memory,
  path: string,
): LaneArrays[Memory] {
  return decodeLane(lane, { kind: 'column', length: set.length }, bound, memory, path);
}

/** The owned objects: a subset of the object nodes, each with its seat. */
function owners(
  stored: TerrainDocument['objects']['owners'],
  objectNodes: Uint32Array,
  nodeCount: number,
): DecodedTerrain['objects']['owners'] {
  const nodes = decodeIndexSet(stored.nodes, nodeCount, 'objects.owners.nodes');
  let at = 0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i] ?? 0;
    while (at < objectNodes.length && (objectNodes[at] ?? 0) < node) at++;
    if (objectNodes[at] !== node) {
      throw new LaneError('objects.owners.nodes', `node ${node} holds no object`, `[${i}]`);
    }
  }
  return {
    nodes,
    seats: column(
      stored.seats,
      nodes,
      { max: SEAT_MAX },
      TERRAIN_LANE_MEMORY.ownerSeat,
      'objects.owners.seats',
    ),
  };
}
