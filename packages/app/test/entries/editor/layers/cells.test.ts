import { describe, expect, it } from 'vitest';
import { cellUnder } from '../../../../src/entries/editor/layers/cells.js';

const FLAT = { width: 10, height: 10, liftAt: () => 0 };
/** A cell is 68 px wide and a row 38 px tall; an odd row lies half a cell east. */
const CELL_PX = 68;
const ROW_PX = 38;

/** The middle of triangle A (pointing up) and of triangle B (pointing down) of a flat cell. */
function middles(column: number, row: number): readonly (readonly [number, number])[] {
  const x = column * CELL_PX + (row & 1) * (CELL_PX / 2);
  const y = row * ROW_PX;
  return [
    [x, y + (2 * ROW_PX) / 3],
    [x + CELL_PX / 2, y + ROW_PX / 3],
  ];
}

describe('cellUnder', () => {
  it('names the cell whose triangle holds the point on flat ground, on even and odd rows', () => {
    for (const [column, row] of [
      [3, 4],
      [3, 5],
      [6, 2],
    ] as const) {
      for (const [x, y] of middles(column, row)) expect(cellUnder(x, y, FLAT, 0)).toEqual({ column, row });
    }
    expect(cellUnder(-CELL_PX, ROW_PX, FLAT, 0)).toBeNull();
    expect(cellUnder(CELL_PX, 20 * ROW_PX, FLAT, 0)).toBeNull();
  });

  it('names the lifted cell in front where lifted ground hides the cell behind it', () => {
    // The cells of row 5 stand two rows high, the border ring flat as the ground mesh keeps it.
    const LIFT = 2 * ROW_PX;
    const hill = { width: 10, height: 10, liftAt: (_column: number, row: number) => (row === 5 ? LIFT : 0) };
    const [, middleB] = middles(4, 5);
    const [x, y] = middleB ?? [0, 0];
    // A row's triangles reach the vertices of the next, so the lift of row 5 tilts row 4 as well; the
    // point lifted two rows over the middle of B of (4, 5) lies on row 5's lifted ground alone.
    expect(cellUnder(x, y - LIFT, hill, LIFT)).toEqual({ column: 4, row: 5 });
    expect(cellUnder(x, y - LIFT, hill, 0)).not.toEqual({ column: 4, row: 5 });
  });
});
