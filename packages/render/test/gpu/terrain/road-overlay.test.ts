import { Mesh, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  type HalfTriangle,
  halfTrianglesA,
  type NodeXY,
  ROAD_GROUND_PATTERN,
  roadPaintOf,
  roadTransitionsOf,
  roadVariant,
} from '../../../src/data/terrain/index.js';
import { TerrainLayer } from '../../../src/gpu/terrain/index.js';
import { SHADED_ROAD_SOURCE, SHADED_TERRAIN_SOURCE } from '../../../src/gpu/terrain/shading.js';
import type { TerrainTextureSet } from '../../../src/gpu/terrain/textures.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

describe('roadPaintOf', () => {
  const [top] = halfTrianglesA(2, 2) as readonly HalfTriangle[];
  if (top === undefined) throw new Error('expected a half triangle');
  const idOf = ([hx, hy]: NodeXY): number => hy * 100 + hx;
  const roadOver =
    (nodes: readonly NodeXY[]) =>
    (hx: number, hy: number): number | undefined =>
      nodes.some(([x, y]) => x === hx && y === hy) ? idOf([hx, hy]) : undefined;

  it('paints nothing off the road and the whole road ground under three road corners', () => {
    expect(roadPaintOf(top, roadOver([])).kind).toBe('none');
    expect(roadPaintOf(top, roadOver(top.nodes)).kind).toBe('ground');
  });

  it("picks the pair opaque at exactly the road corners, in the first road corner's variant", () => {
    const [apex, se, sw] = top.nodes;
    // Pair 5 of `coordsA` is opaque at its first point only, pair 1 at its first two, pair 4 at its last.
    expect(roadPaintOf(top, roadOver([apex]))).toEqual({
      kind: 'edge',
      node: idOf(apex),
      variant: roadVariant(idOf(apex)),
      pair: 5,
    });
    expect(roadPaintOf(top, roadOver([apex, se]))).toEqual({
      kind: 'edge',
      node: idOf(apex),
      variant: roadVariant(idOf(apex)),
      pair: 1,
    });
    expect(roadPaintOf(top, roadOver([sw]))).toEqual({
      kind: 'edge',
      node: idOf(sw),
      variant: roadVariant(idOf(sw)),
      pair: 4,
    });
  });
});

const PAGE = 'road-page';
const EARTH_PAGE = 'earth-road-page';
const EARTH = `${ROAD_GROUND_PATTERN} earth`;
const PAIRS = 6;
const coordsTuple = [0, 0, 63, 63, 0, 63];
/** The page of a road pattern or transition: the stone road's, the earth road's, or none. */
const roadPage = (name: string, stone: readonly string[], earth: readonly string[]): string | undefined =>
  stone.includes(name) ? PAGE : earth.includes(name) ? EARTH_PAGE : undefined;
const roadTextures: TerrainTextureSet = {
  pages: new Map([
    [PAGE, Texture.WHITE.source],
    [EARTH_PAGE, Texture.EMPTY.source],
  ]),
  cellFor: () => ({ pageKey: PAGE, rect: { x: 0, y: 0, w: 1, h: 1 } }),
  groundFor: (name) => {
    const pageKey = roadPage(name, [ROAD_GROUND_PATTERN], [EARTH]);
    return pageKey === undefined ? undefined : { pageKey, coordsA: coordsTuple, coordsB: coordsTuple };
  },
  transitionFor: (name) => {
    const pageKey = roadPage(name, roadTransitionsOf(ROAD_GROUND_PATTERN), roadTransitionsOf(EARTH));
    return pageKey === undefined
      ? undefined
      : {
          pageKey,
          coordsA: Array.from({ length: PAIRS }, () => coordsTuple),
          coordsB: Array.from({ length: PAIRS }, () => coordsTuple),
        };
  },
};

const WIDTH = 70;
const HEIGHT = 4;
const grid = { width: WIDTH, height: HEIGHT, typeIds: Array.from({ length: WIDTH * HEIGHT }, () => 0) };
const NODE_WIDTH = 2 * WIDTH;
/** A road kind lane value naming no kind: the stone road. */
const STONE = 0xffff;

/** The pages the road overlay's meshes draw from, each once, sorted. */
function roadPages(layer: TerrainLayer): string[] {
  const sources = new Map([
    [Texture.WHITE.source, PAGE],
    [Texture.EMPTY.source, EARTH_PAGE],
  ]);
  const pages = new Set<string>();
  for (const chunk of layer.roadBlocks.children)
    for (const child of chunk.children)
      if (child instanceof Mesh) pages.add(sources.get(child.texture.source) ?? 'unknown');
  return [...pages].sort();
}

/** Triangle counts of the road overlay's populated chunks. */
function roadTriangles(layer: TerrainLayer): number[] {
  return layer.roadBlocks.children.map((chunk) =>
    chunk.children
      .filter((child): child is Mesh => child instanceof Mesh)
      .reduce((sum, mesh) => sum + mesh.geometry.vertexCount / 3, 0),
  );
}

