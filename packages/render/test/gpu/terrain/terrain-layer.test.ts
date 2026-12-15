import { TRANSITION_PAIRS } from '@open-northland/data';
import { documentTransition, NO_OVERLAY } from '@open-northland/map-format';
import { Buffer, BufferImageSource, type Container, Mesh, type TextureSource } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { TILE_HALF_H, TILE_HALF_W } from '../../../src/data/projection/index.js';
import type { SceneTerrain } from '../../../src/data/scene/index.js';
import {
  type CellBox,
  cellNode,
  growBox,
  makeElevationField,
  NO_WATER,
  ROAD_GROUND_PATTERN,
  ROAD_TRANSITIONS,
} from '../../../src/data/terrain/index.js';
import { TERRAIN_CHUNK_TILES, type TerrainEdit, TerrainLayer } from '../../../src/gpu/terrain/index.js';
import { GroundPageArray } from '../../../src/gpu/terrain/page-arrays.js';
import type { TerrainTextureSet } from '../../../src/gpu/terrain/textures.js';
import { attributeValues, CELL_RECORD, vertexUVs } from '../../support/ground-vertices.js';
import { useHeadlessShaderContext } from '../../support/shader-context.js';

useHeadlessShaderContext();

/** Three blocks each way, the last ones short. */
const WIDTH = 2 * TERRAIN_CHUNK_TILES + 6;
const HEIGHT = 2 * TERRAIN_CHUNK_TILES + 4;
const PAGE_SIZE = 64;
const UV = [0, 0, PAGE_SIZE - 1, PAGE_SIZE - 1, 0, PAGE_SIZE - 1];

const MEADOW = 0;
const MEADOW_DARK = 1;
const DEEP = 2;
const SHALLOW = 3;
/** A name the texture set does not know: its triangles draw flat, their tint baking the cell's shade. */
const LOST = 4;
const PATTERNS = [
  'block meadow 00',
  'block meadow 01',
  'block water 01',
  'block water shallow 02',
  'gone 99',
];
const PAGE_OF: Readonly<Record<string, string>> = {
  [PATTERNS[MEADOW] ?? '']: 'meadow',
  [PATTERNS[MEADOW_DARK] ?? '']: 'meadow dark',
  [PATTERNS[DEEP] ?? '']: 'water',
  [PATTERNS[SHALLOW] ?? '']: 'water',
  'block sand 03': 'sand',
  [ROAD_GROUND_PATTERN]: 'road',
};
const TRANSITIONS = ['meadow edge', 'water edge'];
const TRANSITION_PAGES = new Set([...TRANSITIONS, ...ROAD_TRANSITIONS]);
const HILL = { col: 20, row: 22, peak: 90, fallPerCell: 4 };
const LAKE = { col: 50, row: 45, radius: 9 };
const BRIGHTNESS_BASE = 110;
const BRIGHTNESS_SPREAD = 35;

const pages = new Map<string, TextureSource>(
  ['meadow', 'meadow dark', 'water', 'sand', 'edges', 'road'].map((key) => [
    key,
    new BufferImageSource({
      resource: new Uint8Array(PAGE_SIZE * PAGE_SIZE * 4),
      width: PAGE_SIZE,
      height: PAGE_SIZE,
    }),
  ]),
);
const pageName = new Map([...pages].map(([key, source]) => [source, key]));
/** A page's place in {@link pages}, -1 for none. */
/** Fields of a vertex's `aCell`. */
const CELL_FIELDS = 4;
const pageNumber = (page: TextureSource | undefined): number =>
  page === undefined ? -1 : [...pages.values()].indexOf(page);
/** Each typeId's flat colour is its own. */
const FALLBACK_COLOUR = 0x102030;

