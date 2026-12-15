import { type BufferImageSource, Container } from 'pixi.js';
import { halfCellToScreen, TILE_HALF_H, TILE_HALF_W } from '../../data/projection/index.js';
import type { SceneTerrain } from '../../data/scene/index.js';
import {
  type CellBox,
  type ElevationField,
  type NodeXY,
  nodeLift,
  type WaterField,
} from '../../data/terrain/index.js';
import type { TerrainChild } from './block-writer.js';
import type { TerrainCoverBinding, WaveUniforms } from './shading.js';

/**
 * Terrain is meshed in square blocks of this many tiles a side, and only blocks whose world-space box
 * meets the viewport are drawn. 32 keeps the visible-block count low while still culling tightly at the
 * screen edges.
 */
export const TERRAIN_CHUNK_TILES = 32;

/** The key of the block holding cell (`col`, `row`) on a map `width` cells wide: blocks numbered
 *  row-major. */
export function blockKeyOf(col: number, row: number, width: number): number {
  const columns = Math.ceil(width / TERRAIN_CHUNK_TILES);
  return Math.floor(row / TERRAIN_CHUNK_TILES) * columns + Math.floor(col / TERRAIN_CHUNK_TILES);
}

/** The keys of the blocks holding a cell of `box` on a map `width` cells wide. */
export function blockKeysMeeting(box: CellBox, width: number): number[] {
  const keys: number[] = [];
  const first = (cell: number): number => Math.floor(cell / TERRAIN_CHUNK_TILES) * TERRAIN_CHUNK_TILES;
  for (let row = first(box.minRow); row <= box.maxRow; row += TERRAIN_CHUNK_TILES) {
    for (let col = first(box.minCol); col <= box.maxCol; col += TERRAIN_CHUNK_TILES)
      keys.push(blockKeyOf(col, row, width));
  }
  return keys;
}

/** A flat colour per landscape typeId for the placeholder terrain, cycled past the table's end.
 *  Indexed by the app's semantic terrain classes. The app keeps its `TERRAIN_CLASS_BASE` a multiple of
 *  this length so re-banded class ids still index back to their own colour; changing the length breaks
 *  that. */
const TILE_COLOURS: readonly number[] = [
  0x4a7c3a, // 0: grass (open)
  0x3a6ea5, // 1: water (impassable)
  0x8a6d3b, // 2: dirt/path (an object's body)
  0x9a9a9a, // 3: stone (margin)
  0xc9b26b, // 4: sand (barren - open ground crops can't be sown on)
];

export const DEFAULT_TILE_COLOUR = 0x4a7c3a;

/** The placeholder flat tint for a landscape typeId (`0xRRGGBB`), exported so a typeId→colour consumer
 *  with no palette of its own falls back to the ground's. */
export function flatTileColour(typeId: number): number {
  return TILE_COLOURS[typeId % TILE_COLOURS.length] ?? DEFAULT_TILE_COLOUR;
}

/** The flat tint of the most-common landscape typeId in a grid (`0xRRGGBB`); an empty grid gives the
 *  grass default. An approximation of the textured ground, used as an opaque backdrop. */
export function dominantGroundColour(typeIds: readonly number[]): number {
  const counts = new Map<number, number>();
  let best: number | undefined;
  let bestCount = 0;
  for (const id of typeIds) {
    const n = (counts.get(id) ?? 0) + 1;
    counts.set(id, n);
    if (n > bestCount) {
      bestCount = n;
      best = id;
    }
  }
  return best === undefined ? DEFAULT_TILE_COLOUR : flatTileColour(best);
}

/** A node's upward lift in world px. */
export type NodeLiftFn = (hx: number, hy: number) => number;

/** The map's shading and water inputs, read when a block is meshed. `laneTexWidth` is the padded
 *  width, the brightness-lane `u` denominator. */
