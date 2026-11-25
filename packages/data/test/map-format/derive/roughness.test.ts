import { describe, expect, it } from 'vitest';
import { continentLabels } from '../../../src/map-format/derive/continents.js';
import { groundLatticeOf, groundTable } from '../../../src/map-format/derive/ground.js';
import { roughnessInBox, roughnessLane } from '../../../src/map-format/derive/roughness.js';
import { HALF_CELLS_PER_CELL } from '../../../src/schema/maps/terrain/file.js';
import { GROUND_VIEW, groundMap, PATTERN } from '../../support/ground.js';

const SIDE = 10;
const NODE_SIDE = SIDE * HALF_CELLS_PER_CELL;
const TABLE = groundTable(GROUND_VIEW);
const node = (hx: number, hy: number) => hy * NODE_SIDE + hx;

/**
 * A 10 x 10 meadow map with a border along row 0, a mountain on cell (2, 2), a lake of 5 x 3 cells
 * from (2, 5), and a pond of the single cell (8, 2), whose one water node is its triangles' shared
 * edge (16, 5). The road covers the meadow node (12, 12) and the pond's node.
 */
function roughness() {
  const map = groundMap(SIDE, SIDE, PATTERN.meadow);
  map.paint(
    PATTERN.border,
    Array.from({ length: SIDE }, (_, column) => [column, 0] as const),
  );
  map.paint(PATTERN.mountain, [[2, 2]]);
  const lake: [number, number][] = [];
  for (let row = 5; row < 8; row++) for (let column = 2; column < 7; column++) lake.push([column, row]);
  map.paint(PATTERN.water, lake);
  map.paint(PATTERN.water, [[8, 2]]);
  const roads = { nodes: [node(12, 12), node(16, 5)] };
  const { kinds } = groundLatticeOf(SIDE, SIDE, map.ground, TABLE);
  const continents = continentLabels(kinds, NODE_SIDE, NODE_SIDE);
  return roughnessLane({ ...map, roads }, TABLE, kinds, continents);
}

describe('walking roughness', () => {
  it('floors the mean cost of the triangles of the node’s kind, gives a road 1 and no continent 0', () => {
    const lane = roughness();
    expect(
      [
        [6, 8], // meadow
        [4, 4], // the mountain's vertex: two mountain triangles of 4 and four meadow ones of 2
        [5, 4], // the mountain's top edge, shared with meadow
        [4, 5], // the edge inside the mountain cell
        [5, 10], // the lake's corner: land, so its water triangles do not count
        [8, 12], // inside the lake
        [16, 5], // the pond, a road on a node no continent holds
        [12, 12], // a road on meadow
        [6, 0], // the border
      ].map(([hx, hy]) => lane[node(hx ?? 0, hy ?? 0)]),
    ).toEqual([2, 2, 3, 4, 2, 1, 0, 1, 0]);
  });

  it('gives the nodes of a box the values of the whole lane, from the cells around the box alone', () => {
    // Scattered cells of every pattern leave regions of a few nodes beside ones of hundreds, so both
    // sides of the smallest continent occur, far from the map's edge and on it.
    const width = 44;
    const height = 38;
    const nodeWidth = width * HALF_CELLS_PER_CELL;
    const map = groundMap(width, height, PATTERN.water);
    const shares: readonly (readonly [pattern: number, percent: number])[] = [
      [PATTERN.meadow, 38],
      [PATTERN.border, 10],
      [PATTERN.mountain, 8],
      [PATTERN.moor, 4],
    ];
    let seed = 7;
    const percent = (): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor(seed / 65_536) % 100;
    };
    const roads: number[] = [];
    for (let row = 0; row < height; row++) {
      for (let column = 0; column < width; column++) {
        let roll = percent();
        for (const [pattern, share] of shares) {
          if (roll < share) map.paint(pattern, [[column, row]]);
          roll = roll < share ? 100 : roll - share;
        }
        if (percent() < 5) roads.push(row * HALF_CELLS_PER_CELL * nodeWidth + column * HALF_CELLS_PER_CELL);
      }
    }
    const { kinds } = groundLatticeOf(width, height, map.ground, TABLE);
    const nodeHeight = height * HALF_CELLS_PER_CELL;
    const continents = continentLabels(kinds, nodeWidth, nodeHeight);
    const terrain = { ...map, roads: { nodes: roads } };
    const lane = roughnessLane(terrain, TABLE, kinds, continents);
    // Boxes of 9 x 7 nodes over the whole map, so a box lies on every edge and far from each.
    const boxWidth = 9;
    const boxHeight = 7;
    const differing: number[] = [];
    for (let minHy = 0; minHy < nodeHeight; minHy += boxHeight) {
      for (let minHx = 0; minHx < nodeWidth; minHx += boxWidth) {
        const maxHx = Math.min(nodeWidth, minHx + boxWidth) - 1;
        const maxHy = Math.min(nodeHeight, minHy + boxHeight) - 1;
        const values = roughnessInBox(terrain, TABLE, { minHx, maxHx, minHy, maxHy });
        for (const [at, value] of values.entries()) {
          const node =
            (minHy + Math.floor(at / (maxHx - minHx + 1))) * nodeWidth + minHx + (at % (maxHx - minHx + 1));
          if (lane[node] !== value) differing.push(node);
        }
      }
    }
    expect(differing).toEqual([]);
    // The map holds what the comparison is for: nodes of every value, on a continent and off one.
    expect([...new Set(lane)].sort()).toEqual([0, 1, 2, 3, 4]);
  });
});
