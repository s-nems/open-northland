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

/** A node's values, in their place in {@link CellTriangles}' table: its lift and its water code. */
const LIFT = 0;
const WATER = 1;
const NODE_VALUES = 2;

/**
 * Writes a block's cell triangles into its writer, each corner on its lattice node and lifted there, a
 * textured corner on a shaded map with its node's water. A node is a corner of several triangles, so
 * the block takes its values once, when a corner first reaches it. Made once per map, it reads the
 * lane's water at each block, since an edit replaces it.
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
      this.values = new Float64Array(nodes * NODE_VALUES);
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
    uvs: readonly number[],
    shadesWater: boolean,
  ): void {
    this.writer.textured(layer, page);
    const [hx, hy] = cellNode(col, row);
    const [x0, y0, x1, y1, x2, y2] = which === 'a' ? TRIANGLE_A_CORNERS : TRIANGLE_B_CORNERS;
    this.texturedCorner(hx + x0, hy + y0, uvs[0] ?? 0, uvs[1] ?? 0, shadesWater);
    this.texturedCorner(hx + x1, hy + y1, uvs[2] ?? 0, uvs[3] ?? 0, shadesWater);
    this.texturedCorner(hx + x2, hy + y2, uvs[4] ?? 0, uvs[5] ?? 0, shadesWater);
  }

  /** Triangle `which` of cell (`col`, `row`) in flat `colour`, scaled by `brightness`. */
  flat(colour: number, brightness: number, col: number, row: number, which: 'a' | 'b'): void {
    this.writer.flat(colour, brightness);
    const [hx, hy] = cellNode(col, row);
    const [x0, y0, x1, y1, x2, y2] = which === 'a' ? TRIANGLE_A_CORNERS : TRIANGLE_B_CORNERS;
    this.corner(hx + x0, hy + y0, 0, 0);
    this.corner(hx + x1, hy + y1, 0, 0);
    this.corner(hx + x2, hy + y2, 0, 0);
  }

  private texturedCorner(hx: number, hy: number, u: number, v: number, shadesWater: boolean): void {
    const at = this.corner(hx, hy, u, v);
    if (!this.shaded) return;
    const code = this.values[at + WATER] ?? 0;
    // Land paint keeps the wave and the shore, whose swash washes over the beach beside the water.
    this.writer.water(shadesWater ? code : landWaterCode(code));
  }

  /** Write the corner on node (`hx`, `hy`), a cell's centre; returns where the node's values start in
   *  the table. */
  private corner(hx: number, hy: number, u: number, v: number): number {
    const at = this.node(hx, hy);
    const y = halfCellToScreenY(hy) - (this.values[at + LIFT] ?? 0);
    const row = hy >> 1;
    this.writer.vertex(halfCellToScreenX(hx, hy), y, (hx - (row & 1)) >> 1, row, u, v);
    return at;
  }

  /** Where node (`hx`, `hy`)'s values start in the table, taken now if this block has not yet. */
  private node(hx: number, hy: number): number {
    const index = (hy - this.firstHy) * this.spanX + (hx - this.firstHx);
    const at = index * NODE_VALUES;
    if (this.taken[index] === this.block) return at;
    this.taken[index] = this.block;
    const values = this.values;
    values[at + LIFT] = this.lift(hx, hy);
    if (this.shaded) values[at + WATER] = waterCode(this.lane.water, hx, hy);
    return at;
  }
}
