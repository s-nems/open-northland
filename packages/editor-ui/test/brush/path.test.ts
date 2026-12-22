import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { nodesAlong, stampsAlong, type Vertex } from '../../src/brush/path.js';

/** Whether node `b` is one of the six lattice neighbours of node `a`. */
const neighbours = (a: Vertex, b: Vertex): boolean =>
  Array.from({ length: HEX_EDGE_COUNT }, (_, edge) => edge).some(
    (edge) =>
      hexEdgeNeighbourX(a.column, a.row, edge) === b.column && hexEdgeNeighbourY(a.row, edge) === b.row,
  );

describe("a stroke's path", () => {
  it("leaves the way's end out where no stamp falls on it", () => {
    expect(stampsAlong({ column: 0, row: 0 }, { column: 7, row: 0 }, 3)).toEqual([
      { column: 3, row: 0 },
      { column: 6, row: 0 },
    ]);
    expect(stampsAlong({ column: 0, row: 0 }, { column: 2, row: 0 }, 3)).toEqual([]);
    expect(stampsAlong({ column: 4, row: 4 }, { column: 4, row: 4 }, 1)).toEqual([]);
  });

  it('walks the node lattice one neighbour at a time to the end, whichever way a drag goes', () => {
    const from = { column: 10, row: 10 };
    for (let dx = -4; dx <= 4; dx++) {
      for (let dy = -4; dy <= 4; dy++) {
        const to = { column: 10 + dx, row: 10 + dy };
        const way = nodesAlong(from, to, { width: 24, height: 24 });
        expect(way.at(-1) ?? from).toEqual(to);
        [from, ...way].slice(1).forEach((node, at) => {
          expect(neighbours([from, ...way][at] ?? from, node)).toBe(true);
        });
      }
    }
  });

  it('keeps to the map up and down both side edges', () => {
    // A map of 12 x 12 cells has 24 x 24 nodes.
    const bounds = { width: 24, height: 24 };
    for (const column of [0, bounds.width - 1]) {
      for (const [from, to] of [
        [6, 2],
        [1, 7],
        [2, 6],
        [7, 1],
      ] as const) {
        const start = { column, row: from };
        const way = nodesAlong(start, { column, row: to }, bounds);
        expect(way.at(-1)).toEqual({ column, row: to });
        for (const [at, node] of way.entries()) {
          expect(node.column >= 0 && node.column < bounds.width).toBe(true);
          expect(Math.abs(node.column - column)).toBeLessThanOrEqual(1);
          expect(neighbours(way[at - 1] ?? start, node)).toBe(true);
        }
      }
    }
  });
});
