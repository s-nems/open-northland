import type {
  ContentNameAliases,
  ContentNameSpace,
  GroundKind,
  GroundLattice,
  NodeBox,
  TerrainMapFile,
} from '@open-northland/data';
import {
  currentName,
  GROUND_LAND,
  HALF_CELLS_PER_CELL,
  TRIANGLE_NODE_SPAN,
  writeGroundLatticeBox,
} from '@open-northland/data';
import { CONTENT_NAME_ALIASES } from '../content/aliases.js';
import { continentLabels, NO_CONTINENT } from '../derive/continents.js';
import { type GroundLanes, type GroundTable, patternGrounds } from '../derive/ground.js';
import { roughnessOfBox } from '../derive/roughness.js';
import { shadeRule } from '../derive/shade.js';
import type { DecodedTerrain } from '../terrain/decoded.js';
import { lowerObjects, lowerRoads } from './terrain.js';

/** An inclusive box of map cells. */
export interface TerrainCellBox {
  readonly minCol: number;
  readonly maxCol: number;
  readonly minRow: number;
  readonly maxRow: number;
}

/** Where a terrain changed since it was lowered: its cell lanes inside `cells` and its node lanes inside
 *  `nodes`, each null where none changed, and its landscape objects as they now stand where they
 *  changed; omitted, they stand as lowered before. */
export interface TerrainChange {
  readonly cells: TerrainCellBox | null;
  readonly nodes: NodeBox | null;
  readonly objects?: DecodedTerrain['objects'];
}

/** What lowering a terrain again reads of it: all but its landscape objects, whose lowering it keeps,
 *  and the parts lowering never reads. */
export type ReloweredSource = Omit<DecodedTerrain, 'header' | 'materials' | 'objects' | 'picks'>;

/** A terrain lowered again after a {@link TerrainChange}. */
export interface ReloweredTerrain {
  readonly map: TerrainMapFile;
  /** Every node whose kind, edges or roughness, or whose cell's ground, may differ from the map
   *  before; null when none may. The continents are renumbered over the whole map instead. */
  readonly nodes: NodeBox | null;
}

/** How far up and to the east of a cell its slope shade may be moved by the cell: the shading rule
 *  reads heights two rows below and two columns west, and ground in its own row and the row above. */
const SHADE_REACH = { west: 1, east: 2, north: 2, south: 1 } as const;

/**
 * `terrain`, which differs from the terrain `previous` was lowered of by `change`, lowered again through
 * `grounds` with what `change` cannot reach taken from `previous`: equal to {@link lowerTerrain} of the
 * whole terrain. Null where that cannot be shown: a terrain of another size, or with a lowered name an
 * alias renames or a dictionary that holds a name twice. No lane but the objects reads them, so their
 * change lowers them alone.
 */
export function relowerTerrain(
  previous: TerrainMapFile,
  terrain: ReloweredSource,
  grounds: GroundTable,
  change: TerrainChange,
  aliases: ContentNameAliases = CONTENT_NAME_ALIASES,
): ReloweredTerrain | null {
  const { width, height } = terrain;
  if (width !== previous.width || height !== previous.height) return null;
  if ((terrain.tints === undefined) !== (previous.tints === undefined)) return null;
  const spelledNow = (space: ContentNameSpace, names: readonly string[]): boolean =>
    new Set(names).size === names.length && names.every((name) => currentName(aliases, space, name) === name);
  if (
    !spelledNow('patterns', terrain.ground.names) ||
    !spelledNow('transitions', terrain.transitions.names) ||
    !spelledNow('patterns', terrain.roads.kinds?.names ?? []) ||
    (change.objects !== undefined && !spelledNow('landscape', change.objects.names))
  )
    return null;
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const nodeHeight = height * HALF_CELLS_PER_CELL;
  const cells = change.cells === null ? null : clampCells(change.cells, width, height);
  const reached = cells === null ? null : touchedNodes(cells, nodeWidth, nodeHeight);
  let { lattice, continents } = previous;
  let roughBox = union(
    reached,
    change.nodes === null ? null : clampNodes(change.nodes, nodeWidth, nodeHeight),
  );
  let latticeBox: NodeBox | null = null;
  if (cells !== null) {
    const relaid = relaidGroundLattice(lattice, width, height, terrain.ground, grounds, cells);
    if (relaid.kindsChanged) {
      const labels = continentLabels(relaid.lattice.kinds, nodeWidth, nodeHeight);
      roughBox = union(roughBox, reachChanged(previous.continents, labels, nodeWidth));
      continents = labels;
    }
    lattice = relaid.lattice;
    latticeBox = relaid.nodes;
  }
  let roughness = previous.roughness;
  if (roughBox !== null) {
    const box = roughBox;
    const values = roughnessOfBox(terrain, grounds, lattice.kinds, continents, box);
    const columns = box.maxHx - box.minHx + 1;
    const out = new Uint8Array(roughness.length);
    out.set(roughness);
    for (let hy = box.minHy; hy <= box.maxHy; hy++) {
      for (let hx = box.minHx; hx <= box.maxHx; hx++) {
        out[hy * nodeWidth + hx] = values[(hy - box.minHy) * columns + (hx - box.minHx)] ?? 0;
      }
    }
    const { nodes, values: held } = terrain.roughness;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i] ?? 0;
      const hx = node % nodeWidth;
      const hy = (node - hx) / nodeWidth;
      if (hx >= box.minHx && hx <= box.maxHx && hy >= box.minHy && hy <= box.maxHy) out[node] = held[i] ?? 0;
    }
    roughness = out;
  }
  const roads =
    change.nodes === null
      ? {
          roads: previous.roads,
          ...(previous.roadKinds !== undefined && { roadKinds: previous.roadKinds }),
        }
      : lowerRoads(terrain);
  const map: TerrainMapFile = {
    width,
    height,
    ground: {
      patterns: terrain.ground.names,
      a: patched(previous.ground.a, terrain.ground.a, cells, width),
      b: patched(previous.ground.b, terrain.ground.b, cells, width),
    },
    transitions: {
      types: terrain.transitions.names,
      a1: patched(previous.transitions.a1, terrain.transitions.layers[0].a, cells, width),
      b1: patched(previous.transitions.b1, terrain.transitions.layers[0].b, cells, width),
      a2: patched(previous.transitions.a2, terrain.transitions.layers[1].a, cells, width),
      b2: patched(previous.transitions.b2, terrain.transitions.layers[1].b, cells, width),
    },
    objects: change.objects === undefined ? previous.objects : lowerObjects(width, change.objects),
    elevation: patched(previous.elevation, terrain.elevation, cells, width),
    brightness: cells === null ? previous.brightness : shaded(previous.brightness, terrain, grounds, cells),
    ...(terrain.tints !== undefined &&
      previous.tints !== undefined && { tints: patched(previous.tints, terrain.tints, cells, width) }),
    continents,
    roughness,
    fishSwarms: terrain.fish,
    ...roads,
    lattice,
  };
  return { map, nodes: union(union(latticeBox, roughBox), blocksOf(cells)) };
}

