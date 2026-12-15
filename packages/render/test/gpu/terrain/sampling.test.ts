import { TRANSITION_PAIRS } from '@open-northland/data';
import { documentTransition, NO_OVERLAY } from '@open-northland/map-format';
import { BufferImageSource, Mesh, UniformGroup } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { TILE_HALF_H, TILE_HALF_W } from '../../../src/data/projection/index.js';
import { WATER_CODE } from '../../../src/data/terrain/index.js';
import { WEATHER_SECTOR_NODES } from '../../../src/data/weather/field.js';
import { CELL_FIELDS } from '../../../src/gpu/terrain/block-writer.js';
import { TerrainLayer } from '../../../src/gpu/terrain/index.js';
import { GroundPageArray } from '../../../src/gpu/terrain/page-arrays.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

/** The field of a vertex's `aCell` that names its page's layer. */
const CELL_LAYER = 2;

function meshOf(layer: TerrainLayer): Mesh {
  const mesh = layer.blocks.children[0]?.children[0];
  if (!(mesh instanceof Mesh)) throw new Error('Missing terrain mesh');
  return mesh;
}

/** The (water fraction, deep fraction) pair of each vertex, without its trailing shore value. */
/** Per vertex of `mesh`, the water and deep fractions its water code carries. */
function waterShading(mesh: Mesh): number[] {
  const cells = mesh.geometry.getBuffer('aCell').data;
  const pairs: number[] = [];
  for (let i = CELL_FIELDS - 1; i < cells.length; i += CELL_FIELDS) {
    const code = cells[i] ?? 0;
    const half = (shift: number): number => ((code >> shift) & WATER_CODE.halfMask) / WATER_CODE.halves;
    pairs.push(half(WATER_CODE.surfaceShift), half(WATER_CODE.deepShift));
  }
  return pairs;
}

describe('terrain shader gating', () => {
  it('branches on the water enhancement instead of multiplying by it, and samples before it filters', () => {
    const source = new BufferImageSource({ resource: new Uint8Array(64 * 64 * 4), width: 64, height: 64 });
    const layer = new TerrainLayer();
    layer.set(
      { width: 1, height: 1, typeIds: [0], brightness: [127] },
      {
        pages: new Map([['ground', source]]),
        cellFor: () => ({ pageKey: 'ground', rect: { x: 0, y: 0, w: 63, h: 63 } }),
      },
    );
    const fragment = meshOf(layer).shader?.glProgram?.fragment ?? '';
    // The baseline must not pay for the enhancement, so the flag may gate a branch but never multiply
    // into an expression: a `mix(..., uEnhancedWater)` evaluates the enhanced terms on every fragment,
    // on land and with the setting off.
    expect(fragment).toContain('if (uEnhancedWater > 0.5)');
    // The crossing swells and the sea state belong to the enhancement too: off, the vertex runs one swell.
    const vertex = meshOf(layer).shader?.glProgram?.vertex ?? '';
    expect(vertex).toContain('if (uEnhancedWater > 0.5)');
    expect(vertex).not.toMatch(/[,*+-]\s*uEnhancedWater/);
    expect(fragment).not.toMatch(/[,*+-]\s*uEnhancedWater/);
    expect(fragment).not.toMatch(/uEnhancedWater\s*[*+]/);
    // The sampling gate has to return before the filter's page size, or the baseline pays for it anyway.
    const sample = fragment.slice(fragment.indexOf('vec4 sampleTerrain('));
    expect(sample.indexOf('uEnhancedSampling < 0.5')).toBeLessThan(sample.indexOf('pageSize()'));
    layer.destroy();
    source.destroy();
  });
});

