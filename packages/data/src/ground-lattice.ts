/**
 * The original's ground rule on the `2W x 2H` lattice, from each cell's two triangle kinds alone: a
 * node's kind and the six edges it may be left by. Replayed against the stored `lmtw` lane it is
 * byte-identical on every decodable owned map (docs/formats/MAPDAT.md, "Verified `lmtw` derivation").
 */

/** A triangle's or node's ground, ordered so the larger value wins a node: land over void over water. */
export const GROUND_WATER = 0;
export const GROUND_VOID = 1;
export const GROUND_LAND = 2;
export type GroundKind = typeof GROUND_WATER | typeof GROUND_VOID | typeof GROUND_LAND;

/** The original's edge directions, its walk directions' first six; bit `d` of a node's edge mask is
 *  the edge in direction `d`. Rows alternate parity: odd rows sit half a node to +x. */
export const HEX_EDGE = {
  EAST: 0,
  SOUTH_EAST: 1,
  SOUTH_WEST: 2,
  WEST: 3,
  NORTH_WEST: 4,
  NORTH_EAST: 5,
} as const;
/** The number of {@link HEX_EDGE} directions; the first half point down the lattice or east. */
export const HEX_EDGE_COUNT = 6;
const FORWARD_EDGES = HEX_EDGE_COUNT / 2;

/** One lattice edge inside a triangle: its first node relative to the cell's centre node, and the
 *  forward {@link HEX_EDGE} to the second. The centre node always sits on an even row. */
type TriangleEdge = readonly [dx: number, dy: number, edge: number];

/** The six nodes each triangle touches, relative to its cell's centre node: three corners and three
 *  edge midpoints (`packages/render/src/data/terrain/tessellation.ts` owns the mesh). */
export const TRIANGLE_A_NODES: readonly (readonly [dx: number, dy: number])[] = [
  [0, 0],
  [1, 2],
  [-1, 2],
  [0, 1],
  [-1, 1],
  [0, 2],
];
export const TRIANGLE_B_NODES: readonly (readonly [dx: number, dy: number])[] = [
  [0, 0],
  [2, 0],
  [1, 2],
  [1, 0],
  [0, 1],
  [1, 1],
];
/**
 * How far the nodes of a cell's two triangles lie from the cell's centre node: columns west and east
 * of it and rows below it.
 */
export const TRIANGLE_NODE_SPAN = (() => {
  const nodes = [...TRIANGLE_A_NODES, ...TRIANGLE_B_NODES];
  return {
    west: -Math.min(...nodes.map(([dx]) => dx)),
    east: Math.max(...nodes.map(([dx]) => dx)),
    south: Math.max(...nodes.map(([, dy]) => dy)),
  };
})();

/** A node of the half-cell lattice. */
export interface MapNode {
  readonly hx: number;
  readonly hy: number;
}

/** An inclusive box of half-cell nodes. */
export interface NodeBox {
  readonly minHx: number;
  readonly maxHx: number;
  readonly minHy: number;
  readonly maxHy: number;
}

/** The nine lattice edges joining a triangle's six nodes: its three sides halved and the three inside. */
const TRIANGLE_A_EDGES: readonly TriangleEdge[] = [
  [0, 0, HEX_EDGE.SOUTH_EAST],
  [0, 0, HEX_EDGE.SOUTH_WEST],
  [0, 1, HEX_EDGE.SOUTH_EAST],
  [0, 1, HEX_EDGE.SOUTH_WEST],
  [-1, 1, HEX_EDGE.EAST],
  [-1, 1, HEX_EDGE.SOUTH_EAST],
  [-1, 1, HEX_EDGE.SOUTH_WEST],
  [-1, 2, HEX_EDGE.EAST],
  [0, 2, HEX_EDGE.EAST],
];
const TRIANGLE_B_EDGES: readonly TriangleEdge[] = [
  [0, 0, HEX_EDGE.EAST],
  [1, 0, HEX_EDGE.EAST],
  [0, 0, HEX_EDGE.SOUTH_EAST],
  [0, 1, HEX_EDGE.SOUTH_EAST],
  [1, 0, HEX_EDGE.SOUTH_WEST],
  [1, 0, HEX_EDGE.SOUTH_EAST],
  [2, 0, HEX_EDGE.SOUTH_WEST],
  [1, 1, HEX_EDGE.SOUTH_WEST],
  [0, 1, HEX_EDGE.EAST],
];

