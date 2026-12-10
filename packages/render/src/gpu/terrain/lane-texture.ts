import type { CellBox } from '../../data/terrain/index.js';

/** A per-cell byte lane padded for upload: each row `paddedWidth` texels. */
export interface PaddedLane {
  readonly data: Uint8Array;
  readonly paddedWidth: number;
}

/**
 * Pad a row-major per-cell byte lane so each row is a multiple of `alignment` texels, replicating the
 * last column into the padding. WebGL uploads with the default UNPACK_ALIGNMENT of 4 (Pixi never
 * lowers it), so an unpadded odd-width R8 grid would shear row by row; the replica columns keep the
 * right-edge clamp semantics identical to the CPU sampler's.
 */
export function padLaneRows(
  values: ArrayLike<number>,
  width: number,
  height: number,
  alignment: number,
): PaddedLane {
  const paddedWidth = Math.ceil(width / alignment) * alignment;
  const padded = { data: new Uint8Array(paddedWidth * height), paddedWidth };
  padLaneBox(padded, values, width, { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 });
  return padded;
}

/** Copy `box`'s cells of `values` into the padded lane, and the padding of a row whose last cell it holds. */
export function padLaneBox(padded: PaddedLane, values: ArrayLike<number>, width: number, box: CellBox): void {
  const { data, paddedWidth } = padded;
  const lastCol = box.maxCol === width - 1 ? paddedWidth - 1 : box.maxCol;
  for (let r = box.minRow; r <= box.maxRow; r++) {
    for (let c = box.minCol; c <= lastCol; c++) {
      data[r * paddedWidth + c] = values[r * width + Math.min(c, width - 1)] ?? 0;
    }
  }
}