const textures: TerrainTextureSet = {
  pages,
  cellFor: (typeId) => ({
    pageKey: 'meadow',
    rect: { x: 0, y: 0, w: 8, h: 8 },
    fallbackColour: FALLBACK_COLOUR + typeId,
  }),
  groundFor: (name) => {
    const pageKey = PAGE_OF[name];
    return pageKey === undefined ? undefined : { pageKey, coordsA: UV, coordsB: UV };
  },
  transitionFor: (name) => {
    if (!TRANSITION_PAGES.has(name)) return undefined;
    const pairs = Array.from({ length: TRANSITION_PAIRS }, () => UV);
    return { pageKey: 'edges', coordsA: pairs, coordsB: pairs };
  },
};

/** A deterministic scramble of a cell index. */
const scramble = (i: number): number => (Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) >>> 13) & 0xffff;

interface Lanes {
  readonly ground: { readonly patterns: string[]; readonly a: number[]; readonly b: number[] };
  readonly transitions: {
    readonly types: string[];
    readonly a1: number[];
    readonly b1: number[];
    readonly a2: number[];
    readonly b2: number[];
  };
  readonly elevation: number[];
  readonly brightness: number[];
}

interface MapLanes {
  readonly lake: boolean;
  /** Cells of the last block column that draw the unknown pattern. */
  readonly lost: boolean;
}

/** A map with a hill, two meadow pages, overlays on both layers, and optionally a lake and lost cells. */
function lanesOf({ lake, lost }: MapLanes): Lanes {
  const cells = WIDTH * HEIGHT;
  const lanes: Lanes = {
    ground: { patterns: [...PATTERNS], a: [], b: [] },
    transitions: { types: [...TRANSITIONS], a1: [], b1: [], a2: [], b2: [] },
    elevation: [],
    brightness: [],
  };
  for (let i = 0; i < cells; i++) {
    const col = i % WIDTH;
    const row = Math.floor(i / WIDTH);
    const s = scramble(i);
    const inLake = lake && Math.hypot(col - LAKE.col, row - LAKE.row) < LAKE.radius;
    const pattern = inLake
      ? s % 3 === 0
        ? SHALLOW
        : DEEP
      : lost && col >= 2 * TERRAIN_CHUNK_TILES
        ? LOST
        : s % 2;
    lanes.ground.a.push(pattern);
    lanes.ground.b.push(s % 7 === 0 && !inLake ? MEADOW_DARK : pattern);
    const overlay = (salt: number): number =>
      (s >> salt) % 5 === 0
        ? documentTransition(((s >> (salt + 3)) % 2) * TRANSITION_PAIRS + ((s >> salt) % TRANSITION_PAIRS))
        : NO_OVERLAY;
    lanes.transitions.a1.push(overlay(1));
    lanes.transitions.b1.push(overlay(2));
    lanes.transitions.a2.push(overlay(3));
    lanes.transitions.b2.push(overlay(4));
    const border = col === 0 || row === 0 || col === WIDTH - 1 || row === HEIGHT - 1;
    lanes.elevation.push(
      border
        ? 0
        : Math.max(0, Math.round(HILL.peak - HILL.fallPerCell * Math.hypot(col - HILL.col, row - HILL.row))),
    );
    lanes.brightness.push(BRIGHTNESS_BASE + (s % BRIGHTNESS_SPREAD));
  }
  return lanes;
}

const sceneOf = (lanes: Lanes): SceneTerrain => ({ width: WIDTH, height: HEIGHT, ...lanes });

/** A layer drawing `lanes` from scratch, as a map load does. */
function fullSet(lanes: Lanes): TerrainLayer {
  const layer = new TerrainLayer();
  layer.set(sceneOf(lanes), textures, makeElevationField(lanes.elevation, WIDTH, HEIGHT));
  return layer;
}

const cellsOf = (box: CellBox): number[] => {
  const out: number[] = [];
  for (let row = box.minRow; row <= box.maxRow; row++)
    for (let col = box.minCol; col <= box.maxCol; col++) out.push(row * WIDTH + col);
  return out;
};