/** The map frame no edge enters: node rows from the top and bottom, and node columns from the left
 *  and right indexed by `hy % 4`. Original behavior, replayed from `lmtw`. */
const FRAME_ROWS = 4;
const FRAME_LEFT_COLUMNS = [4, 3, 5, 4] as const;
const FRAME_RIGHT_COLUMNS = [4, 5, 3, 4] as const;
const FRAME_PERIOD = FRAME_LEFT_COLUMNS.length;

/** A kind no triangle gave: an edge outside every triangle, which never opens. */
const NO_KIND = -1;

/** The bit of each {@link HEX_EDGE} in a node's edge lane. */
const EAST_BIT = 1 << HEX_EDGE.EAST;
const SOUTH_EAST_BIT = 1 << HEX_EDGE.SOUTH_EAST;
const SOUTH_WEST_BIT = 1 << HEX_EDGE.SOUTH_WEST;
const WEST_BIT = 1 << HEX_EDGE.WEST;
const NORTH_WEST_BIT = 1 << HEX_EDGE.NORTH_WEST;
const NORTH_EAST_BIT = 1 << HEX_EDGE.NORTH_EAST;

export interface GroundLattice {
  /** Each node's {@link GroundKind}, row-major over `2W x 2H`; a node no triangle touches is void. */
  readonly kinds: Uint8Array;
  /** Each node's open {@link HEX_EDGE} bits, row-major over `2W x 2H`: the original's `lmtw` lane. An
   *  edge is open from both its nodes or from neither. */
  readonly edges: Uint8Array;
}

/** The column of the node one {@link HEX_EDGE} `edge` from `(hx, hy)`; its row is `hy` for EAST and
 *  WEST, `hy + 1` for the southern edges and `hy - 1` for the northern ones. */
export function hexEdgeNeighbourX(hx: number, hy: number, edge: number): number {
  const odd = (hy & 1) !== 0;
  switch (edge) {
    case HEX_EDGE.EAST:
      return hx + 1;
    case HEX_EDGE.WEST:
      return hx - 1;
    case HEX_EDGE.SOUTH_EAST:
    case HEX_EDGE.NORTH_EAST:
      return odd ? hx + 1 : hx;
    default:
      return odd ? hx : hx - 1;
  }
}

/** The row of the node one {@link HEX_EDGE} `edge` from row `hy`. */
export function hexEdgeNeighbourY(hy: number, edge: number): number {
  if (edge === HEX_EDGE.EAST || edge === HEX_EDGE.WEST) return hy;
  return edge === HEX_EDGE.SOUTH_EAST || edge === HEX_EDGE.SOUTH_WEST ? hy + 1 : hy - 1;
}

/** The {@link HEX_EDGE} that leads back along `edge`. */
export function oppositeHexEdge(edge: number): number {
  return (edge + FORWARD_EDGES) % HEX_EDGE_COUNT;
}

function inFrame(hx: number, hy: number, nodeW: number, nodeH: number): boolean {
  if (hy < FRAME_ROWS || hy >= nodeH - FRAME_ROWS) return true;
  const phase = hy % FRAME_PERIOD;
  return hx < (FRAME_LEFT_COLUMNS[phase] ?? 0) || hx >= nodeW - (FRAME_RIGHT_COLUMNS[phase] ?? 0);
}

/** A triangle's nodes as flat `dx, dy` pairs and its edges as flat `dx, dy, edge` triples, for the
 *  per-cell paint. */
const flatOffsets = (rows: readonly (readonly number[])[]): Int8Array => Int8Array.from(rows.flat());
const A_NODE_OFFSETS = flatOffsets(TRIANGLE_A_NODES);
const B_NODE_OFFSETS = flatOffsets(TRIANGLE_B_NODES);
const A_EDGE_OFFSETS = flatOffsets(TRIANGLE_A_EDGES);
const B_EDGE_OFFSETS = flatOffsets(TRIANGLE_B_EDGES);
const NODE_STRIDE = 2;
const EDGE_STRIDE = 3;

