import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import {
  aabbIntersects,
  TILE_HALF_H,
  TILE_HALF_W,
  type Viewport,
} from '../../../src/data/projection/index.js';
import { makeElevationField } from '../../../src/data/terrain/index.js';
import { TERRAIN_CHUNK_TILES, type TerrainChunk } from '../../../src/gpu/terrain/geometry.js';
import { GroundBlocks } from '../../../src/gpu/terrain/ground-blocks.js';

/** Four blocks and a short one each way. */
const WIDTH = 4 * TERRAIN_CHUNK_TILES + 7;
const HEIGHT = 4 * TERRAIN_CHUNK_TILES + 5;
const PEAK = 200;
const VIEWS = 400;
/** Views between the re-meshes of the middle blocks. */
const REMESH_EVERY = 7;

/** A deterministic scramble of `i` to 0..1. */
const unit = (i: number): number => ((Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) >>> 8) & 0xffff) / 0xffff;

/** View `i`: a box anywhere over the map and past its edges, from a sliver to wider than the map. */
function view(i: number): Viewport {
  const mapX = 2 * WIDTH * TILE_HALF_W;
  const mapY = HEIGHT * TILE_HALF_H;
  const x = (unit(4 * i) * 1.4 - 0.2) * mapX;
  const y = (unit(4 * i + 1) * 1.4 - 0.2) * mapY;
  return { minX: x, maxX: x + unit(4 * i + 2) * mapX, minY: y, maxY: y + unit(4 * i + 3) * mapY };
}

describe('GroundBlocks.cull', () => {
  it('shows exactly the blocks whose box meets the view, naming each it showed or hid, on a lifted map', () => {
    const elevation = new Array<number>(WIDTH * HEIGHT).fill(0);
    elevation[(HEIGHT >> 1) * WIDTH + (WIDTH >> 1)] = PEAK;
    const parent = new Container();
    const blocks = new GroundBlocks(
      parent,
      { width: WIDTH, height: HEIGHT },
      makeElevationField(elevation, WIDTH, HEIGHT),
      () => [],
    );
    const chunks = [...blocks.chunks()];
    expect(chunks.length).toBeGreaterThan(1);
    const views = [
      ...Array.from({ length: VIEWS }, (_, i) => view(i)),
      { minX: 0, maxX: 0, minY: 0, maxY: 0 },
    ];
    for (const vp of views) {
      const before = chunks.map((chunk) => chunk.container.visible);
      const changed: TerrainChunk[] = [];
      blocks.cull(vp, (chunk) => changed.push(chunk));
      expect(chunks.map((chunk) => chunk.container.visible)).toEqual(
        chunks.map((chunk) => aabbIntersects(vp, chunk)),
      );
      expect(new Set(changed)).toEqual(
        new Set(chunks.filter((chunk, at) => chunk.container.visible !== before[at])),
      );
    }
  });

  it('lists the shown blocks in child order through culls and re-meshes', () => {
    const parent = new Container();
    const blocks = new GroundBlocks(
      parent,
      { width: WIDTH, height: HEIGHT },
      makeElevationField(undefined, WIDTH, HEIGHT),
      () => [],
    );
    const middle = { minCol: WIDTH >> 2, maxCol: WIDTH >> 1, minRow: HEIGHT >> 2, maxRow: HEIGHT >> 1 };
    for (let i = 0; i < VIEWS; i++) {
      blocks.cull(view(i), () => {});
      if (i % REMESH_EVERY === 0) {
        blocks.rebuild(middle);
        blocks.meshShown();
      }
      expect(blocks.shownBlocks()).toEqual(parent.children.filter((block) => block.visible));
    }
  });
});