/** FNV-1a over the bit patterns of `data`'s f32 values. */
function digest(data: ArrayLike<number>): string {
  const bits = new Uint32Array(Float32Array.from(data).buffer);
  let h = 0x811c9dc5;
  for (const word of bits) h = Math.imul(h ^ word, 0x01000193) >>> 0;
  return `${data.length}:${h.toString(16)}`;
}

function meshesOf(block: Container): Mesh[] {
  return block.children.filter((child): child is Mesh => child instanceof Mesh);
}

/** A cull that shows every block, so each block an edit left to re-mesh is meshed. */
function showAll(layer: TerrainLayer): void {
  layer.cull({ minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity });
}

/** Every block's meshes in paint order, each block shown: tint, page, and a digest of each vertex
 *  attribute. A layer is numbered by the map's first sight of its page, so each vertex's page is
 *  digested by name. */
function blockGeometry(layer: TerrainLayer): string[][] {
  showAll(layer);
  return layer.blocks.children.map((block) =>
    meshesOf(block).map((mesh) => {
      const { geometry } = mesh;
      const array = mesh.shader?.resources.uPages;
      const layers = array instanceof GroundPageArray ? array.pages : [];
      // A record is numbered by the map's first sight of its UVs, so each vertex's is digested by what it
      // reads, its page by name.
      const read = vertexUVs(mesh).flatMap((vertex) => [
        ...vertex.uv,
        ...vertex.box,
        pageNumber(layers[vertex.layer]),
      ]);
      const attributes = Object.keys(geometry.attributes)
        .sort()
        .map((name) => {
          const data = attributeValues(geometry, name);
          const values = name === 'aCell' ? data.filter((_, i) => i % CELL_FIELDS !== CELL_RECORD) : data;
          return `${name}=${digest(values)}`;
        });
      attributes.push(`uvs=${digest(read)}`);
      return [mesh.tint, pageName.get(mesh.texture.source) ?? 'white', ...attributes].join(' ');
    }),
  );
}

/** The texture `name` the shaded ground's shaders bind. */
function groundTexture(layer: TerrainLayer, name: string): BufferImageSource | undefined {
  return layer.blocks.children
    .flatMap(meshesOf)
    .map((mesh) => mesh.shader?.resources[name] as BufferImageSource | undefined)
    .find((source) => source !== undefined);
}

/** Each lane the region path keeps beside the meshes: the shading texture and field, the lift texture,
 *  and the water field. */
function laneState(layer: TerrainLayer): unknown {
  const lane = groundTexture(layer, 'uBrightnessTex');
  const lifts = groundTexture(layer, 'uLift');
  const water = layer.waterField();
  const shade: number[] = [];
  const nodes: number[] = [];
  for (let row = 0; row < HEIGHT; row++) {
    for (let col = 0; col < WIDTH; col++) {
      shade.push(layer.brightnessField().brightnessAt(col, row));
      const [hx, hy] = cellNode(col, row);
      nodes.push(water.wave(hx, hy), water.surface(hx, hy), water.deep(hx, hy), water.shore(hx, hy));
    }
  }
  const texels = (lane?.resource as Uint8Array | undefined) ?? [];
  const lift = (lifts?.resource as Uint8Array | undefined) ?? [];
  return { texture: digest(texels), lift: digest(lift), shade: digest(shade), water: digest(nodes) };
}

/** Which blocks a sweep of thin views across the map shows, so a cull box that differs shows. */
function cullSweep(layer: TerrainLayer): boolean[] {
  const shown: boolean[] = [];
  const right = (2 * WIDTH + 2) * TILE_HALF_W;
  for (let y = -2 * HILL.peak * TILE_HALF_H; y < (HEIGHT + 1) * TILE_HALF_H; y += TILE_HALF_H / 4) {
    layer.cull({ minX: 0, maxX: right, minY: y, maxY: y + 1 });
    for (const block of layer.blocks.children) shown.push(block.visible);
  }
  return shown;
}