/** Raise the kind of each node and edge of one triangle to `kind`, where it is better. */
function paintTriangle(
  nodeKinds: Int8Array,
  edgeKinds: Int8Array,
  nodeW: number,
  nodeH: number,
  hx: number,
  hy: number,
  kind: GroundKind,
  nodes: Int8Array,
  edges: Int8Array,
): void {
  for (let n = 0; n < nodes.length; n += NODE_STRIDE) {
    const x = hx + (nodes[n] ?? 0);
    const y = hy + (nodes[n + 1] ?? 0);
    if (x < 0 || y < 0 || x >= nodeW || y >= nodeH) continue;
    const i = y * nodeW + x;
    if (kind > (nodeKinds[i] ?? NO_KIND)) nodeKinds[i] = kind;
  }
  for (let n = 0; n < edges.length; n += EDGE_STRIDE) {
    const x = hx + (edges[n] ?? 0);
    const y = hy + (edges[n + 1] ?? 0);
    if (x < 0 || y < 0 || x >= nodeW || y >= nodeH) continue;
    const e = (y * nodeW + x) * FORWARD_EDGES + (edges[n + 2] ?? 0);
    if (kind > (edgeKinds[e] ?? NO_KIND)) edgeKinds[e] = kind;
  }
}

/**
 * The lattice of a `width x height`-cell map whose triangle A and B of cell `i` are `a[i]` and `b[i]`.
 * A node takes the best kind among the triangles touching it. An edge opens when both its nodes and
 * the best triangle it lies in share one kind other than void, and neither node is in the map frame.
 */