export interface LaneShading {
  readonly brightnessTex: BufferImageSource | undefined;
  /** Present with `brightnessTex`: the lane UV of each column and row a ground vertex names. */
  readonly laneCoordinates: BufferImageSource | undefined;
  /** Present with `brightnessTex`: each cell's lift in elevation units. */
  readonly liftTex: BufferImageSource | undefined;
  readonly laneTexWidth: number;
  /** Replaced when a region edit paints a land map's first water. */
  water: WaterField;
  readonly waveUniforms: WaveUniforms;
  /** Replaced when the weather cover grid is resized. */
  cover: TerrainCoverBinding;
}

/** The lift `elevation` gives a node now, so a mesher made once per map follows an edited lane. */
export function liftFn(terrain: SceneTerrain, elevation: ElevationField): NodeLiftFn {
  return (hx, hy) =>
    elevation.maxLift > 0 ? nodeLift(elevation.liftAt, hx, hy, terrain.width, terrain.height) : 0;
}

/** One triangle's 3 lifted vertex positions (flat `[x0,y0, …]`, world px) from its lattice nodes. */
export function positions(nodes: readonly [NodeXY, NodeXY, NodeXY], lift: NodeLiftFn): number[] {
  const out: number[] = [];
  for (const [hx, hy] of nodes) {
    const p = halfCellToScreen(hx, hy);
    out.push(p.x, p.y - lift(hx, hy));
  }
  return out;
}

/**
 * One meshed terrain block: its display container plus the world-space AABB used to toggle `.visible`
 * against the viewport each frame. Children hold absolute world coords, so the box math and the sprite
 * cull share one coordinate space.
 */
export interface TerrainChunk {
  readonly container: Container;
  /** The block's first cell column and row. */
  readonly c0: number;
  readonly r0: number;
  readonly minX: number;
  /** {@link blockTop}, raised when an edit lifts the map's highest ground. */
  minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

/** Meshes one block's inclusive tile range; made once per map, so a block can be meshed again alone. */
export type BlockMesher = (c0: number, r0: number, c1: number, r1: number) => TerrainChild[];

/** The top of the cull box of a block starting at row `r0`. The lift only ever raises a vertex (−y) and
 *  the analytic box cannot see it, so the top extends by the map-wide max so culling never clips ground
 *  baked up a hill. */
export function blockTop(r0: number, maxLift: number): number {
  return r0 * TILE_HALF_H - maxLift;
}

/**
 * Mesh the block whose first cell is (`c0`, `r0`) into its own container. Its AABB comes from its
 * corner cells' triangle extents, so no per-cell scan is needed. The block container stays at the world
 * origin.
 */
export function meshBlock(
  terrain: SceneTerrain,
  c0: number,
  r0: number,
  maxLift: number,
  mesher: BlockMesher,
): TerrainChunk {
  const c1 = Math.min(c0 + TERRAIN_CHUNK_TILES, terrain.width) - 1;
  const r1 = Math.min(r0 + TERRAIN_CHUNK_TILES, terrain.height) - 1;
  const container = new Container();
  for (const child of mesher(c0, r0, c1, r1)) container.addChild(child);
  return {
    container,
    c0,
    r0,
    minX: (2 * c0 - 1) * TILE_HALF_W,
    maxX: (2 * c1 + 3) * TILE_HALF_W,
    minY: blockTop(r0, maxLift),
    maxY: (r1 + 1) * TILE_HALF_H,
  };
}

/** Split the grid into {@link TERRAIN_CHUNK_TILES}-square blocks, each meshed by {@link meshBlock}. */
export function buildChunks(
  parent: Container,
  terrain: SceneTerrain,
  maxLift: number,
  mesher: BlockMesher,
): TerrainChunk[] {
  const chunks: TerrainChunk[] = [];
  for (let r0 = 0; r0 < terrain.height; r0 += TERRAIN_CHUNK_TILES) {
    for (let c0 = 0; c0 < terrain.width; c0 += TERRAIN_CHUNK_TILES) {
      const chunk = meshBlock(terrain, c0, r0, maxLift, mesher);
      parent.addChild(chunk.container);
      chunks.push(chunk);
    }
  }
  return chunks;
}
