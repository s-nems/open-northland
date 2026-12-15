/**
 * Navigation, pathfinding, and placement operate on the original's `2W x 2H` logic lattice. Source
 * basis: the decoded map object lanes `lmlt`, `emla`, `lmlv`, `map.cif` StaticObjects placements, and
 * `LogicWalkBlockArea`/`LogicBuildBlockArea` footprint offsets all address `2W x 2H`; the half-cell
 * anchoring is the best-aligned reading of the `lmlt` blocking lane, measured in docs/formats/MAPDAT.md.
 *
 * Node `(hx, hy)` sits at world `(hx/2 column, hy/2 row)`, a quarter column further east on an odd row, a
 * 34 px by 19 px pitch under the measured 68x38 px projection, and cell `(c, r)` is node
 * `(2c + (r&1), 2r)`; the six edges per node follow the original's row parity (`edges.ts`).
 */
import {
  GROUND_WATER,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
  type NodeBox,
  oppositeHexEdge,
} from '@open-northland/data';
import { type LandscapeProps, UNKNOWN_LANDSCAPE_PROPS } from './landscape-props.js';
import type { NodeId } from './node-id.js';

/** The per-node flag bits a node's {@link LandscapeProps} resolve to, as {@link TerrainLattice.flagLane}
 *  holds them. */
export const TERRAIN_FLAG = { walkable: 1, buildable: 2, plantable: 4 } as const;
const WALKABLE = TERRAIN_FLAG.walkable;
const BUILDABLE = TERRAIN_FLAG.buildable;
const PLANTABLE = TERRAIN_FLAG.plantable;

/** The bit {@link TerrainLattice.enterLane} sets on a node a mover of its traversal may stand on. */
export const ENTER_BIT = WALKABLE;

function flagsOf(p: LandscapeProps): number {
  return (p.walkable ? WALKABLE : 0) | (p.buildable ? BUILDABLE : 0) | (p.plantable ? PLANTABLE : 0);
}

/**
 * The ground a mover crosses: settlers, carts and catapults walk the land, ships sail the water. One
 * graph serves both, the original's single navigation map whose continents come in a land and a water
 * kind (docs/formats/VEHICLES.md "Movement"); the class picks which nodes an edge may enter.
 */
export type Traversal = 'land' | 'water';

const EVEN_ROW = 0;
const ODD_ROW = 1;
const HEX_EDGES = Array.from({ length: HEX_EDGE_COUNT }, (_, edge) => edge);
/** Per edge direction: its column step from an even and from an odd row, its row step and the bit of
 *  the edge leading back. */
const EDGE_DX_EVEN = Int8Array.from(HEX_EDGES, (edge) => hexEdgeNeighbourX(0, EVEN_ROW, edge));
const EDGE_DX_ODD = Int8Array.from(HEX_EDGES, (edge) => hexEdgeNeighbourX(0, ODD_ROW, edge));
const EDGE_DY = Int8Array.from(HEX_EDGES, (edge) => hexEdgeNeighbourY(0, edge));
const BACK_BITS = Uint8Array.from(HEX_EDGES, (edge) => 1 << oppositeHexEdge(edge));

/** Throws unless every open edge of the nodes of `box` in the `width x height` lane leads to a node
 *  that opens it back. */
function assertSymmetricEdges(width: number, height: number, edges: Uint8Array, box: NodeBox): void {
  const offsetsOf = (dxs: Int8Array) => Int32Array.from(dxs, (dx, edge) => (EDGE_DY[edge] ?? 0) * width + dx);
  const evenOffsets = offsetsOf(EDGE_DX_EVEN);
  const oddOffsets = offsetsOf(EDGE_DX_ODD);
  for (let y = box.minHy; y <= box.maxHy; y++) {
    const even = (y & 1) === 0;
    const dxs = even ? EDGE_DX_EVEN : EDGE_DX_ODD;
    const offsets = even ? evenOffsets : oddOffsets;
    // Every neighbour of a node off the map's border lies on the map.
    const innerRow = y > 0 && y < height - 1;
    for (let x = box.minHx; x <= box.maxHx; x++) {
      const node = y * width + x;
      const mask = edges[node] ?? 0;
      if (mask === 0) continue;
      const inner = innerRow && x > 0 && x < width - 1;
      if (inner) {
        // Each neighbour's bit back on the edge it answers, read without a branch per edge.
        let backs = 0;
        for (let edge = 0; edge < HEX_EDGE_COUNT; edge++)
          backs |=
            (((edges[node + (offsets[edge] ?? 0)] ?? 0) & (BACK_BITS[edge] ?? 0)) !== 0 ? 1 : 0) << edge;
        if ((mask & ~backs) === 0) continue;
      }
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        if ((mask & (1 << edge)) === 0) continue;
        const nx = x + (dxs[edge] ?? 0);
        const ny = y + (EDGE_DY[edge] ?? 0);
        const back =
          inner || (nx >= 0 && ny >= 0 && nx < width && ny < height)
            ? (edges[node + (offsets[edge] ?? 0)] ?? 0)
            : 0;
        if ((back & (BACK_BITS[edge] ?? 0)) === 0) {
          throw new Error(`ground edge ${edge} of node (${x}, ${y}) is open from one side only`);
        }
      }
    }
  }
}

