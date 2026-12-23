import { describe, expect, it } from 'vitest';
import {
  lmltToTerrainMap,
  MAP_LAYER_CODEC_X8,
  type MapLayer,
  reduceHalfCellsToCell,
} from '../../src/mapdat/index.js';

describe('reduceHalfCellsToCell', () => {
  it('returns the dominant (most-frequent) value', () => {
    expect(reduceHalfCellsToCell(5, 5, 5, 2)).toBe(5); // 3 vs 1
    expect(reduceHalfCellsToCell(2, 5, 5, 5)).toBe(5); // dominant regardless of position
    expect(reduceHalfCellsToCell(9, 3, 3, 9)).toBe(3); // 2 vs 2 -> lower id wins (tie-break)
  });

  it('breaks ties by the lowest value, independent of half-cell order', () => {
    // Four distinct values - each count 1, so the tie-break selects the minimum every time.
    expect(reduceHalfCellsToCell(8, 1, 4, 2)).toBe(1);
    expect(reduceHalfCellsToCell(2, 4, 1, 8)).toBe(1);
    // Two pairs tied at count 2 -> the smaller of the two pair values.
    expect(reduceHalfCellsToCell(6, 6, 1, 1)).toBe(1);
    expect(reduceHalfCellsToCell(1, 6, 1, 6)).toBe(1);
  });
});

describe('lmltToTerrainMap', () => {
  /** Builds a MapLayer from a flat half-cell byte array (row-major 2W × 2H). */
  const layer = (halfCells: number[]): MapLayer => ({
    codec: MAP_LAYER_CODEC_X8,
    cells: Uint8Array.from(halfCells),
  });

  it('gathers each cell block from BOTH lane rows, not four consecutive bytes', () => {
    // 2×1 grid whose lane rows disagree: reading four consecutive bytes would see [1,1,1,1] for
    // cell 0; the correct 2×2 block is columns 0-1 of each row = [1,1,9,9] -> tie -> lowest (1),
    // and cell 1's block [1,1,9,9] likewise. A wrong flat read would give cell 1 = [9,9,9,9] = 9.
    const map = lmltToTerrainMap(
      layer([
        1,
        1,
        1,
        1, // half-cell row 0
        9,
        9,
        9,
        9, // half-cell row 1
      ]),
      { width: 2, height: 1 },
    );
    expect(map.typeIds).toEqual([1, 1]);
  });

  it('resolves each cell from its half-cells, raw values unshifted', () => {
    // 3×1 grid = a 6×2 half-cell lane.
    const halfCells = [
      1,
      2,
      7,
      7,
      9,
      4, // half-cell row 0
      2,
      1,
      7,
      7,
      4,
      9, // half-cell row 1
    ];
    const map = lmltToTerrainMap(layer(halfCells), { width: 3, height: 1 });
    expect(map.typeIds).toEqual([1, 7, 4]); // 1<2 tie, uniform 7, 4<9 tie - raw values unshifted
  });

  it('throws when the layer length is not width × height × 4', () => {
    // 6 half-cell bytes can't be a 2×1 grid (needs 8).
    expect(() => lmltToTerrainMap(layer([1, 1, 1, 1, 2, 2]), { width: 2, height: 1 })).toThrow(
      /lmlt layer has 6 bytes, expected 8/,
    );
  });
});
