import type { SceneTerrain } from '../../data/scene/index.js';
import type { BrightnessField, ElevationField } from '../../data/terrain/index.js';
import type { BlockWriter } from './block-writer.js';
import { CellTriangles } from './cell-triangles.js';
import { type BlockMesher, flatTileColour, type LaneShading, liftFn } from './geometry.js';

/**
 * The flat-tint placeholder ground's block mesher: a single-type block is one draw call regardless of
 * tile count. A shaded map scales each cell's tint CPU-side.
 */
export function flatMesher(
  terrain: SceneTerrain,
  elevation: ElevationField,
  brightness: BrightnessField,
  lane: LaneShading,
  writer: BlockWriter,
): BlockMesher {
  const cells = new CellTriangles(terrain, liftFn(terrain, elevation), lane, writer);
  return (c0, r0, c1, r1) => {
    cells.begin(c0, r0, c1, r1);
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const colour = flatTileColour(terrain.typeIds?.[row * terrain.width + col] ?? 0);
        const shade = brightness.shaded ? brightness.brightnessAt(col, row) : 1;
        cells.flat(colour, shade, col, row, 'a');
        cells.flat(colour, shade, col, row, 'b');
      }
    }
    return writer.meshes();
  };
}