export function groundLattice(
  width: number,
  height: number,
  a: ArrayLike<GroundKind>,
  b: ArrayLike<GroundKind>,
): GroundLattice {
  const nodeW = width * 2;
  const nodeH = height * 2;
  const nodeKinds = new Int8Array(nodeW * nodeH).fill(NO_KIND);
  const edgeKinds = new Int8Array(nodeW * nodeH * FORWARD_EDGES).fill(NO_KIND);
  // A cell whose triangles' nodes all lie on the map paints through flat offsets, without bounds.
  const nodeOffsets = (nodes: Int8Array) =>
    Int32Array.from({ length: nodes.length / NODE_STRIDE }, (_, k) => {
      const at = k * NODE_STRIDE;
      return (nodes[at + 1] ?? 0) * nodeW + (nodes[at] ?? 0);
    });
  const edgeOffsets = (edges: Int8Array) =>
    Int32Array.from({ length: edges.length / EDGE_STRIDE }, (_, k) => {
      const at = k * EDGE_STRIDE;
      return ((edges[at + 1] ?? 0) * nodeW + (edges[at] ?? 0)) * FORWARD_EDGES + (edges[at + 2] ?? 0);
    });
  const aNodes = nodeOffsets(A_NODE_OFFSETS);
  const bNodes = nodeOffsets(B_NODE_OFFSETS);
  const aEdges = edgeOffsets(A_EDGE_OFFSETS);
  const bEdges = edgeOffsets(B_EDGE_OFFSETS);
  const paintInner = (base: number, kind: GroundKind, nodes: Int32Array, edges: Int32Array) => {
    for (let n = 0; n < nodes.length; n++) {
      const i = base + (nodes[n] ?? 0);
      if (kind > (nodeKinds[i] ?? NO_KIND)) nodeKinds[i] = kind;
    }
    const edgeBase = base * FORWARD_EDGES;
    for (let n = 0; n < edges.length; n++) {
      const e = edgeBase + (edges[n] ?? 0);
      if (kind > (edgeKinds[e] ?? NO_KIND)) edgeKinds[e] = kind;
    }
  };
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const cell = row * width + col;
      const hx = 2 * col + (row & 1);
      const hy = 2 * row;
      const kindA = a[cell] ?? GROUND_VOID;
      const kindB = b[cell] ?? GROUND_VOID;
      if (
        hx >= TRIANGLE_NODE_SPAN.west &&
        hx + TRIANGLE_NODE_SPAN.east < nodeW &&
        hy + TRIANGLE_NODE_SPAN.south < nodeH
      ) {
        const base = hy * nodeW + hx;
        paintInner(base, kindA, aNodes, aEdges);
        paintInner(base, kindB, bNodes, bEdges);
        continue;
      }
      paintTriangle(nodeKinds, edgeKinds, nodeW, nodeH, hx, hy, kindA, A_NODE_OFFSETS, A_EDGE_OFFSETS);
      paintTriangle(nodeKinds, edgeKinds, nodeW, nodeH, hx, hy, kindB, B_NODE_OFFSETS, B_EDGE_OFFSETS);
    }
  }
  const kinds = new Uint8Array(nodeKinds.length);
  for (let i = 0; i < nodeKinds.length; i++) {
    const kind = nodeKinds[i] ?? NO_KIND;
    kinds[i] = kind === NO_KIND ? GROUND_VOID : kind;
  }
  const edges = new Uint8Array(nodeW * nodeH);
  // Each row's nodes off the frame, `[openFrom, openTo)`, empty on the frame's rows: where an edge may end.
  const openFrom = new Int32Array(nodeH);
  const openTo = new Int32Array(nodeH);
  for (let hy = FRAME_ROWS; hy < nodeH - FRAME_ROWS; hy++) {
    const phase = hy % FRAME_PERIOD;
    openFrom[hy] = FRAME_LEFT_COLUMNS[phase] ?? 0;
    openTo[hy] = nodeW - (FRAME_RIGHT_COLUMNS[phase] ?? 0);
  }
  for (let hy = FRAME_ROWS; hy < nodeH - FRAME_ROWS; hy++) {
    const odd = (hy & 1) !== 0;
    const rowTo = openTo[hy] ?? 0;
    const belowFrom = openFrom[hy + 1] ?? 0;
    const belowTo = openTo[hy + 1] ?? 0;
    for (let hx = openFrom[hy] ?? 0; hx < rowTo; hx++) {
      const i = hy * nodeW + hx;
      const kind = kinds[i];
      if (kind === GROUND_VOID) continue;
      const base = i * FORWARD_EDGES;
      // The forward edges inline, as hexEdgeNeighbourX and hexEdgeNeighbourY step them.
      if (edgeKinds[base + HEX_EDGE.EAST] === kind && hx + 1 < rowTo && kinds[i + 1] === kind) {
        edges[i] = (edges[i] ?? 0) | EAST_BIT;
        edges[i + 1] = (edges[i + 1] ?? 0) | WEST_BIT;
      }
      const southEast = odd ? hx + 1 : hx;
      if (edgeKinds[base + HEX_EDGE.SOUTH_EAST] === kind && southEast >= belowFrom && southEast < belowTo) {
        const j = i + nodeW + (southEast - hx);
        if (kinds[j] === kind) {
          edges[i] = (edges[i] ?? 0) | SOUTH_EAST_BIT;
          edges[j] = (edges[j] ?? 0) | NORTH_WEST_BIT;
        }
      }
      const southWest = odd ? hx : hx - 1;
      if (edgeKinds[base + HEX_EDGE.SOUTH_WEST] === kind && southWest >= belowFrom && southWest < belowTo) {
        const j = i + nodeW + (southWest - hx);
        if (kinds[j] === kind) {
          edges[i] = (edges[i] ?? 0) | SOUTH_WEST_BIT;
          edges[j] = (edges[j] ?? 0) | NORTH_EAST_BIT;
        }
      }
    }
  }
  return { kinds, edges };
}

/**
 * Writes into `lattice`, the {@link groundLattice} of a `width x height`-cell map, the kinds and edges
 * that rule gives the nodes of `box` for the triangle kinds `a` and `b`: the rule run over the cells
 * whose triangles touch the box or a node beside it, which decide every node and edge of the box.
 */
