/** An inclusive box of map cells: what a terrain edit changed, or what its redraw reaches. */
export interface CellBox {
  readonly minCol: number;
  readonly maxCol: number;
  readonly minRow: number;
  readonly maxRow: number;
}

/** `box` grown by `cells` on every side, clamped to a `width` x `height` grid. */
export function growBox(box: CellBox, cells: number, width: number, height: number): CellBox {
  return {
    minCol: Math.max(0, box.minCol - cells),
    maxCol: Math.min(width - 1, box.maxCol + cells),
    minRow: Math.max(0, box.minRow - cells),
    maxRow: Math.min(height - 1, box.maxRow + cells),
  };
}
