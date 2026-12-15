import { Mesh, Texture, type TextureSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { TILE_HALF_W } from '../../../src/data/projection/index.js';
import {
  cellsNearNode,
  type HalfTriangle,
  halfTrianglesA,
  halfTrianglesB,
  type NodeXY,
  ROAD_GROUND_PATTERN,
  ROAD_TRANSITIONS,
  roadKindsIn,
  roadPaintOf,
  roadTransitionsOf,
  roadVariant,
  triangleANodes,
  triangleBNodes,
  triangleRoadNodes,
} from '../../../src/data/terrain/index.js';
import { BlockDraw } from '../../../src/gpu/terrain/block-draw.js';
import { TERRAIN_CHUNK_TILES } from '../../../src/gpu/terrain/geometry.js';
import { TerrainLayer } from '../../../src/gpu/terrain/index.js';
import { SHADED_ROAD_SOURCE, SHADED_TERRAIN_SOURCE } from '../../../src/gpu/terrain/shading.js';
import type { TerrainTextureSet } from '../../../src/gpu/terrain/textures.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

/** A node's column in the original's frame, where odd rows sit half a node right. */
function frameX([hx, hy]: NodeXY): number {
  return hx + (hy % 2 === 1 ? 0.5 : 0);
}

const CELLS: readonly (readonly [number, number])[] = [
  [2, 2],
  [2, 3],
  [5, 4],
  [0, 1],
];

describe('road half triangles', () => {
  for (const [name, halves, corners] of [
    ['A', halfTrianglesA, triangleANodes],
    ['B', halfTrianglesB, triangleBNodes],
  ] as const) {
    it(`put each of triangle ${name}'s half-triangle nodes where its corner weights place it`, () => {
      for (const [col, row] of CELLS) {
        const c = corners(col, row);
        for (const half of halves(col, row)) {
          for (const [i, w] of half.weights.entries()) {
            const node = half.nodes[i] as NodeXY;
            const x = w[0] * frameX(c[0]) + w[1] * frameX(c[1]) + w[2] * frameX(c[2]);
            const y = w[0] * c[0][1] + w[1] * c[1][1] + w[2] * c[2][1];
            expect([frameX(node), node[1]]).toEqual([x, y]);
          }
        }
      }
    });

    it(`split triangle ${name} into four halves over its six road nodes`, () => {
      const which = name === 'A' ? 'a' : 'b';
      for (const [col, row] of CELLS) {
        const spanned = new Set(halves(col, row).flatMap((h) => h.nodes.map(([x, y]) => `${x},${y}`)));
        const listed = new Set(triangleRoadNodes(col, row, which).map(([x, y]) => `${x},${y}`));
        expect(spanned).toEqual(listed);
        expect(listed.size).toBe(6);
      }
    });
  }

  it('finds every triangle a node is a corner of among its nearby cells', () => {
    const size = 8;
    for (let hy = 2; hy < 2 * size - 2; hy++) {
      for (let hx = 2; hx < 2 * size - 2; hx++) {
        const near = new Set(cellsNearNode(hx, hy).map(([c, r]) => `${c},${r}`));
        for (let row = 0; row < size; row++) {
          for (let col = 0; col < size; col++) {
            const touches = (['a', 'b'] as const).some((which) =>
              triangleRoadNodes(col, row, which).some(([x, y]) => x === hx && y === hy),
            );
            if (touches) expect(near.has(`${col},${row}`)).toBe(true);
          }
        }
      }
    }
  });
});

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

  it('gives a node a fixed variant and uses both across nodes', () => {
    const variants = new Set(Array.from({ length: 64 }, (_, id) => roadVariant(id)));
    expect(variants).toEqual(new Set([0, 1]));
    expect(roadVariant(1234)).toBe(roadVariant(1234));
  });
});

describe('roadKindsIn', () => {
  it('lists the road patterns of a word after the stone road that hold both transitions', () => {
    const earth = `${ROAD_GROUND_PATTERN} earth`;
    const sand = `${ROAD_GROUND_PATTERN} sand`;
    const transitions = new Set([
      ...ROAD_TRANSITIONS,
      ...roadTransitionsOf(earth),
      roadTransitionsOf(sand)[0],
    ]);
    expect(roadKindsIn([ROAD_GROUND_PATTERN, 'meadow 01', earth, sand], transitions)).toEqual([earth]);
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
    const pageKey = roadPage(name, ROAD_TRANSITIONS, roadTransitionsOf(EARTH));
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
/** A weather cover texel: wet, snow, dust and rain falling. */
const COVER_TEXEL_BYTES = 4;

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
/** Past the first block's box, which reaches a tile and a half beyond its last column. */
const PAST_FIRST_BLOCK = {
  minX: (2 * TERRAIN_CHUNK_TILES + 2) * TILE_HALF_W,
  minY: -1e6,
  maxX: 1e6,
  maxY: 1e6,
};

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

  it('draws the shown road blocks in their child order, a block meshed again last', () => {
    const layer = new TerrainLayer();
    layer.set(grid, roadTextures);
    const draw = layer.roadContainer.children.find((child) => child instanceof BlockDraw);
    if (draw === undefined) throw new Error('no road draw');
    const drawn = (): void =>
      expect(draw.shown()).toEqual(layer.roadBlocks.children.filter((block) => block.visible));
    change(layer, [4 * NODE_WIDTH + 100]);
    change(layer, [4 * NODE_WIDTH + 4]);
    drawn();
    change(layer, [4 * NODE_WIDTH + 102]);
    expect(draw.shown().length).toBe(2);
    drawn();
    for (const view of [FIRST_BLOCK, EVERYWHERE, PAST_FIRST_BLOCK, EVERYWHERE]) {
      layer.cull(view);
      drawn();
    }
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

  it('follows the ground onto a resized weather cover', () => {
    const layer = new TerrainLayer();
    layer.set({ ...grid, brightness: grid.typeIds.map(() => 127) }, roadTextures);
    change(layer, [4 * NODE_WIDTH + 4]);
    const road = layer.roadBlocks.children[0]?.children.find((child) => child instanceof Mesh);
    if (road === undefined) throw new Error('Missing road mesh');
    const sectorsX = 3;
    const sectorsY = 2;
    layer.setWeatherCover(new Uint8Array(sectorsX * sectorsY * COVER_TEXEL_BYTES), sectorsX, sectorsY);
    const cover = road.shader?.resources.uCoverTex as TextureSource;
    expect(cover.destroyed).toBe(false);
    expect([cover.width, cover.height]).toEqual([sectorsX, sectorsY]);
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