// The throws below sit outside their callers: a message built in line makes a one-read accessor too
// large for the optimizer to inline for free.
function throwOutOfBounds(x: number, y: number, width: number, height: number): never {
  throw new Error(`node (${x}, ${y}) out of bounds (${width}x${height})`);
}

function throwOutOfRange(node: number, nodeCount: number): never {
  throw new Error(`node id ${node} out of range (0..${nodeCount - 1})`);
}

/** `box` grown by `nodes` on every side, clamped to a `width x height` lattice. */
export function grownNodeBox(box: NodeBox, nodes: number, width: number, height: number): NodeBox {
  return {
    minHx: Math.max(0, box.minHx - nodes),
    maxHx: Math.min(width - 1, box.maxHx + nodes),
    minHy: Math.max(0, box.minHy - nodes),
    maxHy: Math.min(height - 1, box.maxHy + nodes),
  };
}

/** `previous` with the nodes of `box` taken from `source`, both row-major over a `width`-node lattice. */
export function patchedLane<Lane extends Uint8Array | Int32Array>(
  previous: Lane,
  source: ArrayLike<number>,
  box: NodeBox | null,
  width: number,
): Lane {
  const out = previous.slice() as Lane;
  if (box === null) return out;
  for (let y = box.minHy; y <= box.maxHy; y++) {
    for (let node = y * width + box.minHx; node <= y * width + box.maxHx; node++)
      out[node] = source[node] ?? 0;
  }
  return out;
}

/** The lattice a new one is made from: one of a map that differs from the new one's only on the nodes
 *  of `changed`, and of the same landscape types. */
export interface LatticeBasis<Lattice> {
  readonly lattice: Lattice;
  readonly changed: NodeBox | null;
}

export abstract class TerrainLattice {
  readonly width: number;
  readonly height: number;
  /** Row-major landscape typeId per node (length === width*height). */
  private readonly typeIds: Int32Array;
  /** Each node's resolved props, row-major like {@link typeIds}, so the step test reads a slot instead
   *  of looking the node's type up. The terrain is immutable; live walk blocks are an overlay. */
  private readonly flags: Uint8Array;
  /** Each node's open `HEX_EDGE` bits (`@open-northland/data`), the original's `lmtw` lane; absent, any
   *  two neighbouring nodes a mover may stand on are joined. An edge is open from both its nodes or from
   *  neither, which the route search's goal-side half and the component labels rely on. */
  protected readonly groundEdges: Uint8Array | undefined;
  /** Each node's `GroundKind`, the original's continent type; absent, every unwalkable node reads as
   *  water. */
  readonly groundKinds: Uint8Array | undefined;
  /** Nodes where a road or palisade may not be placed, 1 there; absent, every walkable node takes
   *  both. */
  private readonly noRoadsOrWalls: Uint8Array | undefined;
  /** {@link isWater} per node as {@link ENTER_BIT}, built on the first ask. */
  private waterLane: Uint8Array | undefined;
  protected readonly props: ReadonlyMap<number, LandscapeProps>;

