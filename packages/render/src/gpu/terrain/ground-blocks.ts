import { type Container, type Geometry, Mesh } from 'pixi.js';
import {
  aabbIntersects,
  halfCellToScreenY,
  TILE_HALF_H,
  TILE_HALF_W,
  type Viewport,
} from '../../data/projection/index.js';
import type { SceneTerrain } from '../../data/scene/index.js';
import { type CellBox, cellNode, type ElevationField, growBox } from '../../data/terrain/index.js';
import { updateByteRange } from '../world-batch/attribute-buffer.js';
import { destroyTerrainMeshes, shadesFromLane, uploadDrawnPages } from './block-writer.js';
import {
  type BlockMesher,
  blockKeyOf,
  blockKeysMeeting,
  blockTop,
  buildChunks,
  liftFn,
  meshBlock,
  type NodeLiftFn,
  TERRAIN_CHUNK_TILES,
  type TerrainChunk,
} from './geometry.js';
import { CELL_COLUMN, movableVertices } from './ground-vertex.js';

/** When a map's ground blocks are first meshed: all at once, or each as a cull first shows it, so a
 *  load pays for the blocks on screen. */
export type GroundMeshing = 'now' | 'whenShown';

/** A mesher of no triangles: the empty block that stands in for one meshed once a cull shows it. */
const UNMESHED: BlockMesher = () => [];

/** World px a block column spans: two half tiles a cell. */
const BLOCK_SPAN_X = 2 * TERRAIN_CHUNK_TILES * TILE_HALF_W;
/** World px a block row spans before its lift: a row step a cell. */
const BLOCK_SPAN_Y = TERRAIN_CHUNK_TILES * TILE_HALF_H;

/**
 * The map's ground meshed in {@link TERRAIN_CHUNK_TILES}-square blocks, kept by their place in paint
 * order, so an edit of a box of cells re-meshes or lifts only the blocks it reaches. A block to be
 * re-meshed waits until a cull shows it, so an edit's cost follows the screen, not the box.
 */
export class GroundBlocks {
  private readonly byKey = new Map<number, TerrainChunk>();
  /** The blocks whose mesh is stale, re-meshed by {@link meshShown}. */
  private readonly stale = new Set<number>();
  /** The highest lift every block's cull box is padded by. */
  private paddedLift: number;
  private readonly columns: number;
  private readonly rows: number;
  /** The blocks shown, by key: none until the first {@link cull}. */
  private shown = new Set<number>();
  /** The set the next {@link cull} fills, kept to spare an allocation a cull. */
  private next = new Set<number>();

  constructor(
    private readonly parent: Container,
    private readonly terrain: SceneTerrain,
    private readonly elevation: ElevationField,
    private readonly mesher: BlockMesher,
    meshing: GroundMeshing = 'now',
  ) {
    this.paddedLift = elevation.maxLift;
    this.columns = Math.ceil(terrain.width / TERRAIN_CHUNK_TILES);
    this.rows = Math.ceil(terrain.height / TERRAIN_CHUNK_TILES);
    const first = meshing === 'now' ? mesher : UNMESHED;
    for (const chunk of buildChunks(parent, terrain, this.paddedLift, first)) {
      const key = blockKeyOf(chunk.c0, chunk.r0, terrain.width);
      chunk.container.visible = false;
      this.byKey.set(key, chunk);
      if (meshing === 'whenShown') this.stale.add(key);
    }
  }

  chunks(): IterableIterator<TerrainChunk> {
    return this.byKey.values();
  }

  /**
   * Show the blocks whose box meets `vp` and hide the ones shown before that no longer do, handing each
   * block whose visibility changed to `changed`; a block shown uploads the pages it draws. A view meets
   * only the blocks of the grid bands its box reaches, a block wider than the half tile and the lift its
   * box sticks out by, so a cull walks those bands and the blocks it showed last, not the map.
   */
  cull(vp: Viewport, changed: (chunk: TerrainChunk) => void): void {
    const next = this.next;
    next.clear();
    const firstColumn = Math.max(0, Math.floor(vp.minX / BLOCK_SPAN_X) - 1);
    const lastColumn = Math.min(this.columns - 1, Math.floor(vp.maxX / BLOCK_SPAN_X) + 1);
    const firstRow = Math.max(0, Math.floor(vp.minY / BLOCK_SPAN_Y) - 1);
    const lastRow = Math.min(this.rows - 1, Math.floor((vp.maxY + this.paddedLift) / BLOCK_SPAN_Y) + 1);
    for (let row = firstRow; row <= lastRow; row++) {
      for (let column = firstColumn; column <= lastColumn; column++) {
        const key = row * this.columns + column;
        const chunk = this.byKey.get(key);
        if (chunk !== undefined && aabbIntersects(vp, chunk)) next.add(key);
      }
    }
    for (const key of this.shown) {
      const chunk = this.byKey.get(key);
      if (chunk === undefined || next.has(key)) continue;
      chunk.container.visible = false;
      changed(chunk);
    }
    for (const key of next) {
      const chunk = this.byKey.get(key);
      if (chunk === undefined || chunk.container.visible) continue;
      chunk.container.visible = true;
      uploadDrawnPages(chunk.container);
      changed(chunk);
    }
    this.next = this.shown;
    this.shown = next;
  }

