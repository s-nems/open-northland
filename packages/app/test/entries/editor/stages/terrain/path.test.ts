import { describe, expect, it } from 'vitest';
import {
  stampSpacing,
  stampsAlong,
  vertexOfNode,
} from '../../../../../src/entries/editor/stages/terrain/path.js';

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
});
