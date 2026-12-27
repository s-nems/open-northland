import { describe, expect, it } from 'vitest';
import { buildMinimapCellField } from '../../../src/data/minimap/cells.js';
import {
  changeMinimapObjectCounts,
  minimapFeatureOfGood,
  minimapLanesOfCounts,
  minimapObjectCounts,
  minimapObjectLanes,
} from '../../../src/data/minimap/features.js';
import { MINIMAP_DEPOSIT_KINDS, type MinimapScene, minimapScene } from '../../../src/data/minimap/scene.js';
import {
  changedMinimapTilesOf,
  MINIMAP_TILE_PX,
  rasterizeMinimap,
  rasterizeMinimapRegion,
} from '../../../src/data/minimap/style.js';
import { waterCellFractions } from '../../../src/data/terrain/water.js';

const GREY = 0x808080;
const SAND = 0xc8a060;
const SIZE = 24;
const PX_W = 240;
const PX_H = 160;
function flatScene(overrides: Partial<MinimapScene> = {}): MinimapScene {
  return {
    width: SIZE,
    height: SIZE,
    typeIds: new Array<number>(SIZE * SIZE).fill(0),
    colourOfCell: () => GREY,
    ...overrides,
  };
}

/** Per-cell lane from a function of the cell's column and row. */
function lane(fn: (col: number, row: number) => number): number[] {
  return Array.from({ length: SIZE * SIZE }, (_, i) => fn(i % SIZE, Math.floor(i / SIZE)));
}

describe('minimapObjectLanes', () => {
  const featureOf = (name: string) => minimapFeatureOfGood(name);

  it('bins trees into canopy density and keeps unknown objects out', () => {
    // Cell (5, 6) has its centre node at (2·5 + 0, 2·6).
    const objects = { types: ['wood', 'decor'], placements: [10, 12, 0, 11, 12, 0, 20, 2, 1] };
    const lanes = minimapObjectLanes(SIZE, SIZE, objects, featureOf);
    expect(lanes.forest[6 * SIZE + 5]).toBeGreaterThan(0);
    expect(lanes.forest[1 * SIZE + 10]).toBe(0);
    expect(lanes.depositDensity.every((v) => v === 0)).toBe(true);
  });

  it('names a shared cell after its rarer deposit', () => {
    const objects = { types: ['stone', 'gold'], placements: [8, 8, 0, 9, 8, 1, 8, 9, 0] };
    const lanes = minimapObjectLanes(SIZE, SIZE, objects, featureOf);
    expect(lanes.depositKind[4 * SIZE + 4]).toBe(MINIMAP_DEPOSIT_KINDS.indexOf('gold') + 1);
    expect(lanes.depositDensity[4 * SIZE + 4]).toBeGreaterThan(0);
  });

  it('keeps counts that took changes equal to counts of the changed objects', () => {
    const types = ['wood', 'stone', 'gold'];
    const before = { types, placements: [10, 12, 0, 10, 12, 0, 8, 8, 1, 9, 8, 2, 30, 30, 0] };
    const after = { types, placements: [10, 12, 0, 8, 8, 1, 30, 30, 0, 31, 30, 0, 40, 4, 1] };
    const counts = minimapObjectCounts(SIZE, SIZE, before, featureOf);
    // One tree felled at (10, 12), the gold worked out, a tree planted at (31, 30), stone found at (40, 4).
    const changes = { types, changes: [10, 12, 0, -1, 9, 8, 2, -1, 31, 30, 0, 1, 40, 4, 1, 1] };
    changeMinimapObjectCounts(counts, changes, featureOf);
    expect(minimapLanesOfCounts(counts)).toEqual(minimapObjectLanes(SIZE, SIZE, after, featureOf));
  });
});