/** The road meshes of every block, in no particular order: a block's roads mesh when a cull shows it. */
function roadGeometry(layer: TerrainLayer): string[] {
  showAll(layer);
  return layer.roadBlocks.children
    .map((block) =>
      meshesOf(block)
        .map((mesh) => digest(mesh.geometry.getBuffer('aPosition').data))
        .join(' '),
    )
    .sort();
}

/** A disc of `radius` cells around (col, row) raised by `rise`, the edited box returned. */
function raise(lanes: Lanes, col: number, row: number, radius: number, rise: number): CellBox {
  const disc = { minCol: col - radius, maxCol: col + radius, minRow: row - radius, maxRow: row + radius };
  const box = growBox(disc, 0, WIDTH, HEIGHT);
  for (const cell of cellsOf(box)) {
    const d = Math.hypot((cell % WIDTH) - col, Math.floor(cell / WIDTH) - row);
    if (d <= radius)
      lanes.elevation[cell] = (lanes.elevation[cell] ?? 0) + Math.round(rise * (1 - d / (radius + 1)));
  }
  return box;
}

/** The box's cells painted with `pattern` on both triangles, their overlays cleared. */
function paint(lanes: Lanes, box: CellBox, pattern: number): void {
  for (const cell of cellsOf(box)) {
    lanes.ground.a[cell] = pattern;
    lanes.ground.b[cell] = pattern;
    lanes.transitions.a1[cell] = NO_OVERLAY;
    lanes.transitions.b1[cell] = NO_OVERLAY;
    lanes.transitions.a2[cell] = NO_OVERLAY;
    lanes.transitions.b2[cell] = NO_OVERLAY;
  }
}

/** The edit applied to a layer drawing `lanes` and to a fresh full set, with what each draws. */
function edited(map: MapLanes, edit: TerrainEdit, change: (lanes: Lanes) => CellBox) {
  const lanes = lanesOf(map);
  const region = fullSet(lanes);
  region.updateRegion(change(lanes), edit);
  return { region, full: fullSet(lanes), lanes };
}

describe('TerrainLayer meshed as a cull shows its blocks', () => {
  const lazySet = (lanes: Lanes): TerrainLayer => {
    const layer = new TerrainLayer();
    layer.set(sceneOf(lanes), textures, makeElevationField(lanes.elevation, WIDTH, HEIGHT), 'whenShown');
    return layer;
  };
  const meshedBlocks = (layer: TerrainLayer): number =>
    layer.blocks.children.filter((block) => meshesOf(block).length > 0).length;

  it('meshes a block only once a cull shows it, and then as a set that meshes every block at once', () => {
    const lanes = lanesOf({ lake: true, lost: false });
    const lazy = lazySet(lanes);
    expect(meshedBlocks(lazy)).toBe(0);
    lazy.cull({ minX: 0, maxX: 1, minY: 0, maxY: 1 });
    expect(meshedBlocks(lazy)).toBe(1);
    expect(blockGeometry(lazy)).toEqual(blockGeometry(fullSet(lanes)));
  });

  it('meshes a block an edit reached before any cull showed it as the edited lanes', () => {
    const lanes = lanesOf({ lake: true, lost: false });
    const lazy = lazySet(lanes);
    const box = { minCol: 5, maxCol: 8, minRow: 5, maxRow: 8 };
    paint(lanes, box, MEADOW_DARK);
    lazy.updateRegion(box, 'ground');
    // Centred on a block corner, the raise reaches four blocks, and it lifts the map's highest ground.
    lazy.updateRegion(raise(lanes, TERRAIN_CHUNK_TILES, TERRAIN_CHUNK_TILES, 5, 2 * HILL.peak), 'height');
    const full = fullSet(lanes);
    expect(blockGeometry(lazy)).toEqual(blockGeometry(full));
    expect(cullSweep(lazy)).toEqual(cullSweep(full));
  });
});

