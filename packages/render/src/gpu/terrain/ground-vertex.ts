import { Buffer, BufferUsage, Geometry } from 'pixi.js';

/**
 * A ground or road mesh's vertices, interleaved in one buffer. Each holds, in order: its position as
 * two floats, unless a shaded ground vertex places itself on its cell (`lift-lane.ts`); its `aCell` as
 * four 16-bit integers: the column and row of its cell, its triangle's record in the map's UV table
 * (`uv-table.ts`) and its water code; and on a shaded road, its lane UV as two floats.
 */

const FLOAT_BYTES = Float32Array.BYTES_PER_ELEMENT;
const SHORT_BYTES = Int16Array.BYTES_PER_ELEMENT;
const POSITION_BYTES = 2 * FLOAT_BYTES;
const CELL_BYTES = 4 * SHORT_BYTES;
const LANE_BYTES = 2 * FLOAT_BYTES;
/** The cell a vertex that takes no script tint names: none of the map's. */
export const UNTINTED_CELL = -1;

/** Where a mesh's vertex holds each of its values, in bytes; a value it lacks at -1. */
export interface GroundVertexLayout {
  readonly stride: number;
  readonly positionOffset: number;
  readonly cellOffset: number;
  readonly laneOffset: number;
}

/** The layout of a mesh whose vertices are `positioned` or place themselves on their cells, and that
 *  holds a shaded road's `lane` UV. */
export function groundVertexLayout(positioned: boolean, lane: boolean): GroundVertexLayout {
  const cellOffset = positioned ? POSITION_BYTES : 0;
  const laneOffset = cellOffset + CELL_BYTES;
  return {
    stride: laneOffset + (lane ? LANE_BYTES : 0),
    positionOffset: positioned ? 0 : -1,
    cellOffset,
    laneOffset: lane ? laneOffset : -1,
  };
}

/** A mesh's vertices: one buffer, and its views as floats and as 16-bit integers. */
export class GroundVertices {
  readonly floats: Float32Array<ArrayBuffer>;
  readonly shorts: Int16Array<ArrayBuffer>;

  constructor(
    readonly layout: GroundVertexLayout,
    count: number,
  ) {
    const bytes = new ArrayBuffer(count * layout.stride);
    this.floats = new Float32Array(bytes);
    this.shorts = new Int16Array(bytes);
  }

  /** Write vertex `v`: its position where the layout holds one, its cell, its triangle's UV record and
   *  its water code, and on a shaded road its lane UV. */
  write(
    v: number,
    x: number,
    y: number,
    col: number,
    row: number,
    record: number,
    water: number,
    laneU: number,
    laneV: number,
  ): void {
    const { stride, positionOffset, cellOffset, laneOffset } = this.layout;
    const at = v * stride;
    if (positionOffset >= 0) {
      const position = (at + positionOffset) / FLOAT_BYTES;
      this.floats[position] = x;
      this.floats[position + 1] = y;
    }
    const cell = (at + cellOffset) / SHORT_BYTES;
    this.shorts[cell] = col;
    this.shorts[cell + 1] = row;
    this.shorts[cell + 2] = record;
    this.shorts[cell + 3] = water;
    if (laneOffset < 0) return;
    const lane = (at + laneOffset) / FLOAT_BYTES;
    this.floats[lane] = laneU;
    this.floats[lane + 1] = laneV;
  }

  /** The vertices as a geometry drawn in order from the first, each triangle on its own three. */
  geometry(): Geometry {
    const { stride, positionOffset, cellOffset, laneOffset } = this.layout;
    const buffer = new Buffer({ data: this.floats, label: 'ground vertices', usage: BufferUsage.VERTEX });
    // The first attribute counts the vertices: the buffer's floats over the floats a vertex takes.
    const geometry = new Geometry();
    if (positionOffset >= 0)
      geometry.addAttribute('aPosition', { buffer, format: 'float32x2', stride, offset: positionOffset });
    geometry.addAttribute('aCell', { buffer, format: 'sint16x4', stride, offset: cellOffset });
    if (laneOffset >= 0)
      geometry.addAttribute('aBrightnessUV', { buffer, format: 'float32x2', stride, offset: laneOffset });
    return geometry;
  }
}