/** A ground lattice laid again over the cells of a change. */
export interface RelaidLattice {
  readonly lattice: GroundLattice;
  /** Every node whose kind or edges may differ from the lattice before. */
  readonly nodes: NodeBox;
  /** Whether a node took another kind, which the continents follow. */
  readonly kindsChanged: boolean;
}

/**
 * `previous`, the lattice of a `width x height`-cell map's ground, laid again for `ground`, which
 * differs from the ground it was laid of only in the cells of `cells`: equal to `groundLatticeOf` of
 * the whole ground, at a cost that follows the box but for copying the lattice.
 */
export function relaidGroundLattice(
  previous: GroundLattice,
  width: number,
  height: number,
  ground: GroundLanes,
  grounds: GroundTable,
  cells: TerrainCellBox,
): RelaidLattice {
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const nodeHeight = height * HALF_CELLS_PER_CELL;
  // A node's edges also read the kinds of the nodes beside it.
  const box = growNodes(
    touchedNodes(clampCells(cells, width, height), nodeWidth, nodeHeight),
    1,
    nodeWidth,
    nodeHeight,
  );
  const kindsOf = patternGrounds(ground, grounds).map(({ kind }) => kind);
  // An index past the dictionary walks as land, as `groundLatticeOf` reads it.
  const triangleKinds = (lane: ArrayLike<number>): Uint8Array => {
    const out = new Uint8Array(lane.length);
    for (let i = 0; i < lane.length; i++) out[i] = kindsOf[lane[i] ?? 0] ?? GROUND_LAND;
    return out;
  };
  const lattice = { kinds: previous.kinds.slice(), edges: previous.edges.slice() };
  writeGroundLatticeBox(
    lattice,
    width,
    height,
    triangleKinds(ground.a) as ArrayLike<GroundKind>,
    triangleKinds(ground.b) as ArrayLike<GroundKind>,
    box,
  );
  return { lattice, nodes: box, kindsChanged: anyDiffers(previous.kinds, lattice.kinds, box, nodeWidth) };
}

/** `lane` with the cells of `box` taken from `from`, in a lane of `from`'s kind; `lane` itself without a
 *  box. */
function patched(
  lane: ArrayLike<number>,
  from: Uint8Array | Uint16Array | Uint32Array,
  box: TerrainCellBox | null,
  width: number,
): ArrayLike<number> {
  if (box === null) return lane;
  const out = from.slice();
  out.set(lane);
  for (let row = box.minRow; row <= box.maxRow; row++) {
    for (let cell = row * width + box.minCol; cell <= row * width + box.maxCol; cell++)
      out[cell] = from[cell] ?? 0;
  }
  return out;
}

/** `brightness` with the cells whose shade the cells of `box` reach shaded again, the terrain's shade
 *  exceptions written over them. */
