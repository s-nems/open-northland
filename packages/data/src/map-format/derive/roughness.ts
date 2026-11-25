import { TRIANGLE_A_NODES, TRIANGLE_B_NODES } from '../../ground-lattice.js';
import { HALF_CELLS_PER_CELL } from '../../schema/maps/terrain/file.js';
import { ROAD_RESISTANCE } from '../../schema/maps/terrain/layers.js';
import { continentLabels, MIN_CONTINENT_NODES, NO_CONTINENT } from './continents.js';
import { type GroundLanes, type GroundTable, groundLatticeOf, patternGrounds } from './ground.js';

/** The roughness of a node no continent holds: void, and land or water too small to be a continent. */
const UNREACHED_ROUGHNESS = 0;

/** A triangle touches the nodes up to this far from its cell's centre node. */
const TRIANGLE_REACH_NODES = 2;
/**
 * The cells on each side of a node's cell that decide its roughness: whether a continent holds the
 * node shows within {@link MIN_CONTINENT_NODES} nodes of it, the kinds of those nodes and of the ones
 * beside them come from the triangles touching them, and an odd row sits half a cell east.
 */
const ROUGHNESS_REACH_CELLS = Math.ceil(
  (MIN_CONTINENT_NODES + 2 * TRIANGLE_REACH_NODES + 1) / HALF_CELLS_PER_CELL,
);

/** What the roughness rule reads of a map besides its lattice. */
export interface RoughnessSource {
  readonly width: number;
  readonly height: number;
  readonly ground: GroundLanes;
  /** The road's nodes. */
  readonly roads: { readonly nodes: ArrayLike<number> };
}

/**
 * The walking roughness of every node of the `2W x 2H` lattice, whose node kinds are `kinds` and
 * continents `continents`: the floor of the mean `moveresistance` over the triangles of the node's
 * own kind that touch it, {@link ROAD_RESISTANCE} on a road node, and {@link UNREACHED_ROUGHNESS}
 * where no continent is. Observation: the rule gives 29,513,975 of the 29,515,512 nodes of the 179
 * content maps the `lmpr` value they store, and every node on 148 of them.
 */
export function roughnessLane(
  terrain: RoughnessSource,
  table: GroundTable,
  kinds: ArrayLike<number>,
  continents: ArrayLike<number>,
): Uint8Array {
  const { width, height, ground } = terrain;
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const nodeHeight = height * HALF_CELLS_PER_CELL;
  const grounds = patternGrounds(ground, table);
  const sums = new Uint32Array(nodeWidth * nodeHeight);
  const counts = new Uint8Array(nodeWidth * nodeHeight);
  const touch = (pattern: number, hx: number, hy: number, nodes: typeof TRIANGLE_A_NODES): void => {
    const triangle = grounds[pattern];
    if (triangle === undefined) return;
    for (const [dx, dy] of nodes) {
      const x = hx + dx;
      const y = hy + dy;
      if (x < 0 || y < 0 || x >= nodeWidth || y >= nodeHeight) continue;
      const node = y * nodeWidth + x;
      if (kinds[node] !== triangle.kind) continue;
      sums[node] = (sums[node] ?? 0) + triangle.resistance;
      counts[node] = (counts[node] ?? 0) + 1;
    }
  };
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const cell = row * width + column;
      const hx = HALF_CELLS_PER_CELL * column + (row & 1);
      const hy = HALF_CELLS_PER_CELL * row;
      touch(ground.a[cell] ?? 0, hx, hy, TRIANGLE_A_NODES);
      touch(ground.b[cell] ?? 0, hx, hy, TRIANGLE_B_NODES);
    }
  }
  const out = new Uint8Array(nodeWidth * nodeHeight);
  for (const [node, count] of counts.entries()) {
    // A node of a continent is land or water, so a triangle of its kind touches it: `count` > 0.
    out[node] =
      continents[node] === NO_CONTINENT ? UNREACHED_ROUGHNESS : Math.floor((sums[node] ?? 0) / count);
  }
  const roads = terrain.roads.nodes;
  for (let i = 0; i < roads.length; i++) {
    const node = roads[i] ?? 0;
    if (continents[node] !== NO_CONTINENT) out[node] = ROAD_RESISTANCE;
  }
  return out;
}

/** An inclusive box of half-cell nodes. */
export interface RoughnessBox {
  readonly minHx: number;
  readonly maxHx: number;
  readonly minHy: number;
  readonly maxHy: number;
}

/**
 * The roughness {@link roughnessLane} gives the nodes of `box`, row-major over the box, without the
 * lanes of the whole map: the rule run over the cells within {@link ROUGHNESS_REACH_CELLS} of the
 * box's cells, which hold everything that decides its nodes. `terrain.roads` need hold only the road
 * nodes inside the box.
 */
export function roughnessInBox(terrain: RoughnessSource, table: GroundTable, box: RoughnessBox): Uint8Array {
  const { ground } = terrain;
  const firstColumn = Math.max(0, Math.floor(box.minHx / HALF_CELLS_PER_CELL) - ROUGHNESS_REACH_CELLS);
  // An even first row keeps every row's half-cell shift.
  const firstRow = Math.max(0, Math.floor(box.minHy / HALF_CELLS_PER_CELL) - ROUGHNESS_REACH_CELLS) & ~1;
  const endColumn = Math.min(
    terrain.width,
    Math.floor(box.maxHx / HALF_CELLS_PER_CELL) + ROUGHNESS_REACH_CELLS + 1,
  );
  const endRow = Math.min(
    terrain.height,
    Math.floor(box.maxHy / HALF_CELLS_PER_CELL) + ROUGHNESS_REACH_CELLS + 1,
  );
  const width = endColumn - firstColumn;
  const height = endRow - firstRow;
  const a = new Uint16Array(width * height);
  const b = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    const from = (firstRow + y) * terrain.width + firstColumn;
    for (let x = 0; x < width; x++) {
      a[y * width + x] = ground.a[from + x] ?? 0;
      b[y * width + x] = ground.b[from + x] ?? 0;
    }
  }
  const around = { width, height, ground: { patterns: ground.patterns, a, b } };
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const mapNodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  /** The node `(hx, hy)` of the map among the nodes of the cells around the box. */
  const local = (hx: number, hy: number): number =>
    (hy - firstRow * HALF_CELLS_PER_CELL) * nodeWidth + (hx - firstColumn * HALF_CELLS_PER_CELL);
  const roads: number[] = [];
  for (let i = 0; i < terrain.roads.nodes.length; i++) {
    const node = terrain.roads.nodes[i] ?? 0;
    const hx = node % mapNodeWidth;
    const hy = (node - hx) / mapNodeWidth;
    if (hx >= box.minHx && hx <= box.maxHx && hy >= box.minHy && hy <= box.maxHy) roads.push(local(hx, hy));
  }
  const { kinds } = groundLatticeOf(width, height, around.ground, table);
  const continents = continentLabels(kinds, nodeWidth, height * HALF_CELLS_PER_CELL);
  const lane = roughnessLane({ ...around, roads: { nodes: roads } }, table, kinds, continents);
  const columns = box.maxHx - box.minHx + 1;
  const out = new Uint8Array(columns * (box.maxHy - box.minHy + 1));
  for (let hy = box.minHy; hy <= box.maxHy; hy++) {
    const from = local(box.minHx, hy);
    out.set(lane.subarray(from, from + columns), (hy - box.minHy) * columns);
  }
  return out;
}
