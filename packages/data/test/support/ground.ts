import type { MapConversionView } from '../../src/map-format/conversion-view.js';

/** The patterns of {@link GROUND_VIEW}, by the index a synthetic map's ground lanes hold. */
export const PATTERN = { border: 0, water: 1, meadow: 2, mountain: 3, moor: 4 } as const;

/** Five patterns over the logic types of the content: the border, water at resistance 1, meadow at
 *  2, mountain at 4, and moor, which no one walks. */
export const GROUND_VIEW: Pick<MapConversionView, 'patterns' | 'triangleTypes'> = {
  patterns: [
    { editName: 'border', editGroups: ['misc'], logicType: 0 },
    { editName: 'water', editGroups: ['water all'], logicType: 1 },
    { editName: 'meadow', editGroups: ['meadow green'], logicType: 2 },
    { editName: 'mountain', editGroups: ['mountain all'], logicType: 3 },
    { editName: 'moor', editGroups: ['moor all'], logicType: 5 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false, moveResistance: 1 },
    { type: 2, isWater: false, humanCanWalkOn: true, moveResistance: 2 },
    { type: 3, isWater: false, humanCanWalkOn: true, moveResistance: 4 },
    { type: 5, isWater: false, humanCanWalkOn: false, moveResistance: 3 },
  ],
};

/** A `width x height`-cell map of `fill` on both triangles of every cell, over {@link GROUND_VIEW}. */
export function groundMap(width: number, height: number, fill: number) {
  const a = new Array<number>(width * height).fill(fill);
  const b = new Array<number>(width * height).fill(fill);
  return {
    width,
    height,
    ground: { patterns: GROUND_VIEW.patterns.map(({ editName }) => editName ?? ''), a, b },
    /** Paints both triangles of the cells `[column, row]`. */
    paint(pattern: number, cells: readonly (readonly [number, number])[]): void {
      for (const [column, row] of cells) {
        a[row * width + column] = pattern;
        b[row * width + column] = pattern;
      }
    },
  };
}
