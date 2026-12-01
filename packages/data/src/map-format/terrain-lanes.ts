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
  /** 0 or `record * TRANSITION_VARIANTS + pair + 1`: u16 past 42 records. */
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
/**
 * The corner variants of one transition record a document's transition value counts, a fixed property
 * of format version 1: a value is 0 or `record * TRANSITION_VARIANTS + pair + 1`. Lowering copies the
 * lanes as they stand, so the game's `TRANSITION_PAIRS` must be the same count, which `satisfies`
 * checks at build time.
 */
export const TRANSITION_VARIANTS = 6 satisfies typeof TRANSITION_PAIRS;

/** The most transition records whose values stay within u16. */
export const MAX_TRANSITION_RECORDS = Math.floor(KEPT_INDEX_MAX / TRANSITION_VARIANTS);

/** The transition value that draws no overlay. */
export const NO_OVERLAY = 0;
/** How far a transition value sits above `record * TRANSITION_VARIANTS + pair`. */
const OVERLAY_OFFSET = 1;

/** The transition value that draws pair `pair` of the record at `record` of the map's dictionary. */
export function overlayValue(record: number, pair: number): number {
  return record * TRANSITION_VARIANTS + pair + OVERLAY_OFFSET;
}

/** The transition value a document holds for an original map's `emt` value, `record *
 *  TRANSITION_PAIRS + pair`, whose 255 draws no overlay. */
export function documentTransition(stored: number): number {
  if (stored === TRANSITION_NONE) return NO_OVERLAY;
  return overlayValue(Math.floor(stored / TRANSITION_PAIRS), stored % TRANSITION_PAIRS);
}

/** The record and pair variant a document transition value draws; none for {@link NO_OVERLAY}. */
export function transitionRef(value: number): { readonly record: number; readonly pair: number } | undefined {
  if (value === NO_OVERLAY) return undefined;
  const variant = value - OVERLAY_OFFSET;
  return { record: Math.floor(variant / TRANSITION_VARIANTS), pair: variant % TRANSITION_VARIANTS };
}

/** The values each lane of a fixed bound holds; a lane of indexes is bound by its dictionary instead. */
export const TERRAIN_LANE_BOUNDS = {
  elevation: { max: 255 },
  tints: { max: VERTEX_PALETTE_ENTRIES - 1 },
  shade: { max: SHADE_MAX },
  roughness: { max: ROUGHNESS_MAX },
  /** An object's level, as its landscape class reads it (MAP-FORMAT.md "Terrain document"); no class
   *  takes 0. */
  objectLevel: { min: 1, max: 255 },
  ownerSeat: { max: SEAT_MAX },
} as const satisfies Readonly<Record<string, LaneBound>>;

/** One overlay layer decoded: the transition value of each cell's top (a) and bottom (b) triangle. */
export interface TransitionLayer {
  readonly a: Kept<'transitions'>;
  readonly b: Kept<'transitions'>;
}

/** A terrain document with its lanes decoded: value lanes in their kept width, sets as ascending
 *  indexes. `tints` stays absent where the document leaves it out. */
export interface DecodedTerrain {
  readonly header: TerrainDocument['header'];
  readonly width: number;
  readonly height: number;
  readonly materials: { readonly names: readonly string[]; readonly cells: Kept<'materials'> };
  readonly ground: {
    readonly names: readonly string[];
    readonly a: Kept<'ground'>;
    readonly b: Kept<'ground'>;
  };
  readonly transitions: {
    readonly names: readonly string[];
    /** The first layer draws over the second. */
    readonly layers: readonly [TransitionLayer, TransitionLayer];
  };
  readonly elevation: Kept<'elevation'>;
  readonly tints?: Kept<'tints'>;
  readonly shade: { readonly cells: Uint32Array; readonly values: Kept<'shade'> };
  readonly roughness: { readonly nodes: Uint32Array; readonly values: Kept<'roughness'> };
  readonly roads: { readonly nodes: Uint32Array };
  readonly objects: {
    readonly names: readonly string[];
    readonly nodes: Uint32Array;
    readonly types: Kept<'objectType'>;
    readonly levels: Kept<'objectLevel'>;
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
      { max: transitions.names.length * TRANSITION_VARIANTS },
      TERRAIN_LANE_MEMORY.transitions,
      path,
    );
  const layer = (stored: TerrainDocument['transitions']['layers'][number], at: number): TransitionLayer => ({
    a: transition(stored.a, `transitions.layers.${at}.a`),
    b: transition(stored.b, `transitions.layers.${at}.b`),
  });
  const [over, under] = transitions.layers;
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
      names: ground.names,
      a: nameLane(ground.a, ground.names, 'ground.names', TERRAIN_LANE_MEMORY.ground, 'ground.a'),
      b: nameLane(ground.b, ground.names, 'ground.names', TERRAIN_LANE_MEMORY.ground, 'ground.b'),
    },
    transitions: { names: transitions.names, layers: [layer(over, 0), layer(under, 1)] },
    elevation: cellLane(
      document.elevation,
      TERRAIN_LANE_BOUNDS.elevation,
      TERRAIN_LANE_MEMORY.elevation,
      'elevation',
    ),
    ...(tints !== undefined && {
      tints: cellLane(tints, TERRAIN_LANE_BOUNDS.tints, TERRAIN_LANE_MEMORY.tints, 'tints'),
    }),
    shade: {
      cells: shadeCells,
      values: column(
        shade.values,
        shadeCells,
        TERRAIN_LANE_BOUNDS.shade,
        TERRAIN_LANE_MEMORY.shade,
        'shade.values',
      ),
    },
    roughness: {
      nodes: roughNodes,
      values: column(
        roughness.values,
        roughNodes,
        TERRAIN_LANE_BOUNDS.roughness,
        TERRAIN_LANE_MEMORY.roughness,
        'roughness.values',
      ),
    },
    roads: { nodes: decodeIndexSet(document.roads.nodes, nodeCount, 'roads.nodes') },
    objects: {
      names: objects.names,
      nodes: objectNodes,
      types: column(
        objects.types,
        objectNodes,
        indexBound(objects.names, objectNodes.length, 'objects.names', 'objects.types'),
        TERRAIN_LANE_MEMORY.objectType,
        'objects.types',
      ),
      levels: column(
        objects.levels,
        objectNodes,
        TERRAIN_LANE_BOUNDS.objectLevel,
        TERRAIN_LANE_MEMORY.objectLevel,
        'objects.levels',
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
    ground: { names: [...ground.names], a: encodeLane(ground.a), b: encodeLane(ground.b) },
    transitions: {
      names: [...transitions.names],
      layers: [
        { a: encodeLane(transitions.layers[0].a), b: encodeLane(transitions.layers[0].b) },
        { a: encodeLane(transitions.layers[1].a), b: encodeLane(transitions.layers[1].b) },
      ],
    },
    elevation: encodeLane(terrain.elevation),
    ...(tints?.some((tint) => tint !== 0) === true && { tints: encodeLane(tints) }),
    shade: { cells: encodeIndexSet(shade.cells), values: encodeLane(shade.values) },
    roughness: { nodes: encodeIndexSet(roughness.nodes), values: encodeLane(roughness.values) },
    roads: { nodes: encodeIndexSet(terrain.roads.nodes) },
    objects: {
      names: [...objects.names],
      nodes: encodeIndexSet(objects.nodes),
      types: encodeLane(objects.types),
      levels: encodeLane(objects.levels),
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
      TERRAIN_LANE_BOUNDS.ownerSeat,
      TERRAIN_LANE_MEMORY.ownerSeat,
      'objects.owners.seats',
    ),
  };
}
