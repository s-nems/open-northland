import type { CellBox } from '@open-northland/render';

/** The cells of a box whose lift or shade moved, as a summed-area table. */
export interface MovedCells {
  /** Whether a moved cell lies in the inclusive columns and rows given, which may reach past the box. */
  anyWithin(minCol: number, maxCol: number, minRow: number, maxRow: number): boolean;
}

/**
 * Takes the cells of `box` marked in `moved` (row-major, `width` cells a row) and clears them there;
 * null where none is marked.
 */
export function takeMovedCells(moved: Uint8Array, width: number, box: CellBox): MovedCells | null {
  const columns = box.maxCol - box.minCol + 1;
  const rows = box.maxRow - box.minRow + 1;
  if (columns <= 0 || rows <= 0) return null;
  const stride = columns + 1;
  // sums[(r + 1) * stride + c + 1] counts the marked cells of the box's first r + 1 rows and c + 1 columns.
  const sums = new Int32Array((rows + 1) * stride);
  for (let r = 0; r < rows; r++) {
    const start = (box.minRow + r) * width + box.minCol;
    let inRow = 0;
    for (let c = 0; c < columns; c++) {
      inRow += moved[start + c] ?? 0;
      sums[(r + 1) * stride + c + 1] = (sums[r * stride + c + 1] ?? 0) + inRow;
    }
    moved.fill(0, start, start + columns);
  }
  if (sums[rows * stride + columns] === 0) return null;
  const at = (r: number, c: number): number => sums[r * stride + c] ?? 0;
  return {
    anyWithin(minCol, maxCol, minRow, maxRow) {
      const c0 = Math.max(minCol, box.minCol) - box.minCol;
      const c1 = Math.min(maxCol, box.maxCol) - box.minCol + 1;
      const r0 = Math.max(minRow, box.minRow) - box.minRow;
      const r1 = Math.min(maxRow, box.maxRow) - box.minRow + 1;
      if (c0 >= c1 || r0 >= r1) return false;
      return at(r1, c1) - at(r0, c1) - at(r1, c0) + at(r0, c0) > 0;
    },
  };
}
