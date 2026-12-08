import {
  HALF_CELLS_PER_CELL,
  MAX_OBJECT_LEVEL,
  MIN_OBJECT_LEVEL,
  NEUTRAL_TINT,
  ROUGHNESS_MAX,
  SEAT_MAX,
  SHADE_MAX,
  TINT_COLOUR_MAX,
  TRANSITION_NONE,
  TRANSITION_PAIRS,
} from '@open-northland/data';
import type { TerrainDocument } from './document.js';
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

/** The width each value lane is kept at in memory: the widest a writer reaches on it, so an edit
 *  never meets an array too narrow for a valid value. Index sets decode to absolute u32 indexes. */
export const TERRAIN_LANE_MEMORY = {
  /** Indexes into the materials, patterns and object types: u16 past 256 names. */
  materials: 'u16',
  ground: 'u16',
  objectType: 'u16',
  roadKind: 'u16',
  /** 0 or `record * TRANSITION_VARIANTS + pair + 1`: u16 past 42 records. */
  transitions: 'u16',
  elevation: 'u8',
  /** `0xRRGGBB` colours. */
  tints: 'u32',
  shade: 'u8',
  roughness: 'u8',
  objectLevel: 'u8',
  ownerSeat: 'u8',
  objectTint: 'u32',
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
  /** A stored tint is never {@link NEUTRAL_TINT}: an untinted cell or object is left out of its set. */
  tint: { max: TINT_COLOUR_MAX },
  shade: { max: SHADE_MAX },
  roughness: { max: ROUGHNESS_MAX },
  objectLevel: { min: MIN_OBJECT_LEVEL, max: MAX_OBJECT_LEVEL },
  ownerSeat: { max: SEAT_MAX },
} as const satisfies Readonly<Record<string, LaneBound>>;

/** One overlay layer decoded: the transition value of each cell's top (a) and bottom (b) triangle. */
export interface TransitionLayer {
  readonly a: Kept<'transitions'>;
  readonly b: Kept<'transitions'>;
}

/** The road nodes of a kind other than the game's own stone road, by the name of each road kind. */
export interface RoadKinds {
  readonly names: readonly string[];
  readonly nodes: Uint32Array;
  readonly values: Kept<'roadKind'>;
}