describe('a changed region of the minimap raster', () => {
  const featureOf = (name: string) => minimapFeatureOfGood(name);
  /** Relief, a lake, two grounds and a forest edge: every field term a change of trees moves. */
  const terrain = flatScene({
    elevation: lane((col, row) => 40 + 30 * Math.sin(col / 3) * Math.cos(row / 4)),
    brightness: lane((col, row) => 110 + ((col * 7 + row * 3) % 30)),
    water: lane((col, row) => ((col - 16) ** 2 + (row - 8) ** 2 < 12 ? 1 : 0)),
    colourOfCell: (cell) => (cell % 5 === 0 ? SAND : GREY),
  });
  const STONE = 1;
  /** Trees over the left of the map, less the `felled` cells, and the `[hx, hy, type]` triples of `extra`. */
  const forest = (extra: readonly number[] = [], felled: readonly number[] = []) => ({
    types: ['wood', 'stone'],
    placements: [...lane((col, row) => (col < 9 && row % 3 !== 0 ? 1 : 0))]
      .flatMap((trees, cell) =>
        trees === 0 || felled.includes(cell)
          ? []
          : [2 * (cell % SIZE) + (Math.floor(cell / SIZE) & 1), 2 * Math.floor(cell / SIZE), 0],
      )
      .concat(extra),
  });
  const sceneOf = (objects: ReturnType<typeof forest>) => ({
    ...terrain,
    ...minimapObjectLanes(SIZE, SIZE, objects, featureOf),
  });
  const LAST = SIZE - 1;
  /** A tree planted in the open, one deep in the forest felled and a stone found by the lake. */
  const inside = forest([40, 30, 0, 30, 12, STONE], [4 * SIZE + 4]);
  /** At the map's edges, where the sampler clamps: a tree planted in the first cell and in the last
   *  row and column, and one felled on the left edge. */
  const edges = forest([0, 0, 0, 2 * LAST + 1, 2 * LAST, 0, 2 * LAST + 1, 20, 0], [SIZE]);

  it.each([
    ['inside, supersampled', PX_W, PX_H, inside],
    ['at the edges, supersampled', PX_W, PX_H, edges],
  ])('repaints the tiles a change reaches into the whole new picture, %s', (_case, pxW, pxH, changed) => {
    const before = sceneOf(forest());
    const after = sceneOf(changed);
    const beforeField = buildMinimapCellField(before);
    const afterField = buildMinimapCellField(after);
    const picture = rasterizeMinimap(before, pxW, pxH);
    const change = { box: { minCol: 0, maxCol: LAST, minRow: 0, maxRow: LAST }, before: beforeField };
    const tiles = changedMinimapTilesOf(terrain, change, afterField, pxW, pxH);
    expect(tiles).not.toBeNull();
    const tilesW = Math.ceil(pxW / MINIMAP_TILE_PX);
    let repainted = 0;
    tiles?.forEach((dirty, tile) => {
      if (dirty === 0) return;
      repainted++;
      const x = (tile % tilesW) * MINIMAP_TILE_PX;
      const y = Math.floor(tile / tilesW) * MINIMAP_TILE_PX;
      rasterizeMinimapRegion(
        terrain,
        afterField,
        pxW,
        pxH,
        picture,
        x,
        y,
        x + MINIMAP_TILE_PX,
        y + MINIMAP_TILE_PX,
      );
    });
    expect(repainted).toBeLessThan(tiles?.length ?? 0);
    expect(Buffer.from(picture.buffer).equals(Buffer.from(rasterizeMinimap(after, pxW, pxH).buffer))).toBe(
      true,
    );
  });
});

describe('minimapScene', () => {
  it('joins the ground lanes to water fractions and passes the other lanes through', () => {
    const cells = SIZE * SIZE;
    const ground = {
      patterns: ['grass 01', 'water 01', 'block water shallow 01'],
      a: lane((col) => (col < 8 ? 0 : col < 16 ? 2 : 1)),
      b: lane((col) => (col < 8 ? 0 : col < 16 ? 2 : 1)),
    };
    const elevation = new Array<number>(cells).fill(5);
    const scene = minimapScene(
      { width: SIZE, height: SIZE, typeIds: new Array<number>(cells).fill(0), ground, elevation },
      () => GREY,
    );
    expect(scene.elevation).toBe(elevation);
    expect(scene.water?.[0]).toBe(0);
    expect(scene.water?.[10]).toBe(1);
    expect(scene.deepWater?.[10]).toBe(0);
    expect(scene.deepWater?.[20]).toBe(1);
    expect(waterCellFractions({ patterns: ['grass'], a: [0], b: [0] }, 1, 1)).toBeUndefined();
  });
});