  constructor(
    width: number,
    height: number,
    typeIds: Int32Array,
    props: ReadonlyMap<number, LandscapeProps>,
    groundKinds?: readonly number[],
    groundEdges?: ArrayLike<number>,
    noRoadsOrWalls?: ArrayLike<number>,
    basis?: LatticeBasis<TerrainLattice>,
  ) {
    if (width <= 0 || height <= 0) throw new Error(`terrain dimensions must be positive: ${width}x${height}`);
    if (typeIds.length !== width * height) {
      throw new Error(
        `terrain grid has ${typeIds.length} nodes, expected ${width * height} (${width}x${height})`,
      );
    }
    if (groundKinds !== undefined && groundKinds.length !== width * height) {
      throw new Error(`ground kind lane has ${groundKinds.length} nodes, expected ${width * height}`);
    }
    const before = basis?.lattice;
    const changed = basis?.changed ?? null;
    this.groundKinds =
      groundKinds === undefined
        ? undefined
        : before?.groundKinds !== undefined
          ? patchedLane(before.groundKinds, groundKinds, changed, width)
          : Uint8Array.from(groundKinds);
    if (groundEdges !== undefined && groundEdges.length !== width * height) {
      throw new Error(`ground edge lane has ${groundEdges.length} nodes, expected ${width * height}`);
    }
    this.groundEdges = groundEdges === undefined ? undefined : Uint8Array.from(groundEdges);
    if (this.groundEdges !== undefined) {
      // The basis held its edges symmetric, so only an edge with a node in the changed box can break.
      const checked =
        before?.groundEdges === undefined
          ? { minHx: 0, maxHx: width - 1, minHy: 0, maxHy: height - 1 }
          : changed === null
            ? null
            : grownNodeBox(changed, 1, width, height);
      if (checked !== null) assertSymmetricEdges(width, height, this.groundEdges, checked);
    }
    if (noRoadsOrWalls !== undefined && noRoadsOrWalls.length !== width * height) {
      throw new Error(
        `road and wall block lane has ${noRoadsOrWalls.length} nodes, expected ${width * height}`,
      );
    }
    this.noRoadsOrWalls = noRoadsOrWalls === undefined ? undefined : Uint8Array.from(noRoadsOrWalls);
    this.width = width;
    this.height = height;
    this.typeIds = typeIds;
    this.props = props;
    // A map holds a few hundred types over its million nodes: each type's flags are resolved once.
    const flagsOfType = new Map<number, number>();
    const flagsAt = (node: number): number => {
      const typeId = typeIds[node] ?? 0;
      let typeFlags = flagsOfType.get(typeId);
      if (typeFlags === undefined) {
        typeFlags = flagsOf(props.get(typeId) ?? UNKNOWN_LANDSCAPE_PROPS);
        flagsOfType.set(typeId, typeFlags);
      }
      return typeFlags;
    };
    if (before === undefined) {
      const flags = new Uint8Array(typeIds.length);
      for (let node = 0; node < typeIds.length; node++) flags[node] = flagsAt(node);
      this.flags = flags;
    } else {
      const flags = before.flags.slice();
      if (changed !== null) {
        for (let y = changed.minHy; y <= changed.maxHy; y++) {
          for (let node = y * width + changed.minHx; node <= y * width + changed.maxHx; node++)
            flags[node] = flagsAt(node);
        }
        if (before.waterLane !== undefined) {
          this.waterLane = before.waterLane.slice();
          for (let y = changed.minHy; y <= changed.maxHy; y++) {
            for (let node = y * width + changed.minHx; node <= y * width + changed.maxHx; node++)
              this.waterLane[node] = this.isWaterOf(flags, node) ? ENTER_BIT : 0;
          }
        }
      } else if (before.waterLane !== undefined) this.waterLane = before.waterLane;
      this.flags = flags;
    }
  }

  /** {@link isWater} of `node` under the node flags `flags`. */
  private isWaterOf(flags: Uint8Array, node: number): boolean {
    return (
      ((flags[node] ?? 0) & WALKABLE) === 0 && (this.groundKinds?.[node] ?? GROUND_WATER) === GROUND_WATER
    );
  }

  /** Whether {@link traversable} gives every node of `box` what it gives it on `other`. */
  protected sameTraversal(other: TerrainLattice, box: NodeBox): boolean {
    for (let y = box.minHy; y <= box.maxHy; y++) {
      for (let node = y * this.width + box.minHx; node <= y * this.width + box.maxHx; node++) {
        const walkable = ((this.flags[node] ?? 0) & WALKABLE) !== 0;
        if (walkable !== (((other.flags[node] ?? 0) & WALKABLE) !== 0)) return false;
        if (this.isWaterOf(this.flags, node) !== other.isWaterOf(other.flags, node)) return false;
      }
    }
    return true;
  }