describe('terrain weather cover switch', () => {
  it('turns the cover pass on only while a covered sector can reach the culled view', () => {
    const cells = 30;
    const sectors = (2 * cells) / WEATHER_SECTOR_NODES;
    const source = new BufferImageSource({ resource: new Uint8Array(64 * 64 * 4), width: 64, height: 64 });
    const layer = new TerrainLayer();
    layer.set(
      {
        width: cells,
        height: cells,
        typeIds: new Array(cells * cells).fill(0),
        brightness: new Array(cells * cells).fill(127),
      },
      {
        pages: new Map([['ground', source]]),
        cellFor: () => ({ pageKey: 'ground', rect: { x: 0, y: 0, w: 63, h: 63 } }),
      },
    );
    const group = meshOf(layer).shader?.resources.coverVars;
    if (!(group instanceof UniformGroup)) throw new Error('Missing cover uniforms');
    // Snow in the first sector only; the rain-falling channel alone shades nothing.
    const texels = new Uint8Array(sectors * sectors * 4);
    texels[1] = 200;
    texels[(sectors * sectors - 1) * 4 + 3] = 255;
    // One sector square in world px, at sector column and row `s`.
    const sectorW = WEATHER_SECTOR_NODES * TILE_HALF_W;
    const sectorH = (WEATHER_SECTOR_NODES * TILE_HALF_H) / 2;
    const over = (s: number) => ({
      minX: s * sectorW + 1,
      minY: s * sectorH + 1,
      maxX: (s + 1) * sectorW - 1,
      maxY: (s + 1) * sectorH - 1,
    });
    layer.cull(over(sectors - 1));
    layer.setWeatherCover(texels, sectors, sectors);
    expect(group.uniforms.uCover).toBe(0);
    // The neighbour's bilinear reach touches the snowy sector.
    layer.cull(over(1));
    expect(group.uniforms.uCover).toBe(1);
    layer.cull(over(2));
    expect(group.uniforms.uCover).toBe(0);
    layer.cull(over(0));
    expect(group.uniforms.uCover).toBe(1);
    layer.setWeatherCover(null, 0, 0);
    expect(group.uniforms.uCover).toBe(0);
    layer.destroy();
    source.destroy();
  });
});

