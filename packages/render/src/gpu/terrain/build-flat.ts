import { Mesh, Texture } from 'pixi.js';
import type { SceneTerrain } from '../../data/scene/index.js';
import {
  type BrightnessField,
  type ElevationField,
  scaleColour,
  triangleANodes,
  triangleBNodes,
} from '../../data/terrain/index.js';
import {
  emptyBatch,
  meshGeometry,
  quantizeShade,
  type TerrainBatch,
  type TerrainChild,
} from './chunk-batcher.js';
import { type BlockMesher, flatTileColour, liftFn, positions } from './geometry.js';
import { makeTintedTerrainShader } from './shading.js';

/**
 * The flat-tint placeholder ground's block mesher: a single-type block is one draw call regardless of
 * tile count. A shaded map scales each cell's tint CPU-side.
 */
export function flatMesher(
  terrain: SceneTerrain,
  elevation: ElevationField,
  brightness: BrightnessField,
): BlockMesher {
  const lift = liftFn(terrain, elevation);
  const shaded = brightness.shaded;
  return (c0, r0, c1, r1) => {
    const byColour = new Map<number, TerrainBatch>();
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const typeId = terrain.typeIds[row * terrain.width + col] ?? 0;
        const baseColour = flatTileColour(typeId);
        const colour = shaded
          ? scaleColour(baseColour, quantizeShade(brightness.brightnessAt(col, row)))
          : baseColour;
        let batch = byColour.get(colour);
        if (batch === undefined) {
          batch = emptyBatch();
          byColour.set(colour, batch);
        }
        for (const nodes of [triangleANodes(col, row), triangleBNodes(col, row)]) {
          const base = batch.positions.length / 2;
          batch.positions.push(...positions(nodes, lift));
          for (const [hx, hy] of nodes) batch.nodes.push(hx, hy);
          for (let v = 0; v < 3; v++) batch.uvs.push(0, 0); // every vertex samples the 1×1 white texel
          batch.indices.push(base, base + 1, base + 2);
        }
      }
    }
    const children: TerrainChild[] = [];
    for (const [colour, batch] of byColour) {
      const mesh = new Mesh({
        geometry: meshGeometry(batch),
        // A view of its own, freed with the mesh; the shared white texture is never destroyed.
        texture: new Texture({ source: Texture.WHITE.source }),
        shader: makeTintedTerrainShader(Texture.WHITE.source, undefined),
      });
      mesh.tint = colour;
      children.push(mesh);
    }
    return children;
  };
}
