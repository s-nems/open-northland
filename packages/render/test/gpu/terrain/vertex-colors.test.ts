import { type BufferImageSource, Mesh, Texture } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { halfCellToScreen } from '../../../src/data/projection/index.js';
import { nodeCell } from '../../../src/data/terrain/index.js';
import { TerrainLayer } from '../../../src/gpu/terrain/index.js';
import type { TerrainTextureSet } from '../../../src/gpu/terrain/textures.js';
import { attributeValues } from '../../support/ground-vertices.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

function meshes(layer: TerrainLayer): Mesh[] {
  return layer.blocks.children.flatMap((chunk) =>
    chunk.children.filter((child): child is Mesh => child instanceof Mesh),
  );
}

const terrain = { width: 65, height: 2, typeIds: Array.from({ length: 130 }, () => 0) };
const CELL_COUNT = terrain.width * terrain.height;
const RGBA = 4;
/** Fields of a vertex's `aCell`. */
const CELL_FIELDS = 4;
const TINT = [0.5, 1, 0.25] as const;

/** Neutral multipliers on every cell but the `tinted` columns and rows, which take {@link TINT}. */
function colorsWith(...tinted: readonly (readonly [number, number])[]): Float32Array {
  const colors = new Float32Array(CELL_COUNT * 3).fill(1);
  for (const [column, row] of tinted) colors.set(TINT, (row * terrain.width + column) * 3);
  return colors;
}

const boundTextures: TerrainTextureSet = {
  pages: new Map([['white', Texture.WHITE.source]]),
  cellFor: () => ({ pageKey: 'white', rect: { x: 0, y: 0, w: 1, h: 1 } }),
};

/** The script tint texture every ground mesh's shader reads. */
function tintsOf(layer: TerrainLayer): BufferImageSource {
  const textures = new Set(meshes(layer).map((mesh) => mesh.shader?.resources.uTints));
  expect(textures.size).toBe(1);
  const [texture] = textures;
  return texture as BufferImageSource;
}

const texel = (tints: BufferImageSource, col: number, row: number): number[] =>
  Array.from(
    (tints.resource as Float32Array).slice(
      (row * tints.width + col) * RGBA,
      (row * tints.width + col + 1) * RGBA,
    ),
  );

for (const [name, textures, brightness] of [
  ['flat', undefined, undefined],
  ['textured', boundTextures, undefined],
  ['shaded', boundTextures, Array.from({ length: 130 }, () => 127)],
  ['missing-texture fallback', { pages: new Map(), cellFor: () => undefined }, undefined],
] as const) {
  describe(`terrain vertex colors: ${name}`, () => {
    it("names each vertex's cell and reads its tint from one texture of the map's cells", () => {
      const layer = new TerrainLayer();
      layer.set({ ...terrain, ...(brightness === undefined ? {} : { brightness }) }, textures);
      for (const mesh of meshes(layer)) {
        const positions = attributeValues(mesh.geometry, 'aPosition');
        const cells = attributeValues(mesh.geometry, 'aCell');
        for (let v = 0; 2 * v < positions.length; v++) {
          const [col = 0, row = 0] = [cells[CELL_FIELDS * v], cells[CELL_FIELDS * v + 1]];
          const hx = 2 * col + (row & 1);
          expect(positions[2 * v]).toBe(halfCellToScreen(hx, 2 * row).x);
        }
      }
      // One neutral texel while no cell is tinted.
      expect(tintsOf(layer).width).toBe(1);
      layer.applyVertexColors(colorsWith([3, 1]));
      const tints = tintsOf(layer);
      expect([tints.width, tints.height]).toEqual([terrain.width, terrain.height]);
      expect(texel(tints, 3, 1)).toEqual([...TINT, 1]);
      expect(texel(tints, 2, 1)).toEqual([1, 1, 1, 1]);
      layer.destroy();
    });
  });
}

it('uploads only the rows of the cells that changed, and nothing for a replay', () => {
  const layer = new TerrainLayer();
  layer.set(terrain);
  layer.applyVertexColors(colorsWith([0, 0]));
  const tints = tintsOf(layer);
  const update = vi.spyOn(tints, 'update');
  layer.applyVertexColors(colorsWith([0, 0]));
  expect(update).not.toHaveBeenCalled();
  layer.applyVertexColors(colorsWith([0, 0], [7, 1]));
  expect(update).toHaveBeenCalledExactlyOnceWith(terrain.width, 2 * terrain.width);
  expect(texel(tints, 7, 1)).toEqual([...TINT, 1]);
  layer.applyVertexColors(colorsWith([7, 1]));
  expect(texel(tints, 0, 0)).toEqual([1, 1, 1, 1]);
  expect(tintsOf(layer)).toBe(tints);
  layer.destroy();
});

it('starts a rebuilt map neutral', () => {
  const layer = new TerrainLayer();
  layer.set(terrain);
  layer.applyVertexColors(colorsWith([0, 0]));
  layer.set(terrain);
  expect(tintsOf(layer).width).toBe(1);
  expect(Array.from(tintsOf(layer).resource as Float32Array)).toEqual([1, 1, 1, 1]);
  layer.destroy();
});

it('compares only the cells of a box it is given', () => {
  const layer = new TerrainLayer();
  layer.set(terrain);
  // Cell (32, 0) changed outside the box: the layer takes the box's word and leaves it.
  layer.applyVertexColors(colorsWith([0, 0], [32, 0]), { minCol: 0, maxCol: 1, minRow: 0, maxRow: 0 });
  const tints = tintsOf(layer);
  expect(texel(tints, 0, 0)).toEqual([...TINT, 1]);
  expect(texel(tints, 32, 0)).toEqual([1, 1, 1, 1]);
  layer.destroy();
});

it("names the cell whose centre each vertex sits on, off the map for a border cell's outer corners", () => {
  const layer = new TerrainLayer();
  layer.set(terrain);
  const seen = new Set<string>();
  for (const mesh of meshes(layer)) {
    const cells = attributeValues(mesh.geometry, 'aCell');
    for (let v = 0; CELL_FIELDS * v < cells.length; v++)
      seen.add(`${cells[CELL_FIELDS * v]},${cells[CELL_FIELDS * v + 1]}`);
  }
  // Odd row 1's cell 1 sits on node (3, 2), half a cell east of even row 0's cell 1 on node (2, 0).
  expect(nodeCell(3, 2)).toEqual([1, 1]);
  expect(seen.has('1,1')).toBe(true);
  // Triangles reach one cell west, one east and one row down of the map.
  expect(seen.has('-1,1')).toBe(true);
  expect(seen.has(`${terrain.width},0`)).toBe(true);
  expect(seen.has(`0,${terrain.height}`)).toBe(true);
  layer.destroy();
});