describe('terrain footprint sampling', () => {
  for (const shaded of [false, true]) {
    it(`keeps triangle bounds and shared live setting across rebuilds (${shaded ? 'shaded' : 'unshaded'})`, () => {
      const source = new BufferImageSource({
        resource: new Uint8Array(128 * 64 * 4),
        width: 128,
        height: 64,
      });
      const textures = {
        pages: new Map([['ground', source]]),
        cellFor: (typeId: number) => ({ pageKey: 'ground', rect: { x: typeId * 64, y: 0, w: 63, h: 63 } }),
      };
      const terrain = { width: 2, height: 1, typeIds: [0, 1], ...(shaded ? { brightness: [127, 127] } : {}) };
      const layer = new TerrainLayer();
      layer.setEnhancedSampling(true);
      layer.set(terrain, textures);
      const mesh = meshOf(layer);
      const bounds = mesh.geometry.getBuffer('aSampleBounds').data;
      expect(Array.from(bounds)).toEqual([
        ...Array.from({ length: 6 }, () => [0, 0, 63 / 128, 63 / 64]).flat(),
        ...Array.from({ length: 6 }, () => [0.5, 0, 127 / 128, 63 / 64]).flat(),
      ]);
      const group = mesh.shader?.resources.waveVars;
      if (!(group instanceof UniformGroup)) throw new Error('Missing shared sampling uniforms');
      expect(group.uniforms.uEnhancedSampling).toBe(1);
      expect(group.uniforms.uEnhancedWater).toBe(0);
      layer.setEnhancedWater(true);
      layer.setEnhancedSampling(false);
      expect(group.uniforms.uEnhancedSampling).toBe(0);
      expect(group.uniforms.uEnhancedWater).toBe(1);
      expect(meshOf(layer)).toBe(mesh);
      expect(layer.blocks.children[0]?.children).toHaveLength(1);
      layer.setEnhancedSampling(true);
      layer.set(terrain, textures);
      expect(meshOf(layer).shader?.resources.waveVars.uniforms.uEnhancedSampling).toBe(1);
      expect(meshOf(layer).shader?.resources.waveVars.uniforms.uEnhancedWater).toBe(1);
      layer.destroy();
      source.destroy();
    });
  }

  it('pushes the water shading in lockstep with the wave amplitude on a ground-lane map', () => {
    const source = new BufferImageSource({ resource: new Uint8Array(64 * 64 * 4), width: 64, height: 64 });
    const tile = { pageKey: 'ground', coordsA: [0, 0, 63, 63, 0, 63], coordsB: [0, 0, 63, 0, 63, 63] };
    const textures = {
      pages: new Map([['ground', source]]),
      cellFor: () => undefined,
      groundFor: () => tile,
    };
    // Two cells on one page: meadow, then deep water. Vertices come out triangle by triangle, cell A
    // then cell B: vertices 0..5 belong to the meadow cell (some on the water cell's nodes), 6..11 to
    // the water cell.
    const terrain = {
      width: 2,
      height: 1,
      typeIds: [0, 0],
      brightness: [127, 127],
      ground: { patterns: ['block meadow 00', 'block water 01'], a: [0, 1], b: [0, 1] },
    };
    const layer = new TerrainLayer();
    layer.set(terrain, textures);
    const shading = waterShading(meshOf(layer));
    expect(shading).toHaveLength(24);
    expect(shading.slice(0, 12)).toEqual(new Array(12).fill(0));
    expect(shading.slice(12, 14)).toEqual([1, 1]);
    layer.destroy();
    source.destroy();
  });

  it('keeps the water shading off a land transition overlaid on water', () => {
    const source = new BufferImageSource({ resource: new Uint8Array(64 * 64 * 4), width: 64, height: 64 });
    const tile = { pageKey: 'ground', coordsA: [0, 0, 63, 63, 0, 63], coordsB: [0, 0, 63, 0, 63, 63] };
    const textures = {
      pages: new Map([['ground', source]]),
      cellFor: () => undefined,
      groundFor: () => tile,
      transitionFor: () => ({ pageKey: 'ground', coordsA: [tile.coordsA], coordsB: [tile.coordsB] }),
    };
    // One deep-water cell: a sand overlay on triangle A, a water overlay on triangle B (pair 0 of
    // transition types 0 and 1).
    const SAND_PAIR_0 = documentTransition(0);
    const WATER_PAIR_0 = documentTransition(TRANSITION_PAIRS);
    const terrain = {
      width: 1,
      height: 1,
      brightness: [127],
      ground: { patterns: ['block water 01'], a: [0], b: [0] },
      transitions: {
        types: ['sand 1', 'water bright 1'],
        a1: [SAND_PAIR_0],
        b1: [WATER_PAIR_0],
        a2: [NO_OVERLAY],
        b2: [NO_OVERLAY],
      },
    };
    const layer = new TerrainLayer();
    layer.set(terrain, textures);
    // The base and the overlay share one mesh: the overlay's two triangles follow the base's.
    expect(waterShading(meshOf(layer)).slice(-12)).toEqual([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
    layer.destroy();
    source.destroy();
  });

  it('leaves mipmapped materials on hardware sampling', () => {
    const source = new BufferImageSource({
      resource: new Uint8Array(16),
      width: 2,
      height: 2,
      autoGenerateMipmaps: true,
    });
    const layer = new TerrainLayer();
    layer.setEnhancedSampling(true);
    layer.set(
      { width: 1, height: 1, typeIds: [0] },
      {
        pages: new Map([['own', source]]),
        cellFor: () => ({ pageKey: 'own', rect: { x: 0, y: 0, w: 1, h: 1 } }),
      },
    );
    expect(meshOf(layer).shader?.resources.sampling.uniforms.uManualSampling).toBe(0);
    layer.destroy();
    source.destroy();
  });
});

describe('terrain page merging', () => {
  it('draws the pages of a chunk in one mesh, each triangle naming its page in paint order', () => {
    const page = (): BufferImageSource =>
      new BufferImageSource({ resource: new Uint8Array(64 * 64 * 4), width: 64, height: 64 });
    const sources = [page(), page()];
    const layer = new TerrainLayer();
    layer.set(
      { width: 3, height: 1, typeIds: [1, 0, 1], brightness: [127, 127, 127] },
      {
        pages: new Map(sources.map((source, i) => [`ground${i}`, source])),
        cellFor: (typeId: number) => ({ pageKey: `ground${typeId}`, rect: { x: 0, y: 0, w: 63, h: 63 } }),
      },
    );
    expect(layer.blocks.children[0]?.children).toHaveLength(1);
    const mesh = meshOf(layer);
    // Batches keep first-seen order: page 1's cells (0 and 2), then page 0's, six vertices a cell, each
    // naming its page's layer, numbered as the map first saw them.
    const cells = mesh.geometry.getBuffer('aCell').data;
    expect(Array.from(cells).filter((_, i) => i % CELL_FIELDS === CELL_LAYER)).toEqual([
      ...Array<number>(12).fill(0),
      ...Array<number>(6).fill(1),
    ]);
    const array = mesh.shader?.resources.uPages;
    expect(array instanceof GroundPageArray ? array.pages : []).toEqual([sources[1], sources[0]]);
    layer.destroy();
    for (const source of sources) source.destroy();
  });
});
