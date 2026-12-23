import { BufferImageSource, Texture, type TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { NO_WATER } from '../../../src/data/terrain/index.js';
import {
  BlockWriter,
  type TerrainChild,
  type TerrainLayerKind,
} from '../../../src/gpu/terrain/block-writer.js';
import { TERRAIN_CHUNK_TILES } from '../../../src/gpu/terrain/geometry.js';
import { TerrainMaterials } from '../../../src/gpu/terrain/materials.js';
import { makeWaveUniforms } from '../../../src/gpu/terrain/shading.js';
import { NO_UVS, triangleUVsOf } from '../../../src/gpu/terrain/uv-table.js';
import {
  makeGroundCoverTexture,
  makeGroundCoverUniforms,
} from '../../../src/gpu/weather/ground-cover-shading.js';
import { attributeValues, CELL_WATER, cellField, vertexUVs } from '../../support/ground-vertices.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

const PAGE_SIZE = 64;
/** A full block's triangles: two a cell and an overlay on each of four layers' lanes. */
const FULL_BLOCK_TRIANGLES = TERRAIN_CHUNK_TILES * TERRAIN_CHUNK_TILES * 6;

const pageSource = (mipmapped = false): TextureSource =>
  new BufferImageSource({
    resource: new Uint8Array(PAGE_SIZE * PAGE_SIZE * 4),
    width: PAGE_SIZE,
    height: PAGE_SIZE,
    autoGenerateMipmaps: mipmapped,
  });

/** The materials of a map with a shading lane or without one. */
function materialsFor(shaded: boolean): TerrainMaterials {
  const lane = new BufferImageSource({ resource: new Uint8Array(4), width: 4, height: 1, format: 'r8unorm' });
  return new TerrainMaterials(
    {
      brightnessTex: shaded ? lane : undefined,
      laneCoordinates: shaded ? lane : undefined,
      liftTex: shaded ? lane : undefined,
      laneTexWidth: 4,
      water: NO_WATER,
      waveUniforms: makeWaveUniforms(),
      cover: { texture: makeGroundCoverTexture(1, 1), uniforms: makeGroundCoverUniforms() },
    },
    Texture.WHITE.source,
  );
}

const writerFor = (shaded: boolean): BlockWriter => new BlockWriter(materialsFor(shaded));

/** One textured triangle whose first x coordinate is `tag`. */
function tagged(
  writer: BlockWriter,
  layer: TerrainLayerKind,
  key: string,
  source: TextureSource,
  tag: number,
  shaded = false,
): void {
  writer.textured(layer, writer.page(key, source), NO_UVS);
  for (let corner = 0; corner < 3; corner++) {
    writer.vertex(tag + corner, 0, corner, 0);
    if (shaded) writer.water(0);
  }
}

function flatTriangle(writer: BlockWriter, colour: number, brightness: number, tag: number): void {
  writer.flat(colour, brightness);
  for (let corner = 0; corner < 3; corner++) writer.vertex(tag + corner, 0, corner, 0);
}

const attribute = (mesh: TerrainChild | undefined, name: string): number[] =>
  attributeValues(mesh?.geometry, name);

/** The first x of each of a mesh's triangles. */
const tags = (mesh: TerrainChild | undefined): number[] =>
  attribute(mesh, 'aPosition').filter((_, i) => i % 6 === 0);

describe('BlockWriter', () => {
  it('paints the flat tints, then base pages, then the under- and top transitions, in any write order', () => {
    const writer = writerFor(false);
    tagged(writer, 'overlay1', 'top', pageSource(), 300);
    tagged(writer, 'overlay2', 'under', pageSource(), 200);
    flatTriangle(writer, 0x123456, 1, 0);
    tagged(writer, 'base', 'ground 3', pageSource(), 100);
    tagged(writer, 'base', 'ground 5', pageSource(), 101);
    const meshes = writer.meshes();
    expect(meshes.map((mesh) => mesh.tint)).toEqual([0x123456, 0xffffff, 0xffffff, 0xffffff, 0xffffff]);
    expect(meshes.map((mesh) => tags(mesh)[0])).toEqual([0, 100, 101, 200, 300]);
  });

  it("writes each corner's cell and water code, and names its triangle's UVs, box and page layer", () => {
    const writer = writerFor(true);
    const uvs = [0.25, 0.5, 0.75, 0.125, 0.5, 1];
    writer.textured('base', writer.page('ground', pageSource()), triangleUVsOf(uvs));
    const corners = [
      { cell: [1, 2], water: 5 },
      { cell: [-1, 4], water: 0 },
      { cell: [5, 6], water: 1194 },
    ];
    for (const { cell, water } of corners) {
      writer.vertex(0, 0, cell[0] ?? 0, cell[1] ?? 0);
      writer.water(water);
    }
    flatTriangle(writer, 0x808080, 1, 0);
    const [flat, shaded] = writer.meshes();
    expect(vertexUVs(flat).flatMap((vertex) => vertex.uv)).toEqual(new Array(6).fill(0));
    // A shaded ground vertex sits on its cell's centre node, which its vertex stage lifts it to, and
    // reads its lane UV off its cell.
    expect(Object.keys(shaded?.geometry.attributes ?? {})).toEqual(['aCell']);
    expect(cellField(shaded?.geometry, 0)).toEqual(corners.map((c) => c.cell[0]));
    expect(cellField(shaded?.geometry, 1)).toEqual(corners.map((c) => c.cell[1]));
    expect(cellField(shaded?.geometry, CELL_WATER)).toEqual(corners.map((c) => c.water));
    const read = vertexUVs(shaded);
    expect(read.flatMap((vertex) => vertex.uv)).toEqual(uvs);
    // The box over u 0.25..0.75 and v 0.125..1, on every corner.
    expect(read.map((vertex) => vertex.box)).toEqual(new Array(3).fill([0.25, 0.125, 0.75, 1]));
    expect(read.map((vertex) => vertex.layer)).toEqual([0, 0, 0]);
    // One buffer of the triangle's own three vertices, 8 bytes each, drawn in order with no index.
    expect(shaded?.geometry.buffers).toHaveLength(1);
    expect(shaded?.geometry.buffers[0]?.data.byteLength).toBe(3 * 8);
    expect(shaded?.geometry.indexBuffer).toBeUndefined();
    expect(shaded?.geometry.vertexCount).toBe(3);
  });

  it('keeps every triangle of a full block', () => {
    const writer = writerFor(false);
    const source = pageSource();
    for (let t = 0; t < FULL_BLOCK_TRIANGLES; t++) tagged(writer, 'base', 'ground', source, t);
    const [full] = writer.meshes();
    expect(tags(full)).toEqual(Array.from({ length: FULL_BLOCK_TRIANGLES }, (_, t) => t));
  });
});
