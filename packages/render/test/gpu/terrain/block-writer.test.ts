import { BufferImageSource, Texture, type TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { NO_WATER } from '../../../src/data/terrain/index.js';
import {
  BlockWriter,
  type TerrainChild,
  type TerrainLayerKind,
} from '../../../src/gpu/terrain/block-writer.js';
import { TERRAIN_CHUNK_TILES } from '../../../src/gpu/terrain/geometry.js';
import { UNTINTED_CELL } from '../../../src/gpu/terrain/ground-vertex.js';
import { TerrainMaterials } from '../../../src/gpu/terrain/materials.js';
import { GroundPageArray } from '../../../src/gpu/terrain/page-arrays.js';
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
/** More pages than a fragment shader has texture units for. */
const MANY_PAGES = 20;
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

const layers = (mesh: TerrainChild | undefined): number[] => vertexUVs(mesh).map((vertex) => vertex.layer);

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

  it('batches flat triangles by their shade banded to eighths', () => {
    const writer = writerFor(false);
    flatTriangle(writer, 0x808080, 0.45, 0);
    flatTriangle(writer, 0x808080, 0.55, 10);
    flatTriangle(writer, 0x808080, 0.9, 20);
    const meshes = writer.meshes();
    // 0.45 and 0.55 band to 4/8, 0.9 to 7/8.
    expect(meshes.map((mesh) => mesh.tint)).toEqual([0x404040, 0x707070]);
    expect(meshes.map(tags)).toEqual([[0, 10], [20]]);
  });

  it('draws a page once per layer: twice on two layers, once for two triangles of a layer', () => {
    const writer = writerFor(false);
    const edge = pageSource();
    tagged(writer, 'overlay1', 'edge', edge, 1);
    tagged(writer, 'overlay2', 'edge', edge, 2);
    tagged(writer, 'overlay1', 'edge', edge, 3);
    expect(writer.meshes().map(tags)).toEqual([[2], [1, 3]]);
  });

  it("shares a shaded mesh among the pages of one array, each vertex naming its page's layer", () => {
    const writer = writerFor(true);
    const pages = Array.from({ length: MANY_PAGES }, () => pageSource());
    const mipmapped = pageSource(true);
    for (const [i, source] of pages.entries()) tagged(writer, 'base', `ground ${i}`, source, 10 * i, true);
    tagged(writer, 'overlay1', 'mipmapped', mipmapped, 1000, true);
    const [shared, own, ...rest] = writer.meshes();
    expect(rest).toEqual([]);
    expect(layers(shared)).toEqual(pages.flatMap((_, layer) => [layer, layer, layer]));
    const array = shared?.shader?.resources.uPages;
    expect(array instanceof GroundPageArray ? array.pages : []).toEqual(pages);
    // A page that samples otherwise takes an array, and a mesh, of its own.
    const ownArray = own?.shader?.resources.uPages;
    expect(ownArray instanceof GroundPageArray ? ownArray.pages : []).toEqual([mipmapped]);
    expect(layers(own)).toEqual([0, 0, 0]);
  });

  it('gives every mesh of one array the same shader, freed with the materials', () => {
    const materials = materialsFor(true);
    const writer = new BlockWriter(materials);
    const page = pageSource();
    const before = page.listenerCount('change');
    tagged(writer, 'base', 'ground', page, 1, true);
    const [first] = writer.meshes();
    writer.begin();
    tagged(writer, 'overlay1', 'ground', page, 2, true);
    const [second] = writer.meshes();
    expect(second?.shader).toBe(first?.shader);
    materials.destroy();
    expect(page.listenerCount('change')).toBe(before);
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

  it('keeps one record of a triangle UVs drawn again, and grows the table past its first row', () => {
    const materials = materialsFor(true);
    const writer = new BlockWriter(materials);
    const page = writer.page('ground', pageSource());
    const first = triangleUVsOf([0, 0, 0.5, 0, 0.5, 0.5]);
    const records = 600;
    for (let r = 0; r < records; r++) {
      const uvs = r === 0 ? first : triangleUVsOf([r / 1024, 0, 0.5, 0, 0.5, 0.5]);
      writer.textured('base', page, uvs);
      for (let corner = 0; corner < 3; corner++) writer.vertex(corner, 0, 0, 0);
    }
    writer.textured('base', page, triangleUVsOf([0, 0, 0.5, 0, 0.5, 0.5]));
    for (let corner = 0; corner < 3; corner++) writer.vertex(corner, 0, 0, 0);
    const [mesh] = writer.meshes();
    const named = cellField(mesh?.geometry, 2);
    expect(named.at(-1)).toBe(named[0]);
    expect(new Set(named).size).toBe(records);
    expect(vertexUVs(mesh)[3 * (records - 1)]?.uv).toEqual([Math.fround((records - 1) / 1024), 0]);
  });

  it('gives a shaded road vertex the lane UV it is given, on the road program', () => {
    const materials = materialsFor(true);
    const ground = new BlockWriter(materials);
    const road = new BlockWriter(materials, 'road');
    const page = pageSource();
    tagged(ground, 'base', 'ground', page, 1, true);
    road.textured('overlay2', road.page('ground', page), NO_UVS);
    const lanes = [0.125, 0.375, 0.25, 0.625, 0.375, 0.875];
    for (let corner = 0; corner < 3; corner++) {
      road.vertex(corner, 0, UNTINTED_CELL, UNTINTED_CELL);
      road.lane(lanes[2 * corner] ?? 0, lanes[2 * corner + 1] ?? 0);
    }
    const [groundMesh] = ground.meshes();
    const [roadMesh] = road.meshes();
    expect(attribute(roadMesh, 'aBrightnessUV')).toEqual(lanes);
    expect(attribute(roadMesh, 'aPosition')).toEqual([0, 0, 1, 0, 2, 0]);
    expect(roadMesh?.shader?.glProgram).not.toBe(groundMesh?.shader?.glProgram);
  });

  it('keeps every triangle of a full block', () => {
    const writer = writerFor(false);
    const source = pageSource();
    for (let t = 0; t < FULL_BLOCK_TRIANGLES; t++) tagged(writer, 'base', 'ground', source, t);
    const [full] = writer.meshes();
    expect(tags(full)).toEqual(Array.from({ length: FULL_BLOCK_TRIANGLES }, (_, t) => t));
  });

  it('starts a block clean after one whose meshes failed to build', () => {
    const writer = writerFor(false);
    const ground = pageSource();
    const lost = pageSource();
    Object.defineProperty(lost, 'style', {
      get: () => {
        throw new Error('the page is gone');
      },
    });
    writer.begin();
    tagged(writer, 'base', 'ground', ground, 1);
    tagged(writer, 'base', 'lost', lost, 2);
    expect(() => writer.meshes()).toThrow('the page is gone');
    writer.begin();
    tagged(writer, 'base', 'ground', ground, 7);
    expect(writer.meshes().map(tags)).toEqual([[7]]);
  });
});
