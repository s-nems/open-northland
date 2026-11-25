import { describe, expect, it } from 'vitest';
import {
  triangleRankA,
  triangleRankB,
  VERTEX_NEIGHBOURS,
  vertexNeighbour,
} from '../../src/terrain/triangles.js';

describe('triangles of the staggered grid', () => {
  // A 4 x 3 lane holding each vertex's own index as its material, ranked by that index.
  const width = 4;
  const height = 3;
  const lane = Array.from({ length: width * height }, (_, cell) => cell);
  const ranks = lane;
  const rank = (triangle: typeof triangleRankA, column: number, row: number) =>
    triangle(lane, ranks, width, height, column, row);

  it('take the lowest-priority material of their corners, an odd row reaching a column further east', () => {
    // Even row 0: A of cell 1 joins the vertices 1, 5 (south-east) and 4 (south-west), B the vertices
    // 1, 2 and 5. Odd row 1: A of cell 5 joins 5, 10 and 9, B joins 5, 6 and 10.
    expect([rank(triangleRankA, 1, 0), rank(triangleRankB, 1, 0)]).toEqual([5, 5]);
    expect([rank(triangleRankA, 1, 1), rank(triangleRankB, 1, 1)]).toEqual([10, 10]);
    const higher = lane.map((cell) => (cell === 5 ? 0 : cell));
    expect(triangleRankA(higher, ranks, width, height, 1, 0)).toBe(4);
    expect(triangleRankB(higher, ranks, width, height, 1, 0)).toBe(2);
  });

  it('leave out a corner off the map', () => {
    // Cell 0 of the even row 0 has no south-west vertex; the last cell of the odd row 1 has neither
    // an east nor a south-east one, only the south-west vertex 11; the last row has no row below.
    expect(rank(triangleRankA, 0, 0)).toBe(4);
    expect([rank(triangleRankA, 3, 1), rank(triangleRankB, 3, 1)]).toEqual([11, 7]);
    expect([rank(triangleRankA, 1, 2), rank(triangleRankB, 1, 2)]).toEqual([9, 10]);
  });

  it('have six vertices beside a vertex, fewer at the map’s edge', () => {
    const beside = (column: number, row: number) =>
      VERTEX_NEIGHBOURS.map((step) => vertexNeighbour(width, height, column, row, step));
    expect(beside(1, 1)).toEqual([6, 4, 10, 9, 2, 1]);
    expect(beside(1, 0)).toEqual([2, 0, 5, 4, -1, -1]);
    expect(beside(0, 2)).toEqual([9, -1, -1, -1, 4, -1]);
  });
});
