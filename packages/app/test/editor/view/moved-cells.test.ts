import { describe, expect, it } from 'vitest';
import { takeMovedCells } from '../../../src/editor/view/moved-cells.js';

const WIDTH = 12;
const HEIGHT = 9;
const BOX = { minCol: 2, maxCol: 9, minRow: 1, maxRow: 6 };

/** Cells marked by a fixed scatter, every one of them inside and around the box. */
function scattered(): Uint8Array {
  return Uint8Array.from({ length: WIDTH * HEIGHT }, (_, cell) => ((cell * 7) % 11 === 0 ? 1 : 0));
}

describe('the moved cells of a box', () => {
  it('tells whether a moved cell of the box lies in any columns and rows, those past it included', () => {
    const marks = scattered();
    const before = Uint8Array.from(marks);
    const cells = takeMovedCells(marks, WIDTH, BOX);
    const inBox = (col: number, row: number): boolean =>
      col >= BOX.minCol && col <= BOX.maxCol && row >= BOX.minRow && row <= BOX.maxRow;
    for (let minRow = -1; minRow <= HEIGHT; minRow++) {
      for (let minCol = -1; minCol <= WIDTH; minCol++) {
        for (const [maxCol, maxRow] of [
          [minCol, minRow],
          [minCol + 2, minRow + 1],
          [minCol + 5, minRow + 4],
        ] as const) {
          let any = false;
          for (let row = Math.max(0, minRow); row <= Math.min(HEIGHT - 1, maxRow); row++) {
            for (let col = Math.max(0, minCol); col <= Math.min(WIDTH - 1, maxCol); col++)
              any ||= inBox(col, row) && before[row * WIDTH + col] === 1;
          }
          expect(cells?.anyWithin(minCol, maxCol, minRow, maxRow) ?? false).toBe(any);
        }
      }
    }
  });

  it('clears the marks of the box and keeps the others', () => {
    const marks = scattered();
    const outside = marks.filter((mark, cell) => {
      const col = cell % WIDTH;
      const row = Math.floor(cell / WIDTH);
      return mark === 1 && (col < BOX.minCol || col > BOX.maxCol || row < BOX.minRow || row > BOX.maxRow);
    }).length;
    expect(takeMovedCells(marks, WIDTH, BOX)).not.toBeNull();
    expect(marks.reduce((sum, mark) => sum + mark, 0)).toBe(outside);
    expect(takeMovedCells(marks, WIDTH, BOX)).toBeNull();
  });
});