/** A terrain document with its lanes decoded: value lanes in their kept width, sets as ascending
 *  indexes. `tints` and `roads.kinds` stay absent where the document leaves them out. */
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
  /** The tint of every cell, {@link NEUTRAL_TINT} where the document tints none. */
  readonly tints?: Kept<'tints'>;
  readonly shade: { readonly cells: Uint32Array; readonly values: Kept<'shade'> };
  readonly roughness: { readonly nodes: Uint32Array; readonly values: Kept<'roughness'> };
  readonly roads: {
    readonly nodes: Uint32Array;
    /** The road nodes of a kind other than stone, a subset of `nodes`, each with its kind as an index
     *  into `names`; absent where the document leaves it out. */
    readonly kinds?: RoadKinds;
  };
  readonly objects: {
    readonly names: readonly string[];
    readonly nodes: Uint32Array;
    readonly types: Kept<'objectType'>;
    readonly levels: Kept<'objectLevel'>;
    readonly owners: { readonly nodes: Uint32Array; readonly seats: Kept<'ownerSeat'> };
    /** The tinted objects, a subset of `nodes`, each with its colour; absent where the document leaves
     *  it out. */
    readonly tints?: { readonly nodes: Uint32Array; readonly values: Kept<'objectTint'> };
    /** The deposit nodes that do not deplete, a subset of `nodes`; absent where the document leaves
     *  it out. */
    readonly infinite?: Uint32Array;
    /** One per chest object at most, each on an object's node, in any order. */
    readonly chests: TerrainDocument['objects']['chests'];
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
    ...(tints !== undefined && { tints: cellTints(tints, cellCount) }),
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
    roads: roadsOf(document.roads, nodeCount),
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
      ...(objects.tints !== undefined && { tints: objectTints(objects.tints, objectNodes, nodeCount) }),
      ...(objects.infinite !== undefined && {
        infinite: infiniteObjects(objects.infinite, objectNodes, nodeCount),
      }),
      chests: chestsOnObjects(objects.chests, objectNodes, width * HALF_CELLS_PER_CELL),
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

/** The stored form of a decoded terrain: every lane at its narrowest width, sets gap-coded, a tints
 *  lane left out when no cell is tinted, object tints when no object is, and road kinds when every
 *  road is stone. */
export function encodeTerrain(terrain: DecodedTerrain): TerrainDocument {
  const { materials, ground, transitions, objects, tints, shade, roughness } = terrain;
  const roadKinds = terrain.roads.kinds;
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
    ...(tints !== undefined && tintedCells(tints)),
    shade: { cells: encodeIndexSet(shade.cells), values: encodeLane(shade.values) },
    roughness: { nodes: encodeIndexSet(roughness.nodes), values: encodeLane(roughness.values) },
    roads: {
      nodes: encodeIndexSet(terrain.roads.nodes),
      ...(roadKinds !== undefined &&
        roadKinds.nodes.length > 0 && {
          kinds: {
            names: [...roadKinds.names],
            nodes: encodeIndexSet(roadKinds.nodes),
            values: encodeLane(roadKinds.values),
          },
        }),
    },
    objects: {
      names: [...objects.names],
      nodes: encodeIndexSet(objects.nodes),
      types: encodeLane(objects.types),
      levels: encodeLane(objects.levels),
      owners: { nodes: encodeIndexSet(objects.owners.nodes), seats: encodeLane(objects.owners.seats) },
      ...(objects.tints !== undefined &&
        objects.tints.nodes.length > 0 && {
          tints: { nodes: encodeIndexSet(objects.tints.nodes), values: encodeLane(objects.tints.values) },
        }),
      ...(objects.infinite !== undefined &&
        objects.infinite.length > 0 && {
          infinite: encodeIndexSet(objects.infinite),
        }),
      chests: [...objects.chests],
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

/** The road nodes and, where the document names them, the kinds of a subset of them. */
function roadsOf(stored: TerrainDocument['roads'], nodeCount: number): DecodedTerrain['roads'] {
  const nodes = decodeIndexSet(stored.nodes, nodeCount, 'roads.nodes');
  const { kinds } = stored;
  if (kinds === undefined) return { nodes };
  const kindNodes = decodeIndexSet(kinds.nodes, nodeCount, 'roads.kinds.nodes');
  subsetOf(kindNodes, nodes, 'roads.kinds.nodes', 'holds no road');
  const bound = indexBound(kinds.names, kindNodes.length, 'roads.kinds.names', 'roads.kinds.values');
  return {
    nodes,
    kinds: {
      names: kinds.names,
      nodes: kindNodes,
      values: column(kinds.values, kindNodes, bound, TERRAIN_LANE_MEMORY.roadKind, 'roads.kinds.values'),
    },
  };
}

/** Throws a {@link LaneError} at `path` unless every index of `subset` is one of `set`'s; both ascend. */
function subsetOf(subset: Uint32Array, set: Uint32Array, path: string, missing: string): void {
  let at = 0;
  for (let i = 0; i < subset.length; i++) {
    const index = subset[i] ?? 0;
    while (at < set.length && (set[at] ?? 0) < index) at++;
    if (set[at] !== index) throw new LaneError(path, `node ${index} ${missing}`, `[${i}]`);
  }
}

/** The place of `node` in the ascending object nodes `nodes`, or -1 where no object stands. */
export function objectIndexAt(nodes: Uint32Array, node: number): number {
  let low = 0;
  let high = nodes.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const at = nodes[middle] ?? 0;
    if (at === node) return middle;
    if (at < node) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}

/** The chests' contents, each on an object's node of a lattice `nodeWidth` across, one per node. */
function chestsOnObjects(
  chests: TerrainDocument['objects']['chests'],
  objectNodes: Uint32Array,
  nodeWidth: number,
): TerrainDocument['objects']['chests'] {
  const seen = new Set<number>();
  for (const [index, { hx, hy }] of chests.entries()) {
    const node = hy * nodeWidth + hx;
    if (hx >= nodeWidth || objectIndexAt(objectNodes, node) === -1)
      throw new LaneError('objects.chests', `(${hx}, ${hy}) holds no object`, `[${index}]`);
    if (seen.has(node))
      throw new LaneError('objects.chests', `repeats the node (${hx}, ${hy})`, `[${index}]`);
    seen.add(node);
  }
  return chests;
}

/** The owned objects: a subset of the object nodes, each with its seat. */
function owners(
  stored: TerrainDocument['objects']['owners'],
  objectNodes: Uint32Array,
  nodeCount: number,
): DecodedTerrain['objects']['owners'] {
  const nodes = decodeIndexSet(stored.nodes, nodeCount, 'objects.owners.nodes');
  subsetOf(nodes, objectNodes, 'objects.owners.nodes', 'holds no object');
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

/** The tinted objects: a subset of the object nodes, each with its colour. */
function objectTints(
  stored: NonNullable<TerrainDocument['objects']['tints']>,
  objectNodes: Uint32Array,
  nodeCount: number,
): NonNullable<DecodedTerrain['objects']['tints']> {
  const nodes = decodeIndexSet(stored.nodes, nodeCount, 'objects.tints.nodes');
  subsetOf(nodes, objectNodes, 'objects.tints.nodes', 'holds no object');
  return {
    nodes,
    values: tintColumn(stored.values, nodes, TERRAIN_LANE_MEMORY.objectTint, 'objects.tints.values'),
  };
}

/** The infinite deposit objects: a subset of the object nodes. */
function infiniteObjects(
  stored: NonNullable<TerrainDocument['objects']['infinite']>,
  objectNodes: Uint32Array,
  nodeCount: number,
): Uint32Array {
  const nodes = decodeIndexSet(stored, nodeCount, 'objects.infinite');
  subsetOf(nodes, objectNodes, 'objects.infinite', 'holds no object');
  return nodes;
}

/** The tint of every one of `cellCount` cells, spread from the tinted ones. */
function cellTints(stored: NonNullable<TerrainDocument['tints']>, cellCount: number): Kept<'tints'> {
  const cells = decodeIndexSet(stored.cells, cellCount, 'tints.cells');
  const values = tintColumn(stored.values, cells, TERRAIN_LANE_MEMORY.tints, 'tints.values');
  const tints = new Uint32Array(cellCount).fill(NEUTRAL_TINT);
  for (let i = 0; i < cells.length; i++) tints[cells[i] ?? 0] = values[i] ?? NEUTRAL_TINT;
  return tints;
}

/** The stored tints of the cells `tints` gives a colour, left out when none does. */
function tintedCells(tints: Kept<'tints'>): Pick<TerrainDocument, 'tints'> {
  const cells: number[] = [];
  const values: number[] = [];
  for (let cell = 0; cell < tints.length; cell++) {
    const tint = tints[cell] ?? NEUTRAL_TINT;
    if (tint === NEUTRAL_TINT) continue;
    cells.push(cell);
    values.push(tint);
  }
  return cells.length === 0 ? {} : { tints: { cells: encodeIndexSet(cells), values: encodeLane(values) } };
}

/** A column of tint colours, one per index of `set`, none of them {@link NEUTRAL_TINT}. */
function tintColumn<Memory extends LaneEncoding>(
  lane: Lane,
  set: Uint32Array,
  memory: Memory,
  path: string,
): LaneArrays[Memory] {
  const values = column(lane, set, TERRAIN_LANE_BOUNDS.tint, memory, path);
  const neutral = values.indexOf(NEUTRAL_TINT);
  if (neutral !== -1)
    throw new LaneError(path, 'holds the neutral tint, which is left out instead', `[${neutral}]`);
  return values;
}
