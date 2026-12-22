import { describe, expect, it } from 'vitest';
import { brushFootprint } from '../../src/terrain/brush.js';

/** A stamp's cells in ascending order with the distance of each. */
function covered(stamp: { readonly cells: Uint32Array; readonly distances: Float32Array }) {
  return Array.from(stamp.cells, (cell, at) => [cell, stamp.distances[at]] as const).sort(
    ([a], [b]) => a - b,
  );
}

describe('brush footprint', () => {
  // 5 x 5 cells. The vertex 12 is (2, 2); beside it lie 13 and 11, 17 and 16 below, 7 and 6 above.
  const WIDTH = 5;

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

  it('leaves out the vertices off the map', () => {
    const stamp = brushFootprint({ size: 3, shape: 'circle' }, WIDTH, WIDTH).stamp(0, 0);
    expect(Array.from(stamp.cells)).toEqual([0, 1, 5]);
    expect(stamp.box).toEqual({ minCol: 0, maxCol: 1, minRow: 0, maxRow: 1 });
  });
});