/** A viewport over the whole test map, one over its first block alone, and one over the blocks after it. */
const EVERYWHERE = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };
const FIRST_BLOCK = { minX: 0, minY: -1e6, maxX: 500, maxY: 1e6 };
/** Hand `layer` a road change and cull it to `viewport`, which meshes the changed blocks it shows. */
function change(
  layer: TerrainLayer,
  added: readonly number[],
  removed: readonly number[] = [],
  viewport = EVERYWHERE,
): void {
  layer.updateRoads({ added, removed });
  layer.cull(viewport);
}

describe('TerrainLayer roads', () => {
  it('meshes a road node into the half triangles around it, only in its own block', () => {
    const layer = new TerrainLayer();
    layer.set(grid, roadTextures);
    // A cell centre is a corner of six ground triangles and so of six half triangles.
    change(layer, [4 * NODE_WIDTH + 4]);
    expect(roadTriangles(layer)).toEqual([6]);
    change(layer, [], [4 * NODE_WIDTH + 4]);
    expect(roadTriangles(layer)).toEqual([]);
    layer.destroy();
  });

  it('re-meshes only the blocks a change touches', () => {
    const layer = new TerrainLayer();
    layer.set(grid, roadTextures);
    change(layer, [4 * NODE_WIDTH + 4]);
    const before = layer.roadBlocks.children[0];
    change(layer, [4 * NODE_WIDTH + 100]);
    expect(layer.roadBlocks.children[0]).toBe(before);
    expect(roadTriangles(layer)).toEqual([6, 6]);
    layer.destroy();
  });

  it('meshes a road laid in a hidden block only once a cull shows it', () => {
    const layer = new TerrainLayer();
    layer.set(grid, roadTextures);
    change(layer, [4 * NODE_WIDTH + 100], [], FIRST_BLOCK);
    expect(roadTriangles(layer)).toEqual([]);
    layer.cull(EVERYWHERE);
    expect(roadTriangles(layer)).toEqual([6]);
    expect(layer.roadBlocks.children[0]?.visible).toBe(true);
    layer.cull(FIRST_BLOCK);
    expect(layer.roadBlocks.children[0]?.visible).toBe(false);
    layer.destroy();
  });

  it('shades a road like the ground beneath it', () => {
    const layer = new TerrainLayer();
    layer.set({ ...grid, brightness: grid.typeIds.map(() => 127) }, roadTextures);
    change(layer, [4 * NODE_WIDTH + 4]);
    const ground = layer.blocks.children[0]?.children.find((child) => child instanceof Mesh);
    const road = layer.roadBlocks.children[0]?.children.find((child) => child instanceof Mesh);
    if (ground === undefined || road === undefined) throw new Error('Missing ground or road mesh');
    expect(road.geometry.getAttribute('aBrightnessUV')).toBeDefined();
    // The road program shades as the ground's: its own vertex stage, the ground's fragment stage.
    expect(SHADED_ROAD_SOURCE.fragment).toBe(SHADED_TERRAIN_SOURCE.fragment);
    expect(road.shader?.resources.uBrightnessTex).toBe(ground.shader?.resources.uBrightnessTex);
    layer.destroy();
  });

  it('draws a road kind from its own pages, frays where two kinds meet, and follows a kind changed in place', () => {
    const kinds = new Uint16Array(NODE_WIDTH * 2 * HEIGHT).fill(STONE);
    const layer = new TerrainLayer();
    layer.set({ ...grid, roadKinds: { names: [EARTH], kinds } }, roadTextures);
    const [west, east] = [4 * NODE_WIDTH + 4, 4 * NODE_WIDTH + 5];
    change(layer, [west, east]);
    const oneKind = roadTriangles(layer);
    expect(roadPages(layer)).toEqual([PAGE]);
    kinds[east] = 0;
    layer.updateRoadKinds({ minHx: 5, maxHx: 5, minHy: 4, maxHy: 4 });
    layer.cull(EVERYWHERE);
    expect(roadPages(layer)).toEqual([EARTH_PAGE, PAGE]);
    // A half triangle over both nodes lays the other kind's edge over its own.
    expect(roadTriangles(layer)[0]).toBeGreaterThan(oneKind[0] ?? 0);
    kinds[east] = STONE;
    layer.updateRoadKinds({ minHx: 5, maxHx: 5, minHy: 4, maxHy: 4 });
    layer.cull(EVERYWHERE);
    expect(roadTriangles(layer)).toEqual(oneKind);
    layer.destroy();
  });

  it('keeps the road set across a map rebuild', () => {
    const layer = new TerrainLayer();
    layer.set(grid, roadTextures);
    change(layer, [4 * NODE_WIDTH + 4]);
    layer.set(grid, roadTextures);
    layer.cull(EVERYWHERE);
    expect(roadTriangles(layer)).toEqual([6]);
    layer.destroy();
  });
});
