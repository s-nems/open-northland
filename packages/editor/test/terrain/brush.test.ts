import { describe, expect, it } from 'vitest';
import { BRUSH_SIZE, brushFootprint, steppedBrushSize } from '../../src/terrain/brush.js';

/** A stamp's cells in ascending order with the distance of each. */
function covered(stamp: { readonly cells: Uint32Array; readonly distances: Float32Array }) {
  return Array.from(stamp.cells, (cell, at) => [cell, stamp.distances[at]] as const).sort(
    ([a], [b]) => a - b,
  );
}

describe('brush footprint', () => {
  // 5 x 5 cells. The vertex 12 is (2, 2); beside it lie 13 and 11, 17 and 16 below, 7 and 6 above.
  const WIDTH = 5;

  it('covers one vertex at size 1', () => {
    const stamp = brushFootprint({ size: 1, shape: 'circle' }, WIDTH, WIDTH).stamp(2, 2);
    expect(covered(stamp)).toEqual([[12, 0]]);
    expect(stamp.radius).toBe(0);
  });

  it('covers a vertex and its six neighbours, each one cell away, at size 3', () => {
    const stamp = brushFootprint({ size: 3, shape: 'circle' }, WIDTH, WIDTH).stamp(2, 2);
    expect(covered(stamp)).toEqual([
      [6, 1],
      [7, 1],
      [11, 1],
      [12, 0],
      [13, 1],
      [16, 1],
      [17, 1],
    ]);
    expect(stamp.cells[0]).toBe(12);
    expect(stamp.radius).toBe(1);
    expect(stamp.box).toEqual({ minCol: 1, maxCol: 3, minRow: 1, maxRow: 3 });
  });

  it('follows the half-cell shift of an odd row', () => {
    const stamp = brushFootprint({ size: 3, shape: 'circle' }, WIDTH, WIDTH).stamp(2, 1);
    expect(Array.from(stamp.cells).sort((a, b) => a - b)).toEqual([2, 3, 6, 7, 8, 12, 13]);
  });

  it('is as wide as its size along the centre row, a circle rounder than a square', () => {
    const cellsOf = (shape: 'circle' | 'square') =>
      Array.from(brushFootprint({ size: 5, shape }, 9, 9).stamp(4, 4).cells);
    const inCentreRow = (cells: readonly number[]) => cells.filter((cell) => Math.floor(cell / 9) === 4);
    expect(inCentreRow(cellsOf('circle'))).toHaveLength(5);
    expect(inCentreRow(cellsOf('square'))).toHaveLength(5);
    expect(cellsOf('circle')).toHaveLength(19);
    // Five rows: three of five vertices and two of four, which sit half a cell aside.
    expect(cellsOf('square')).toHaveLength(23);
  });

  it('measures a square by the farther of its columns and rows', () => {
    const stamp = brushFootprint({ size: 5, shape: 'square' }, 9, 9).stamp(4, 4);
    const distance = new Map(covered(stamp));
    // (6, 4) two columns east; (4, 6) two rows south; (5, 5) half a column and one row.
    expect([distance.get(4 * 9 + 6), distance.get(6 * 9 + 4), distance.get(5 * 9 + 4)]).toEqual([2, 2, 1]);
  });

  it('leaves out the vertices off the map', () => {
    const stamp = brushFootprint({ size: 3, shape: 'circle' }, WIDTH, WIDTH).stamp(0, 0);
    expect(Array.from(stamp.cells)).toEqual([0, 1, 5]);
    expect(stamp.box).toEqual({ minCol: 0, maxCol: 1, minRow: 0, maxRow: 1 });
  });
});

describe('a brush size step', () => {
  it('steps by the brush step and stops at the range ends', () => {
    expect(steppedBrushSize(BRUSH_SIZE.initial, 1)).toBe(BRUSH_SIZE.initial + BRUSH_SIZE.step);
    expect(steppedBrushSize(BRUSH_SIZE.least, -1)).toBe(BRUSH_SIZE.least);
    expect(steppedBrushSize(BRUSH_SIZE.most, 1)).toBe(BRUSH_SIZE.most);
  });
});
