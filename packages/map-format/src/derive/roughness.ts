import {
  HALF_CELLS_PER_CELL,
  type NodeBox,
  ROAD_RESISTANCE,
  TRIANGLE_A_NODES,
  TRIANGLE_B_NODES,
  TRIANGLE_NODE_SPAN,
} from '@open-northland/data';
import { continentLabels, MIN_CONTINENT_NODES, NO_CONTINENT } from './continents.js';
import {
  type GroundLanes,
  type GroundTable,
  groundLatticeOf,
  groundWindow,
  patternGrounds,
  TRIANGLE_REACH_NODES,
} from './ground.js';

/** The roughness of a node no continent holds: void, and land or water too small to be a continent. */
const UNREACHED_ROUGHNESS = 0;
/**
 * The cells on each side of a node's cell that decide its roughness: whether a continent holds the
 * node shows within {@link MIN_CONTINENT_NODES} nodes of it, the kinds of those nodes and of the ones
 * beside them come from the triangles touching them, and an odd row sits half a cell east.
 */
const ROUGHNESS_REACH_CELLS = Math.ceil(
  (MIN_CONTINENT_NODES + 2 * TRIANGLE_REACH_NODES + 1) / HALF_CELLS_PER_CELL,
);

/** Each triangle's nodes as flat `dx, dy` pairs, read once per triangle of the map. */
const A_NODE_OFFSETS = Int8Array.from(TRIANGLE_A_NODES.flat());
const B_NODE_OFFSETS = Int8Array.from(TRIANGLE_B_NODES.flat());
const NODE_STRIDE = 2;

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
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  const whole = { minHx: 0, maxHx: nodeWidth - 1, minHy: 0, maxHy: nodeHeight - 1 };
  return roughnessOfBox(terrain, table, kinds, continents, whole);
}

/**
 * The roughness {@link roughnessLane} gives the nodes of `box`, row-major over the box, read off the
 * map's whole lanes of node kinds and continents: the triangles of the cells that touch the box and
 * the road nodes inside it.
 */
export function roughnessOfBox(
  terrain: RoughnessSource,
  table: GroundTable,
  kinds: ArrayLike<number>,
  continents: ArrayLike<number>,
  box: NodeBox,
): Uint8Array {
  const { width, height, ground } = terrain;
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const { minHx, maxHx, minHy, maxHy } = box;
  const columns = maxHx - minHx + 1;
  const grounds = patternGrounds(ground, table);
  const sums = new Uint32Array(columns * (maxHy - minHy + 1));
  const counts = new Uint8Array(sums.length);
  const touch = (pattern: number, hx: number, hy: number, offsets: Int8Array): void => {
    const triangle = grounds[pattern];
    if (triangle === undefined) return;
    for (let n = 0; n < offsets.length; n += NODE_STRIDE) {
      const x = hx + (offsets[n] ?? 0);
      const y = hy + (offsets[n + 1] ?? 0);
      if (x < minHx || y < minHy || x > maxHx || y > maxHy) continue;
      if (kinds[y * nodeWidth + x] !== triangle.kind) continue;
      const at = (y - minHy) * columns + (x - minHx);
      sums[at] = (sums[at] ?? 0) + triangle.resistance;
      counts[at] = (counts[at] ?? 0) + 1;
    }
  };
  // The cells whose triangles reach a node of the box; an odd row sits a node east.
  const firstRow = Math.max(0, Math.floor((minHy - TRIANGLE_NODE_SPAN.south) / HALF_CELLS_PER_CELL));
  const lastRow = Math.min(height - 1, Math.floor(maxHy / HALF_CELLS_PER_CELL));
  const firstColumn = Math.max(0, Math.floor((minHx - TRIANGLE_NODE_SPAN.east - 1) / HALF_CELLS_PER_CELL));
  const lastColumn = Math.min(width - 1, Math.floor((maxHx + TRIANGLE_NODE_SPAN.west) / HALF_CELLS_PER_CELL));
  for (let row = firstRow; row <= lastRow; row++) {
    for (let column = firstColumn; column <= lastColumn; column++) {
      const cell = row * width + column;
      const hx = HALF_CELLS_PER_CELL * column + (row & 1);
      const hy = HALF_CELLS_PER_CELL * row;
      touch(ground.a[cell] ?? 0, hx, hy, A_NODE_OFFSETS);
      touch(ground.b[cell] ?? 0, hx, hy, B_NODE_OFFSETS);
    }
  }
  const out = new Uint8Array(sums.length);
  for (let hy = minHy; hy <= maxHy; hy++) {
    for (let hx = minHx; hx <= maxHx; hx++) {
      const at = (hy - minHy) * columns + (hx - minHx);
      // A node of a continent is land or water, so a triangle of its kind touches it: `count` > 0.
      out[at] =
        continents[hy * nodeWidth + hx] === NO_CONTINENT
          ? UNREACHED_ROUGHNESS
          : Math.floor((sums[at] ?? 0) / (counts[at] ?? 0));
    }
  }
  const roads = terrain.roads.nodes;
  for (let i = 0; i < roads.length; i++) {
    const node = roads[i] ?? 0;
    const hx = node % nodeWidth;
    const hy = (node - hx) / nodeWidth;
    if (hx < minHx || hx > maxHx || hy < minHy || hy > maxHy) continue;
    if (continents[node] !== NO_CONTINENT) out[(hy - minHy) * columns + (hx - minHx)] = ROAD_RESISTANCE;
  }
  return out;
}

/**
 * The roughness {@link roughnessLane} gives the nodes of `box`, row-major over the box, without the
 * lanes of the whole map: the rule run over the cells within {@link ROUGHNESS_REACH_CELLS} of the
 * box's cells, which hold everything that decides its nodes. `terrain.roads` need hold only the road
 * nodes inside the box.
 */
export function roughnessInBox(terrain: RoughnessSource, table: GroundTable, box: NodeBox): Uint8Array {
  const around = groundWindow(terrain, box, ROUGHNESS_REACH_CELLS);
  const { width, height, local } = around;
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  const mapNodeWidth = terrain.width * HALF_CELLS_PER_CELL;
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