describe('TerrainLayer page uploads', () => {
  it('has a page uploaded once a cull shows a block drawing it, the map meshed at once or not', () => {
    const wanted: number[] = [];
    const want = vi
      .spyOn(GroundPageArray.prototype, 'want')
      .mockImplementation((layers: Iterable<number>) => void wanted.push(...layers));
    try {
      const layer = fullSet(lanesOf({ lake: true, lost: false }));
      expect(wanted).toEqual([]);
      layer.cull({ minX: 0, maxX: 1, minY: 0, maxY: 1 });
      const [first] = layer.blocks.children;
      const drawn = new Set(
        (first === undefined ? [] : meshesOf(first)).flatMap((mesh) =>
          vertexUVs(mesh).map((vertex) => vertex.layer),
        ),
      );
      expect(new Set(wanted)).toEqual(drawn);
    } finally {
      want.mockRestore();
    }
  });
});

describe('TerrainLayer.updateRegion', () => {
  it('lifts the ground of a height edit to what a full set of the edited map draws', () => {
    // Centred on a block corner, the edit reaches four blocks, and it lifts the map's highest ground.
    const { region, full } = edited({ lake: true, lost: false }, 'height', (lanes) =>
      raise(lanes, TERRAIN_CHUNK_TILES, TERRAIN_CHUNK_TILES, 5, 2 * HILL.peak),
    );
    expect(blockGeometry(region)).toEqual(blockGeometry(full));
    expect(laneState(region)).toEqual(laneState(full));
    expect(cullSweep(region)).toEqual(cullSweep(full));
  });

  it('re-meshes the blocks of a height edit whose flat triangles bake the shade it changed', () => {
    const { region, full } = edited({ lake: false, lost: true }, 'height', (lanes) =>
      // The edit starts on the last block column, whose lost cells bake their shade; the triangles of
      // the column before it, in the next block, reach its nodes.
      raise(lanes, 2 * TERRAIN_CHUNK_TILES + 3, 10, 3, 40),
    );
    expect(blockGeometry(region)).toEqual(blockGeometry(full));
    expect(laneState(region)).toEqual(laneState(full));
  });

  it('re-meshes the blocks a ground edit reaches to what a full set of the edited map builds', () => {
    const { region, full } = edited({ lake: true, lost: true }, 'ground', (lanes) => {
      // One cell short of the blocks above and to the left: the water around the box reaches them.
      const first = TERRAIN_CHUNK_TILES + 1;
      const box = { minCol: first, maxCol: first + 6, minRow: first, maxRow: first + 6 };
      paint(lanes, box, DEEP);
      // Water writes ground and height together.
      raise(lanes, first + 3, first + 3, 2, 30);
      return box;
    });
    expect(blockGeometry(region)).toEqual(blockGeometry(full));
    expect(laneState(region)).toEqual(laneState(full));
  });

  it('draws a pattern the edit added to the dictionary, and a land map its first water', () => {
    const { region, full, lanes } = edited({ lake: false, lost: false }, 'ground', (lanes) => {
      lanes.ground.patterns.push('block sand 03');
      const sand = { minCol: 4, maxCol: 9, minRow: 4, maxRow: 9 };
      paint(lanes, sand, lanes.ground.patterns.length - 1);
      return sand;
    });
    expect(region.waterField()).toBe(NO_WATER);
    expect(blockGeometry(region)).toEqual(blockGeometry(full));
    const pond = { minCol: 40, maxCol: 44, minRow: 12, maxRow: 15 };
    paint(lanes, pond, DEEP);
    region.updateRegion(pond, 'ground');
    const fresh = fullSet(lanes);
    expect(region.waterField()).not.toBe(NO_WATER);
    expect(blockGeometry(region)).toEqual(blockGeometry(fresh));
    expect(laneState(region)).toEqual(laneState(fresh));
  });

  it('lays the roads over an edit as a full set of the edited map does, on blocks shown after it', () => {
    const lanes = lanesOf({ lake: false, lost: false });
    // A road along row 30 across the seam of the first two block columns.
    const road = Array.from({ length: 16 }, (_, i) => {
      const [hx, hy] = cellNode(TERRAIN_CHUNK_TILES - 8 + i, 30);
      return hy * 2 * WIDTH + hx;
    });
    const region = fullSet(lanes);
    region.updateRoads({ added: road, removed: [] });
    // Every block under the road hidden while the edit runs.
    region.cull({ minX: 0, maxX: 1, minY: 0, maxY: 1 });
    const box = { minCol: TERRAIN_CHUNK_TILES - 2, maxCol: TERRAIN_CHUNK_TILES + 2, minRow: 28, maxRow: 32 };
    for (const [edit, rise] of [
      ['ground', 20],
      ['height', 15],
    ] as const) {
      raise(lanes, TERRAIN_CHUNK_TILES, 30, 2, rise);
      region.updateRegion(box, edit);
    }
    const full = fullSet(lanes);
    full.updateRoads({ added: road, removed: [] });
    expect(roadGeometry(region)).toEqual(roadGeometry(full));
  });

  it('keeps the tints applied and the cull state on a re-meshed block', () => {
    const lanes = lanesOf({ lake: true, lost: false });
    const tints = new Float32Array(3 * WIDTH * HEIGHT).map((_, i) => 0.5 + (scramble(i) % 5) / 10);
    const region = fullSet(lanes);
    region.applyVertexColors(tints);
    // A view over the first block row: every lower block hidden.
    region.cull({ minX: 0, maxX: 2 * TILE_HALF_W, minY: 0, maxY: 1 });
    const shown = region.blocks.children.map((block) => block.visible);
    const box = { minCol: 30, maxCol: 34, minRow: 30, maxRow: 34 };
    paint(lanes, box, MEADOW_DARK);
    region.updateRegion(box, 'ground');
    expect(region.blocks.children.map((block) => block.visible)).toEqual(shown);
    const full = fullSet(lanes);
    full.applyVertexColors(tints);
    expect(blockGeometry(region)).toEqual(blockGeometry(full));
  });

  it('re-meshes a block an edit reached only once a cull shows it, once for every edit before', () => {
    const lanes = lanesOf({ lake: true, lost: false });
    const region = fullSet(lanes);
    // A view over the first block only.
    const first = { minX: 0, maxX: 1, minY: 0, maxY: 1 };
    region.cull(first);
    const blocks = [...region.blocks.children];
    const buffers = blocks.map((block) => meshesOf(block).flatMap((mesh) => mesh.geometry.buffers));
    const box = { minCol: 40, maxCol: 44, minRow: 40, maxRow: 44 };
    for (const pattern of [MEADOW_DARK, DEEP]) {
      paint(lanes, box, pattern);
      region.updateRegion(box, 'ground');
    }
    region.cull(first);
    expect(region.blocks.children).toEqual(blocks);
    const full = fullSet(lanes);
    expect(blockGeometry(region)).toEqual(blockGeometry(full));
    const replaced = blocks.flatMap((block, at) => (region.blocks.children[at] === block ? [] : [at]));
    // The box and the water around it lie in one block, whose old meshes go with their buffers.
    expect(replaced).toHaveLength(1);
    const freed = replaced.flatMap((at) => buffers[at] ?? []);
    expect(freed.length).toBeGreaterThan(0);
    expect(freed.filter((buffer) => !buffer.destroyed)).toEqual([]);
  });

  it('binds a re-meshed block to the weather cover the others read after the cover grid grew', () => {
    const lanes = lanesOf({ lake: true, lost: false });
    const region = fullSet(lanes);
    const sectors = 4;
    region.setWeatherCover(new Uint8Array(sectors * sectors * 4).fill(255), sectors, sectors);
    const box = { minCol: 5, maxCol: 8, minRow: 5, maxRow: 8 };
    paint(lanes, box, MEADOW_DARK);
    region.updateRegion(box, 'ground');
    showAll(region);
    const covers = new Set(
      region.blocks.children.flatMap(meshesOf).flatMap((mesh) => mesh.shader?.resources.uCoverTex ?? []),
    );
    expect([...covers].map((cover: TextureSource) => cover.width)).toEqual([sectors]);
  });

  it('uploads the shading and lift rows a height edit changed, and no vertex', () => {
    const lanes = lanesOf({ lake: false, lost: false });
    const region = fullSet(lanes);
    const lane = groundTexture(region, 'uBrightnessTex');
    const lifts = groundTexture(region, 'uLift');
    const buffers = new Set(
      region.blocks.children.flatMap(meshesOf).flatMap((mesh) => mesh.geometry.buffers),
    );
    const uploads: [string, number, number][] = [];
    const upload = vi.spyOn(BufferImageSource.prototype, 'update').mockImplementation(function (
      this: BufferImageSource,
      start = 0,
      end = Number.POSITIVE_INFINITY,
    ) {
      if (this === lane) uploads.push(['lane', start, end]);
      if (this === lifts) uploads.push(['lift', start, end]);
    });
    const vertexUploads = vi.spyOn(Buffer.prototype, 'update');
    const box = raise(lanes, 40, 40, 3, 20);
    region.updateRegion(box, 'height');
    showAll(region);
    upload.mockRestore();
    // The hillshade reaches one row either side of the edit; the lifts change on its own rows.
    const rowTexels = lane?.width ?? 0;
    const liftRow = lifts?.width ?? 0;
    expect(uploads).toEqual([
      ['lift', box.minRow * liftRow, (box.maxRow + 1) * liftRow],
      ['lane', (box.minRow - 1) * rowTexels, (box.maxRow + 2) * rowTexels],
    ]);
    expect(
      vertexUploads.mock.contexts.filter((buffer) => buffer instanceof Buffer && buffers.has(buffer)),
    ).toEqual([]);
    vertexUploads.mockRestore();
  });

  it("frees the page views of the blocks it re-meshes, so a page's listeners do not pile up", () => {
    const lanes = lanesOf({ lake: true, lost: true });
    const region = fullSet(lanes);
    const listeners = (): number[] => [...pages.values()].map((page) => page.listenerCount('resize'));
    const settled = listeners();
    const box = { minCol: 5, maxCol: 8, minRow: 5, maxRow: 8 };
    for (const pattern of [MEADOW_DARK, DEEP, MEADOW, LOST]) {
      paint(lanes, box, pattern);
      region.updateRegion(box, 'ground');
      showAll(region);
    }
    expect(listeners()).toEqual(settled);
  });

  it('leaves no listener on the pages it drew once the map is gone', () => {
    const listeners = (): number[] =>
      [...pages.values()].map((page) => page.listenerCount('change') + page.listenerCount('resize'));
    const before = listeners();
    const lanes = lanesOf({ lake: true, lost: true });
    const region = fullSet(lanes);
    const box = { minCol: 5, maxCol: 8, minRow: 5, maxRow: 8 };
    paint(lanes, box, SHALLOW);
    region.updateRegion(box, 'ground');
    showAll(region);
    region.destroy();
    expect(listeners()).toEqual(before);
  });

  it('refuses a map without a brightness lane', () => {
    const { brightness: _, ...unlit } = sceneOf(lanesOf({ lake: false, lost: false }));
    const layer = new TerrainLayer();
    layer.set(unlit, textures);
    expect(() => layer.updateRegion({ minCol: 1, maxCol: 2, minRow: 1, maxRow: 2 }, 'height')).toThrow();
  });
});