function shaded(
  brightness: ArrayLike<number>,
  terrain: ReloweredSource,
  grounds: GroundTable,
  box: TerrainCellBox,
): Uint8Array {
  const { width, height } = terrain;
  const reach = clampCells(
    {
      minCol: box.minCol - SHADE_REACH.west,
      maxCol: box.maxCol + SHADE_REACH.east,
      minRow: box.minRow - SHADE_REACH.north,
      maxRow: box.maxRow + SHADE_REACH.south,
    },
    width,
    height,
  );
  const shadeAt = shadeRule(terrain, grounds);
  const out = new Uint8Array(brightness.length);
  out.set(brightness);
  for (let row = reach.minRow; row <= reach.maxRow; row++) {
    for (let column = reach.minCol; column <= reach.maxCol; column++)
      out[row * width + column] = shadeAt(column, row);
  }
  const { cells, values } = terrain.shade;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i] ?? 0;
    const column = cell % width;
    const row = (cell - column) / width;
    if (column >= reach.minCol && column <= reach.maxCol && row >= reach.minRow && row <= reach.maxRow)
      out[cell] = values[i] ?? 0;
  }
  return out;
}

/** The nodes the triangles of the cells of `box` touch. */
function touchedNodes(box: TerrainCellBox, nodeWidth: number, nodeHeight: number): NodeBox {
  return clampNodes(
    {
      minHx: box.minCol * HALF_CELLS_PER_CELL - TRIANGLE_NODE_SPAN.west,
      // An odd row's centre node sits one node east.
      maxHx: box.maxCol * HALF_CELLS_PER_CELL + 1 + TRIANGLE_NODE_SPAN.east,
      minHy: box.minRow * HALF_CELLS_PER_CELL,
      maxHy: box.maxRow * HALF_CELLS_PER_CELL + TRIANGLE_NODE_SPAN.south,
    },
    nodeWidth,
    nodeHeight,
  );
}

/** The 2 x 2 node blocks of the cells of `box`, as a cell-resolution lane is laid on the nodes. */
function blocksOf(box: TerrainCellBox | null): NodeBox | null {
  if (box === null) return null;
  return {
    minHx: box.minCol * HALF_CELLS_PER_CELL,
    maxHx: box.maxCol * HALF_CELLS_PER_CELL + HALF_CELLS_PER_CELL - 1,
    minHy: box.minRow * HALF_CELLS_PER_CELL,
    maxHy: box.maxRow * HALF_CELLS_PER_CELL + HALF_CELLS_PER_CELL - 1,
  };
}

/** The box of the nodes a continent holds in one of `before` and `after` and not in the other: the
 *  roughness reads only whether one does. */
function reachChanged(
  before: ArrayLike<number>,
  after: ArrayLike<number>,
  nodeWidth: number,
): NodeBox | null {
  let box: NodeBox | null = null;
  for (let node = 0; node < after.length; node++) {
    if ((before[node] === NO_CONTINENT) === (after[node] === NO_CONTINENT)) continue;
    const hx = node % nodeWidth;
    const hy = (node - hx) / nodeWidth;
    box = union(box, { minHx: hx, maxHx: hx, minHy: hy, maxHy: hy });
  }
  return box;
}

function anyDiffers(a: ArrayLike<number>, b: ArrayLike<number>, box: NodeBox, nodeWidth: number): boolean {
  for (let hy = box.minHy; hy <= box.maxHy; hy++) {
    for (let node = hy * nodeWidth + box.minHx; node <= hy * nodeWidth + box.maxHx; node++) {
      if (a[node] !== b[node]) return true;
    }
  }
  return false;
}

function union(a: NodeBox | null, b: NodeBox | null): NodeBox | null {
  if (a === null) return b;
  if (b === null) return a;
  return {
    minHx: Math.min(a.minHx, b.minHx),
    maxHx: Math.max(a.maxHx, b.maxHx),
    minHy: Math.min(a.minHy, b.minHy),
    maxHy: Math.max(a.maxHy, b.maxHy),
  };
}

function growNodes(box: NodeBox, nodes: number, nodeWidth: number, nodeHeight: number): NodeBox {
  return clampNodes(
    {
      minHx: box.minHx - nodes,
      maxHx: box.maxHx + nodes,
      minHy: box.minHy - nodes,
      maxHy: box.maxHy + nodes,
    },
    nodeWidth,
    nodeHeight,
  );
}

function clampNodes(box: NodeBox, nodeWidth: number, nodeHeight: number): NodeBox {
  return {
    minHx: Math.max(0, box.minHx),
    maxHx: Math.min(nodeWidth - 1, box.maxHx),
    minHy: Math.max(0, box.minHy),
    maxHy: Math.min(nodeHeight - 1, box.maxHy),
  };
}

function clampCells(box: TerrainCellBox, width: number, height: number): TerrainCellBox {
  return {
    minCol: Math.max(0, box.minCol),
    maxCol: Math.min(width - 1, box.maxCol),
    minRow: Math.max(0, box.minRow),
    maxRow: Math.min(height - 1, box.maxRow),
  };
}
