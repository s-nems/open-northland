import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  nodesAlong,
  stampSpacing,
  stampsAlong,
  type Vertex,
  vertexOfNode,
} from '../../../../../src/entries/editor/stages/terrain/path.js';

/** Whether node `b` is one of the six lattice neighbours of node `a`. */
const neighbours = (a: Vertex, b: Vertex): boolean =>
  Array.from({ length: HEX_EDGE_COUNT }, (_, edge) => edge).some(
    (edge) =>
      hexEdgeNeighbourX(a.column, a.row, edge) === b.column && hexEdgeNeighbourY(a.row, edge) === b.row,
  );

describe("a stroke's path", () => {
  it('stamps every vertex with a small brush and every quarter of its width with a wide one', () => {
    expect([1, 3, 7, 9, 25].map(stampSpacing)).toEqual([1, 1, 1, 2, 6]);
  });

  it('stamps each vertex along a row, the start left out', () => {
    expect(stampsAlong({ column: 2, row: 4 }, { column: 5, row: 4 }, 1)).toEqual([
      { column: 3, row: 4 },
      { column: 4, row: 4 },
      { column: 5, row: 4 },
    ]);
  });

  it('follows the half-cell shift of odd rows down a straight line', () => {
    // Straight down from (2, 0): the line passes midway between two vertices of an odd row and takes
    // the east one.
    expect(stampsAlong({ column: 2, row: 0 }, { column: 2, row: 4 }, 1)).toEqual([
      { column: 2, row: 1 },
      { column: 2, row: 2 },
      { column: 2, row: 3 },
      { column: 2, row: 4 },
    ]);
  });

  it("leaves the way's end out where no stamp falls on it", () => {
    expect(stampsAlong({ column: 0, row: 0 }, { column: 7, row: 0 }, 3)).toEqual([
      { column: 3, row: 0 },
      { column: 6, row: 0 },
    ]);
    expect(stampsAlong({ column: 0, row: 0 }, { column: 2, row: 0 }, 3)).toEqual([]);
    expect(stampsAlong({ column: 4, row: 4 }, { column: 4, row: 4 }, 1)).toEqual([]);
  });

  it('takes the vertex nearest a node, inside the map', () => {
    // The vertex of the cell (3, 2) is the node (6, 4); the cell (3, 3) sits at (7, 6).
    expect(vertexOfNode(6, 4, 10, 10)).toEqual({ column: 3, row: 2 });
    expect(vertexOfNode(7, 6, 10, 10)).toEqual({ column: 3, row: 3 });
    expect(vertexOfNode(19, 19, 10, 10)).toEqual({ column: 9, row: 9 });
    expect(vertexOfNode(0, 0, 10, 10)).toEqual({ column: 0, row: 0 });
  });

  it('walks the node lattice one neighbour at a time to the end, whichever way a drag goes', () => {
    const from = { column: 10, row: 10 };
    for (let dx = -4; dx <= 4; dx++) {
      for (let dy = -4; dy <= 4; dy++) {
        const to = { column: 10 + dx, row: 10 + dy };
        const way = nodesAlong(from, to);
        expect(way.at(-1) ?? from).toEqual(to);
        [from, ...way].slice(1).forEach((node, at) => {
          expect(neighbours([from, ...way][at] ?? from, node)).toBe(true);
        });
      }
    }
  });
});
