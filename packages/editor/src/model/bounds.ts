import type { NodeBox } from '@open-northland/data';
import type { CellBox } from '@open-northland/render/data';

/** A box of cells or nodes that grows by what is put into it: columns or `hx` in x, rows or `hy` in
 *  y. It holds nothing until the first span. */
export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export function emptyBounds(): Bounds {
  return { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
}

export function isEmpty(bounds: Bounds): boolean {
  return bounds.minX > bounds.maxX;
}

/** Grows `bounds` over the inclusive span `minX..maxX`, `minY..maxY`. */
export function include(bounds: Bounds, minX: number, maxX: number, minY: number, maxY: number): void {
  if (minX < bounds.minX) bounds.minX = minX;
  if (maxX > bounds.maxX) bounds.maxX = maxX;
  if (minY < bounds.minY) bounds.minY = minY;
  if (maxY > bounds.maxY) bounds.maxY = maxY;
}

export function cellBoxOf({ minX, maxX, minY, maxY }: Bounds): CellBox {
  return { minCol: minX, maxCol: maxX, minRow: minY, maxRow: maxY };
}

export function nodeBoxOf({ minX, maxX, minY, maxY }: Bounds): NodeBox {
  return { minHx: minX, maxHx: maxX, minHy: minY, maxHy: maxY };
}
