import { BufferImageSource, type TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { NO_WATER } from '../../../src/data/terrain/index.js';
import {
  BlockWriter,
  type TerrainChild,
  type TerrainLayerKind,
} from '../../../src/gpu/terrain/block-writer.js';
import { TERRAIN_CHUNK_TILES } from '../../../src/gpu/terrain/geometry.js';
import { TerrainMaterials } from '../../../src/gpu/terrain/materials.js';
import { GroundPageArray } from '../../../src/gpu/terrain/page-arrays.js';
import { makeWaveUniforms } from '../../../src/gpu/terrain/shading.js';
import { terrainNodesOf } from '../../../src/gpu/terrain/vertex-colors.js';
import {
  makeGroundCoverTexture,
  makeGroundCoverUniforms,
} from '../../../src/gpu/weather/ground-cover-shading.js';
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
  return new TerrainMaterials({
    brightnessTex: shaded ? lane : undefined,
    laneTexWidth: 4,
    water: NO_WATER,
    waveUniforms: makeWaveUniforms(),
    cover: { texture: makeGroundCoverTexture(1, 1), uniforms: makeGroundCoverUniforms() },
  });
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
  writer.textured(layer, writer.page(key, source));
  for (let corner = 0; corner < 3; corner++) {
    writer.vertex(tag + corner, 0, corner, 0, 0, 0);
    if (shaded) writer.shade(0, 0, 0, 0, 0, 0);
  }
}

function flatTriangle(writer: BlockWriter, colour: number, brightness: number, tag: number): void {
  writer.flat(colour, brightness);
  for (let corner = 0; corner < 3; corner++) writer.vertex(tag + corner, 0, corner, 0, 0, 0);
}

const attribute = (mesh: TerrainChild | undefined, name: string): number[] =>
  Array.from(mesh?.geometry.getBuffer(name).data ?? []);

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
    expect(attribute(shared, 'aPage')).toEqual(pages.flatMap((_, layer) => [layer, layer, layer]));
    const array = shared?.shader?.resources.uPages;
    expect(array instanceof GroundPageArray ? array.pages : []).toEqual(pages);
    // A page that samples otherwise takes an array, and a mesh, of its own.
    const ownArray = own?.shader?.resources.uPages;
    expect(ownArray instanceof GroundPageArray ? ownArray.pages : []).toEqual([mipmapped]);
    expect(attribute(own, 'aPage')).toEqual([0, 0, 0]);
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

  it("writes each corner as given, with its triangle's UV box, and the lane inputs only on a shaded mesh", () => {
    const writer = writerFor(true);
    writer.textured('base', writer.page('ground', pageSource()));
    const corners = [
      { xy: [10, 20], node: [1, 2], uv: [0.25, 0.5], lane: [0.125, 0.375], water: [0.5, 1, 0.25, 0.75] },
      { xy: [30, 40], node: [3, 4], uv: [0.75, 0.125], lane: [0.25, 0.625], water: [0, 0, 0, 0.5] },
      { xy: [50, 60], node: [5, 6], uv: [0.5, 1], lane: [0.375, 0.875], water: [1, 1, 1, 1] },
    ];
    for (const { xy, node, uv, lane, water } of corners) {
      writer.vertex(xy[0] ?? 0, xy[1] ?? 0, node[0] ?? 0, node[1] ?? 0, uv[0] ?? 0, uv[1] ?? 0);
      writer.shade(lane[0] ?? 0, lane[1] ?? 0, water[0] ?? 0, water[1] ?? 0, water[2] ?? 0, water[3] ?? 0);
    }
    flatTriangle(writer, 0x808080, 1, 0);
    const [flat, shaded] = writer.meshes();
    expect(Object.keys(flat?.geometry.attributes ?? {})).not.toContain('aBrightnessUV');
    expect(attribute(flat, 'aUV')).toEqual(new Array(6).fill(0));
    expect(attribute(shaded, 'aPosition')).toEqual(corners.flatMap((c) => c.xy));
    expect(Array.from(shaded === undefined ? [] : (terrainNodesOf(shaded.geometry) ?? []))).toEqual(
      corners.flatMap((c) => c.node),
    );
    expect(attribute(shaded, 'aUV')).toEqual(corners.flatMap((c) => c.uv));
    // The box over u 0.25..0.75 and v 0.125..1, on every corner.
    expect(attribute(shaded, 'aSampleBounds')).toEqual(new Array(3).fill([0.25, 0.125, 0.75, 1]).flat());
    expect(attribute(shaded, 'aBrightnessUV')).toEqual(corners.flatMap((c) => c.lane));
    expect(attribute(shaded, 'aWave')).toEqual(corners.map((c) => c.water[0]));
    expect(attribute(shaded, 'aWater')).toEqual(corners.flatMap((c) => c.water.slice(1)));
    expect(attribute(shaded, 'aVertexColor')).toEqual(new Array(9).fill(1));
    // The triangle's own three vertices, drawn in order with no index.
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
