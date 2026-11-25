import { describe, expect, it } from 'vitest';
import { continentLabels } from '../../../src/map-format/derive/continents.js';
import { groundLatticeOf, groundTable } from '../../../src/map-format/derive/ground.js';
import { roughnessLane } from '../../../src/map-format/derive/roughness.js';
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
});
