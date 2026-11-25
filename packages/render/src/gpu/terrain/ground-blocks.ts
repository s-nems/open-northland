import { type Container, Mesh, type MeshGeometry } from 'pixi.js';
import { halfCellToScreenY } from '../../data/projection/index.js';
import type { SceneTerrain } from '../../data/scene/index.js';
import { type CellBox, type ElevationField, growBox, nodeCell } from '../../data/terrain/index.js';
import { updateByteRange } from '../world-batch/attribute-buffer.js';
import { destroyTerrainMeshes } from './chunk-batcher.js';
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
import { terrainNodesOf } from './vertex-colors.js';

/** Bytes of one vertex's `aPosition`, x and y as f32. */
const POSITION_BYTES = 2 * Float32Array.BYTES_PER_ELEMENT;

/**
 * The map's ground meshed in {@link TERRAIN_CHUNK_TILES}-square blocks, kept by their place in paint
 * order, so an edit of a box of cells re-meshes or lifts only the blocks it reaches.
 */
export class GroundBlocks {
  private readonly byKey = new Map<number, TerrainChunk>();
  /** The highest lift every block's cull box is padded by. */
  private paddedLift: number;

  constructor(
    private readonly parent: Container,
    private readonly terrain: SceneTerrain,
    private readonly elevation: ElevationField,
    private readonly mesher: BlockMesher,
  ) {
    this.paddedLift = elevation.maxLift;
    for (const chunk of buildChunks(parent, terrain, this.paddedLift, mesher))
      this.byKey.set(blockKeyOf(chunk.c0, chunk.r0, terrain.width), chunk);
  }

  chunks(): IterableIterator<TerrainChunk> {
    return this.byKey.values();
  }

  /** Re-mesh every block `box` meets, each swapped in at its old child index and shown as it was. */
  rebuild(box: CellBox): TerrainChunk[] {
    return this.blocksMeeting(box).map((block) => this.remesh(block));
  }

  /**
   * Rewrite in place the lifted y of every vertex on the node of an `edited` cell, whose elevation
   * changed, and upload the rewritten range of each mesh. A block whose flat triangles bake their cell's
   * shade into a tint is re-meshed instead, since the shade around the edit changed too.
   */
  lift(edited: CellBox): TerrainChunk[] {
    const lift = liftFn(this.terrain, this.elevation);
    const rebuilt: TerrainChunk[] = [];
    // A cell's triangles reach one row down and one column across, so the triangles on an edited node,
    // and the cells whose shade the edit changed, lie in the edited box grown by one.
    const reach = growBox(edited, 1, this.terrain.width, this.terrain.height);
    for (const block of this.blocksMeeting(reach)) {
      if (bakesShade(block)) {
        rebuilt.push(this.remesh(block));
        continue;
      }
      for (const child of block.container.children) {
        if (child instanceof Mesh) liftVertices(child.geometry, edited, lift);
      }
    }
    return rebuilt;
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
  }

  private blocksMeeting(box: CellBox): TerrainChunk[] {
    return blockKeysMeeting(box, this.terrain.width).flatMap((key) => this.byKey.get(key) ?? []);
  }

  private remesh(old: TerrainChunk): TerrainChunk {
    const chunk = meshBlock(this.terrain, old.c0, old.r0, this.paddedLift, this.mesher);
    chunk.container.visible = old.container.visible;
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
  return block.container.children.some(
    (child) => child instanceof Mesh && child.geometry.attributes.aBrightnessUV === undefined,
  );
}

function liftVertices(geometry: MeshGeometry, edited: CellBox, lift: NodeLiftFn): void {
  const nodes = terrainNodesOf(geometry);
  if (nodes === undefined) return;
  const buffer = geometry.getBuffer('aPosition');
  const positions = buffer.data;
  let first = -1;
  let last = -1;
  for (let v = 0; 2 * v < nodes.length; v++) {
    const hx = nodes[2 * v] ?? 0;
    const hy = nodes[2 * v + 1] ?? 0;
    const [col, row] = nodeCell(hx, hy);
    if (row < edited.minRow || row > edited.maxRow || col < edited.minCol || col > edited.maxCol) continue;
    positions[2 * v + 1] = halfCellToScreenY(hy) - lift(hx, hy);
    if (first < 0) first = v;
    last = v;
  }
  if (first >= 0) updateByteRange(buffer, first * POSITION_BYTES, (last - first + 1) * POSITION_BYTES);
}