  /** Mark every block `box` meets to be re-meshed. */
  rebuild(box: CellBox): void {
    for (const key of blockKeysMeeting(box, this.terrain.width)) {
      if (this.byKey.has(key)) this.stale.add(key);
    }
  }

  /**
   * Rewrite in place the lifted y of every vertex on the node of an `edited` cell, whose elevation
   * changed, and upload the rewritten range of each mesh. A block whose flat triangles bake their cell's
   * shade into a tint is marked to be re-meshed instead, since the shade around the edit changed too.
   */
  lift(edited: CellBox): void {
    const lift = liftFn(this.terrain, this.elevation);
    // A cell's triangles reach one row down and one column across, so the triangles on an edited node,
    // and the cells whose shade the edit changed, lie in the edited box grown by one.
    const reach = growBox(edited, 1, this.terrain.width, this.terrain.height);
    for (const key of blockKeysMeeting(reach, this.terrain.width)) {
      const block = this.byKey.get(key);
      if (block === undefined || this.stale.has(key)) continue;
      if (bakesShade(block)) {
        this.stale.add(key);
        continue;
      }
      for (const child of block.container.children) {
        if (child instanceof Mesh) liftVertices(child.geometry, edited, lift);
      }
    }
  }

  /** Re-mesh the marked blocks a cull shows, each swapped in at its old child index and shown; returns
   *  them. */
  meshShown(): TerrainChunk[] {
    if (this.stale.size === 0) return [];
    const meshed: TerrainChunk[] = [];
    for (const key of this.stale) {
      const block = this.byKey.get(key);
      if (block !== undefined && !block.container.visible) continue;
      this.stale.delete(key);
      if (block !== undefined) meshed.push(this.remesh(block));
    }
    return meshed;
  }

  /** Pad every block's cull box by the map's highest lift once an edit raised it. */
  refit(): void {
    const maxLift = this.elevation.maxLift;
    if (maxLift <= this.paddedLift) return;
    this.paddedLift = maxLift;
    for (const chunk of this.byKey.values()) chunk.minY = blockTop(chunk.r0, maxLift);
  }

  destroy(): void {
    for (const chunk of this.byKey.values()) destroyTerrainMeshes(chunk.container);
    this.byKey.clear();
    this.stale.clear();
  }

  private remesh(old: TerrainChunk): TerrainChunk {
    const chunk = meshBlock(this.terrain, old.c0, old.r0, this.paddedLift, this.mesher);
    chunk.container.visible = old.container.visible;
    if (chunk.container.visible) uploadDrawnPages(chunk.container);
    const index = this.parent.getChildIndex(old.container);
    destroyTerrainMeshes(old.container);
    this.parent.addChildAt(chunk.container, index);
    this.byKey.set(blockKeyOf(chunk.c0, chunk.r0, this.terrain.width), chunk);
    return chunk;
  }
}

/** Whether a block draws flat triangles, whose tint holds their cell's shade instead of sampling the
 *  shading lane. */
function bakesShade(block: TerrainChunk): boolean {
  return block.container.children.some((child) => child instanceof Mesh && !shadesFromLane(child));
}

/** Each ground vertex sits on the centre node of the cell its `aCell` names. */
function liftVertices(geometry: Geometry, edited: CellBox, lift: NodeLiftFn): void {
  const vertices = movableVertices(geometry);
  if (vertices === null) return;
  const { buffer, floats, shorts, stride, count } = vertices;
  const floatStride = stride / Float32Array.BYTES_PER_ELEMENT;
  const shortStride = stride / Int16Array.BYTES_PER_ELEMENT;
  let first = -1;
  let last = -1;
  for (let v = 0; v < count; v++) {
    const col = shorts[v * shortStride + CELL_COLUMN] ?? 0;
    const row = shorts[v * shortStride + CELL_COLUMN + 1] ?? 0;
    if (row < edited.minRow || row > edited.maxRow || col < edited.minCol || col > edited.maxCol) continue;
    const [hx, hy] = cellNode(col, row);
    floats[v * floatStride + 1] = halfCellToScreenY(hy) - lift(hx, hy);
    if (first < 0) first = v;
    last = v;
  }
  if (first >= 0) updateByteRange(buffer, first * stride, (last - first + 1) * stride);
}