export function writeGroundLatticeBox(
  lattice: GroundLattice,
  width: number,
  height: number,
  a: ArrayLike<GroundKind>,
  b: ArrayLike<GroundKind>,
  box: NodeBox,
): void {
  const nodeW = width * 2;
  const nodeH = height * 2;
  // The box and the nodes beside it, whose kinds and forward edges the box's edges read.
  const ox = Math.max(0, box.minHx - 1);
  const oy = Math.max(0, box.minHy - 1);
  const outerW = Math.min(nodeW - 1, box.maxHx + 1) - ox + 1;
  const outerH = Math.min(nodeH - 1, box.maxHy + 1) - oy + 1;
  const nodeKinds = new Int8Array(outerW * outerH).fill(NO_KIND);
  const edgeKinds = new Int8Array(outerW * outerH * FORWARD_EDGES).fill(NO_KIND);
  const firstRow = Math.max(0, Math.floor((oy - TRIANGLE_NODE_SPAN.south) / 2));
  const lastRow = Math.min(height - 1, Math.floor((oy + outerH - 1) / 2));
  const firstColumn = Math.max(0, Math.floor((ox - TRIANGLE_NODE_SPAN.east - 1) / 2));
  const lastColumn = Math.min(width - 1, Math.floor((ox + outerW - 1 + TRIANGLE_NODE_SPAN.west) / 2));
  for (let row = firstRow; row <= lastRow; row++) {
    for (let col = firstColumn; col <= lastColumn; col++) {
      const cell = row * width + col;
      const hx = 2 * col + (row & 1) - ox;
      const hy = 2 * row - oy;
      const kindA = a[cell] ?? GROUND_VOID;
      const kindB = b[cell] ?? GROUND_VOID;
      paintTriangle(nodeKinds, edgeKinds, outerW, outerH, hx, hy, kindA, A_NODE_OFFSETS, A_EDGE_OFFSETS);
      paintTriangle(nodeKinds, edgeKinds, outerW, outerH, hx, hy, kindB, B_NODE_OFFSETS, B_EDGE_OFFSETS);
    }
  }
  const kindAt = (x: number, y: number): number => {
    const kind = nodeKinds[(y - oy) * outerW + (x - ox)] ?? NO_KIND;
    return kind === NO_KIND ? GROUND_VOID : kind;
  };
  const inBox = (x: number, y: number): boolean =>
    x >= box.minHx && x <= box.maxHx && y >= box.minHy && y <= box.maxHy;
  for (let hy = box.minHy; hy <= box.maxHy; hy++) {
    for (let hx = box.minHx; hx <= box.maxHx; hx++) {
      lattice.kinds[hy * nodeW + hx] = kindAt(hx, hy);
      lattice.edges[hy * nodeW + hx] = 0;
    }
  }
  for (let hy = oy; hy < oy + outerH; hy++) {
    for (let hx = ox; hx < ox + outerW; hx++) {
      const kind = kindAt(hx, hy);
      if (kind === GROUND_VOID || inFrame(hx, hy, nodeW, nodeH)) continue;
      const local = (hy - oy) * outerW + (hx - ox);
      for (let edge = 0; edge < FORWARD_EDGES; edge++) {
        if (edgeKinds[local * FORWARD_EDGES + edge] !== kind) continue;
        const x = hexEdgeNeighbourX(hx, hy, edge);
        const y = hexEdgeNeighbourY(hy, edge);
        const fromBox = inBox(hx, hy);
        const toBox = inBox(x, y);
        // An edge with neither node in the box leaves it as it is; one with a node in it stays in the
        // nodes beside the box.
        if (!fromBox && !toBox) continue;
        if (x < 0 || x >= nodeW || y >= nodeH || inFrame(x, y, nodeW, nodeH)) continue;
        if (kindAt(x, y) !== kind) continue;
        if (fromBox) lattice.edges[hy * nodeW + hx] = (lattice.edges[hy * nodeW + hx] ?? 0) | (1 << edge);
        if (toBox) {
          const j = y * nodeW + x;
          lattice.edges[j] = (lattice.edges[j] ?? 0) | (1 << oppositeHexEdge(edge));
        }
      }
    }
  }
}
