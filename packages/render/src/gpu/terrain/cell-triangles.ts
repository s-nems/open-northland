import { halfCellToScreenX, halfCellToScreenY } from '../../data/projection/index.js';
import {
  cellNode,
  landWaterCode,
  TRIANGLE_A_CORNERS,
  TRIANGLE_B_CORNERS,
  waterCode,
} from '../../data/terrain/index.js';
import type { BlockWriter, GroundPage, TerrainLayerKind } from './block-writer.js';
import type { LaneShading, NodeLiftFn } from './geometry.js';
import type { TriangleUVs } from './ground-vertex.js';

/**
 * Writes a block's cell triangles into its writer, each corner on its lattice node. A textured corner on
 * a shaded map names its cell, whose centre node the vertex stage lifts it to, and its node's water; any
 * other corner is placed and lifted here. A node is a corner of several triangles, so the block takes
 * its value, the water code on a shaded map and the lift on another, once, when a corner first reaches
 * it. Made once per map, it reads the lane's water at each block, since an edit replaces it.
 */
export class CellTriangles {
  private readonly shaded: boolean;
  /** The block being written: its number, and the node box its corners lie in. */
  private block = 0;
  private firstHx = 0;
  private firstHy = 0;
  private spanX = 0;
  /** Per node of the box, the block that took its values. */
  private taken = new Int32Array(0);
  private values = new Float64Array(0);

  constructor(
    private readonly lift: NodeLiftFn,
    private readonly lane: LaneShading,
    private readonly writer: BlockWriter,
  ) {
    this.shaded = lane.brightnessTex !== undefined;
  }

  /** Start the block of cells `c0..c1` by `r0..r1`, and the writer's block with it. */
  begin(c0: number, r0: number, c1: number, r1: number): void {
    this.writer.begin();
    this.block++;
    // Triangle A reaches one node left of its cell's node, B two right; both reach one row down.
    this.firstHx = 2 * c0 - 1;
    this.firstHy = 2 * r0;
    this.spanX = 2 * (c1 - c0) + 5;
    const nodes = this.spanX * (2 * (r1 - r0) + 3);
    if (this.taken.length < nodes) {
      this.taken = new Int32Array(nodes);
      this.values = new Float64Array(nodes);
      this.block = 1;
    }
  }

  /** Triangle `which` of cell (`col`, `row`) drawing `page` in `layer`, its corners at `uvs`.
   *  `shadesWater` keeps the water shading off land paint that shares a node with water: a shore
   *  triangle, or a land transition overlaid on a water triangle. */
  textured(
    layer: TerrainLayerKind,
    page: GroundPage,
    col: number,
    row: number,
    which: 'a' | 'b',
    uvs: TriangleUVs,
    shadesWater: boolean,
  ): void {
    this.writer.textured(layer, page, uvs);
    const [hx, hy] = cellNode(col, row);
    const [x0, y0, x1, y1, x2, y2] = which === 'a' ? TRIANGLE_A_CORNERS : TRIANGLE_B_CORNERS;
    this.texturedCorner(hx + x0, hy + y0, shadesWater);
    this.texturedCorner(hx + x1, hy + y1, shadesWater);
    this.texturedCorner(hx + x2, hy + y2, shadesWater);
  }

  /** Triangle `which` of cell (`col`, `row`) in flat `colour`, scaled by `brightness`. */
  flat(colour: number, brightness: number, col: number, row: number, which: 'a' | 'b'): void {
    this.writer.flat(colour, brightness);
    const [hx, hy] = cellNode(col, row);
    const [x0, y0, x1, y1, x2, y2] = which === 'a' ? TRIANGLE_A_CORNERS : TRIANGLE_B_CORNERS;
    this.corner(hx + x0, hy + y0);
    this.corner(hx + x1, hy + y1);
    this.corner(hx + x2, hy + y2);
  }

  private texturedCorner(hx: number, hy: number, shadesWater: boolean): void {
    if (!this.shaded) {
      this.corner(hx, hy);
      return;
    }
    const code = this.node(hx, hy);
    const row = hy >> 1;
    this.writer.vertex(0, 0, (hx - (row & 1)) >> 1, row);
    // Land paint keeps the wave and the shore, whose swash washes over the beach beside the water.
    this.writer.water(shadesWater ? code : landWaterCode(code));
  }

  /** Write the corner on node (`hx`, `hy`), a cell's centre, placed and lifted. */
  private corner(hx: number, hy: number): void {
    const lift = this.shaded ? this.lift(hx, hy) : this.node(hx, hy);
    const row = hy >> 1;
    this.writer.vertex(halfCellToScreenX(hx, hy), halfCellToScreenY(hy) - lift, (hx - (row & 1)) >> 1, row);
  }

  /** Node (`hx`, `hy`)'s value, taken now if this block has not yet. */
  private node(hx: number, hy: number): number {
    const index = (hy - this.firstHy) * this.spanX + (hx - this.firstHx);
    if (this.taken[index] !== this.block) {
      this.taken[index] = this.block;
      this.values[index] = this.shaded ? waterCode(this.lane.water, hx, hy) : this.lift(hx, hy);
    }
    return this.values[index] ?? 0;
  }
}