  get nodeCount(): number {
    return this.width * this.height;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** The row-major node id for coordinates the caller has already bounds- or clamp-checked. */
  protected idAt(x: number, y: number): NodeId {
    return (y * this.width + x) as NodeId;
  }

  /** The node id at (x, y). Throws if out of bounds - an out-of-range lookup is a programmer error. */
  nodeAt(x: number, y: number): NodeId {
    if (!this.inBounds(x, y)) throwOutOfBounds(x, y, this.width, this.height);
    return this.idAt(x, y);
  }

  xOf(node: NodeId): number {
    // `| 0` pins the integer remainder: an id that arrives as a double would take the float one.
    return (node | 0) % this.width;
  }

  yOf(node: NodeId): number {
    return Math.floor(node / this.width);
  }

  /** A per-node hot path uses {@link xOf} and {@link yOf} instead, avoiding the object. */
  coordsOf(node: NodeId): { x: number; y: number } {
    return { x: this.xOf(node), y: this.yOf(node) };
  }

  /**
   * The node at integer half-cell coordinates, clamped into the grid. Unlike {@link nodeAt} this never
   * throws, so a border-seam transient clamps to the nearest border node rather than crashing a tick.
   */
  nodeAtClamped(x: number, y: number): NodeId {
    return this.idAt(this.clampX(x), this.clampY(y));
  }

  /** {@link nodeAtClamped}'s column, for a caller that wants the coordinates rather than the id. */
  clampX(x: number): number {
    return x < 0 ? 0 : x >= this.width ? this.width - 1 : x;
  }

  /** {@link nodeAtClamped}'s row. */
  clampY(y: number): number {
    return y < 0 ? 0 : y >= this.height ? this.height - 1 : y;
  }

  /** A per-node value from one of the row-major arrays, throwing on an id outside the grid. */
  protected checkedSlot(arr: Int32Array | Uint8Array, node: NodeId): number {
    const v = arr[node];
    if (v === undefined) return throwOutOfRange(node, this.nodeCount);
    return v;
  }

  /** The node's flag bits, throwing on an id outside the grid. An accessor of its own keeps the tests
   *  that read it small enough for the optimizer to inline for free. */
  private flagsAt(node: NodeId): number {
    const v = this.flags[node];
    if (v === undefined) return throwOutOfRange(node, this.nodeCount);
    return v;
  }

  /** The landscape typeId tagged on a node. Throws on an id outside the grid. */
  typeAt(node: NodeId): number {
    return this.checkedSlot(this.typeIds, node);
  }

  /** True if a unit may stand on / walk through this node. */
  isWalkable(node: NodeId): boolean {
    return (this.flagsAt(node) & WALKABLE) !== 0;
  }

  /** Open water: ground no unit walks whose kind is water, so a rock face or a tree trunk on land
   *  stays land. A ship sails where this holds. */
  isWater(node: NodeId): boolean {
    return !this.isWalkable(node) && (this.groundKinds?.[node] ?? GROUND_WATER) === GROUND_WATER;
  }

  /** Whether a mover of `traversal` may stand on this node: {@link isWalkable} on land, {@link isWater}
   *  at sea. */
  traversable(node: NodeId, traversal: Traversal): boolean {
    return traversal === 'land' ? this.isWalkable(node) : this.isWater(node);
  }

  /** Whether a building's reserved zone may cover this node. Placement only; navigation reads
   *  {@link isWalkable}. */
  isBuildable(node: NodeId): boolean {
    return (this.flagsAt(node) & BUILDABLE) !== 0;
  }

  /** Whether a road, palisade or signpost may be placed on this node. Placement only; navigation reads
   *  {@link isWalkable}. A bridge deck walks, but it already carries its own crossing. */
  allowsRoadOrWall(node: NodeId): boolean {
    return this.noRoadsOrWalls?.[node] !== 1;
  }

  /** Whether crops may be sown on this node. Farming only. */
  isPlantable(node: NodeId): boolean {
    return (this.flagsAt(node) & PLANTABLE) !== 0;
  }

  /** Each node's {@link TERRAIN_FLAG} bits, row-major: {@link isWalkable}, {@link isBuildable} and
   *  {@link isPlantable} for a scan of the whole map. Read only. */
  flagLane(): Uint8Array {
    return this.flags;
  }

  /** {@link ENTER_BIT} on each node where {@link isWater} holds, row-major. Read only. */
  waterNodeLane(): Uint8Array {
    return this.enterLane('water');
  }

  /** A per-node lane holding {@link ENTER_BIT} exactly where {@link traversable} holds for `traversal`,
   *  the step test's hot read. */
  protected enterLane(traversal: Traversal): Uint8Array {
    if (traversal === 'land') return this.flags;
    if (this.waterLane !== undefined) return this.waterLane;
    const lane = new Uint8Array(this.nodeCount);
    for (let node = 0; node < lane.length; node++) if (this.isWater(node as NodeId)) lane[node] = ENTER_BIT;
    this.waterLane = lane;
    return lane;
  }
}
