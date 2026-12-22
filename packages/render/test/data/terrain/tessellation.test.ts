import { describe, expect, it } from 'vitest';
import {
  cellNode,
  nodeCell,
  nodeLift,
  triangleANodes,
  triangleBNodes,
  triangleUVs,
} from '../../../src/data/terrain/index.js';
import { halfCellToScreen, tileToScreen } from '../../../src/index.js';

/** Tessellation source basis: the original engine's ground mesh, as the decoded map's per-triangle
 *  `empa`/`empb` picks address it. */

describe('cellNode / nodeCell - the cell-centre lattice', () => {
  it('projects a cell centre to the SAME screen point as the staggered tile raster', () => {
    for (const [col, row] of [
      [0, 0],
      [5, 4],
      [2, 7],
    ] as const) {
      const [hx, hy] = cellNode(col, row);
      expect(halfCellToScreen(hx, hy)).toEqual(tileToScreen(col, row));
    }
  });
});

describe('triangle node picks - two triangles per cell, BETWEEN cell centres', () => {
  it('every triangle vertex IS a neighbouring cell centre (the per-cell lane join)', () => {
    // The original tessellation's cell-index arithmetic, with s = r&1.
    for (const [c, r] of [
      [2, 2],
      [2, 3],
      [0, 1],
      [5, 6],
    ] as const) {
      const s = r & 1;
      expect(triangleANodes(c, r).map(([hx, hy]) => nodeCell(hx, hy))).toEqual([
        [c, r],
        [c + s, r + 1],
        [c + s - 1, r + 1],
      ]);
      expect(triangleBNodes(c, r).map(([hx, hy]) => nodeCell(hx, hy))).toEqual([
        [c, r],
        [c + 1, r],
        [c + s, r + 1],
      ]);
    }
  });

  it('adjacent triangles share identical nodes (a watertight mesh)', () => {
    // One cell's A and B share the apex and the SE-below node…
    expect(triangleANodes(2, 2)[0]).toEqual(triangleBNodes(2, 2)[0]);
    expect(triangleANodes(2, 2)[1]).toEqual(triangleBNodes(2, 2)[2]);
    // …and the east neighbour's A reuses this cell's SE node as its SW node.
    expect(triangleANodes(3, 2)[2]).toEqual(triangleANodes(2, 2)[1]);
  });
});

describe('nodeLift - per-node elevation, border clamped to 0', () => {
  // 5×5 grid, elevation(col,row) = col·10 + row, sampled at exact cell coords.
  const W = 5;
  const H = 5;
  const liftAt = (col: number, row: number): number => col * 10 + row;

  it('nodes on the map-border ring clamp to 0 (the engine zeroes border elevation)', () => {
    for (const [col, row] of [
      [0, 2],
      [2, 0],
      [4, 2],
      [2, 4],
      [0, 0],
    ] as const) {
      expect(nodeLift(liftAt, ...cellNode(col, row), W, H)).toBe(0);
    }
  });
});

describe('triangleUVs', () => {
  it('normalises a pattern triangle`s pixel coords over the page in point order', () => {
    // The canonical coordsA convention (TL, BR, BL of a 64px tile) on a 256×256 page.
    expect(triangleUVs([0, 0, 63, 63, 0, 63], 256, 256)).toEqual([0, 0, 63 / 256, 63 / 256, 0, 63 / 256]);
  });
});
