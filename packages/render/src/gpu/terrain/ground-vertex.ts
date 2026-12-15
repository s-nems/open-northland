import { Buffer, BufferUsage, Geometry } from 'pixi.js';
import { exactHalfBits } from './half-float.js';

/**
 * A ground or road mesh's vertices, interleaved in one buffer. Each holds its position as two floats;
 * its `aCell` as four 16-bit integers: the column and row of its cell, its page's layer and its water
 * code; its page UV and the UV box its triangle samples within, as half floats where every value of
 * the mesh is exactly one, else as floats; and on a shaded road, its lane UV as two floats.
 */

const CORNERS = 3;
const FLOAT_BYTES = Float32Array.BYTES_PER_ELEMENT;
const SHORT_BYTES = Int16Array.BYTES_PER_ELEMENT;
const CELL_OFFSET = 2 * FLOAT_BYTES;
const UV_OFFSET = CELL_OFFSET + 4 * SHORT_BYTES;
/** A triangle's UV values: its corners' page UVs, then its box's low and high corners. */
const BOX_FIRST = 2 * CORNERS;
const BOX_VALUES = 4;
const UV_VALUES = BOX_FIRST + BOX_VALUES;
/** The cell a vertex that takes no script tint names: none of the map's. */
export const UNTINTED_CELL = -1;

/** A triangle's page UVs as a mesh stores them: as floats, and as half floats where each is exactly one. */
export interface TriangleUVs {
  readonly floats: Float32Array;
  readonly halves: Uint16Array | null;
}

/** The {@link TriangleUVs} of a triangle whose corners sample `uvs` (`[u0,v0, u1,v1, u2,v2]`), its box
 *  the one over them. */
export function triangleUVsOf(uvs: readonly number[]): TriangleUVs {
  const floats = new Float32Array(UV_VALUES);
  floats.set(uvs.slice(0, BOX_FIRST));
  const us = [floats[0] ?? 0, floats[2] ?? 0, floats[4] ?? 0];
  const vs = [floats[1] ?? 0, floats[3] ?? 0, floats[5] ?? 0];
  floats.set([Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)], BOX_FIRST);
  const halves = new Uint16Array(UV_VALUES);
  for (const [i, value] of floats.entries()) {
    const bits = exactHalfBits(value);
    if (bits === null) return { floats, halves: null };
    halves[i] = bits;
  }
  return { floats, halves };
}

/** The UVs of a flat triangle, which samples one white texel. */
export const NO_UVS = triangleUVsOf(new Array(BOX_FIRST).fill(0));

/** Where a mesh's vertex holds each of its values, in bytes. */
export interface GroundVertexLayout {
  readonly stride: number;
  /** Whether the page UVs are half floats. */
  readonly halves: boolean;
  readonly boxOffset: number;
  /** The lane UV's offset on a shaded road, else -1. */
  readonly laneOffset: number;
}

/** The layout of a mesh whose UVs are `halves` or floats, with a lane UV on a shaded road. */
export function groundVertexLayout(halves: boolean, lane: boolean): GroundVertexLayout {
  const valueBytes = halves ? SHORT_BYTES : FLOAT_BYTES;
  const boxOffset = UV_OFFSET + 2 * valueBytes;
  const laneOffset = boxOffset + BOX_VALUES * valueBytes;
  return {
    stride: laneOffset + (lane ? 2 * FLOAT_BYTES : 0),
    halves,
    boxOffset,
    laneOffset: lane ? laneOffset : -1,
  };
}

/** A mesh's vertices: one buffer, and its views as floats and as 16-bit integers. */
export class GroundVertices {
  readonly floats: Float32Array<ArrayBuffer>;
  readonly shorts: Int16Array<ArrayBuffer>;
  readonly unsigned: Uint16Array<ArrayBuffer>;

  constructor(
    readonly layout: GroundVertexLayout,
    count: number,
  ) {
    const bytes = new ArrayBuffer(count * layout.stride);
    this.floats = new Float32Array(bytes);
    this.shorts = new Int16Array(bytes);
    this.unsigned = new Uint16Array(bytes);
  }

  /**
   * Write vertex `v`: its position, cell, page layer and water code, its corner `corner` of the
   * triangle's `uvs` with their box, and on a shaded road its lane UV.
   */
  write(
    v: number,
    x: number,
    y: number,
    col: number,
    row: number,
    layer: number,
    water: number,
    uvs: TriangleUVs,
    corner: number,
    laneU: number,
    laneV: number,
  ): void {
    const { stride, halves, boxOffset, laneOffset } = this.layout;
    const at = v * stride;
    const float = at / FLOAT_BYTES;
    this.floats[float] = x;
    this.floats[float + 1] = y;
    const cell = (at + CELL_OFFSET) / SHORT_BYTES;
    this.shorts[cell] = col;
    this.shorts[cell + 1] = row;
    this.shorts[cell + 2] = layer;
    this.shorts[cell + 3] = water;
    const values = halves ? uvs.halves : null;
    if (values !== null) {
      const uv = (at + UV_OFFSET) / SHORT_BYTES;
      this.unsigned[uv] = values[2 * corner] ?? 0;
      this.unsigned[uv + 1] = values[2 * corner + 1] ?? 0;
      const box = (at + boxOffset) / SHORT_BYTES;
      for (let i = 0; i < BOX_VALUES; i++) this.unsigned[box + i] = values[BOX_FIRST + i] ?? 0;
    } else {
      const uv = (at + UV_OFFSET) / FLOAT_BYTES;
      this.floats[uv] = uvs.floats[2 * corner] ?? 0;
      this.floats[uv + 1] = uvs.floats[2 * corner + 1] ?? 0;
      const box = (at + boxOffset) / FLOAT_BYTES;
      for (let i = 0; i < BOX_VALUES; i++) this.floats[box + i] = uvs.floats[BOX_FIRST + i] ?? 0;
    }
    if (laneOffset < 0) return;
    const lane = (at + laneOffset) / FLOAT_BYTES;
    this.floats[lane] = laneU;
    this.floats[lane + 1] = laneV;
  }

  /** The vertices as a geometry drawn in order, each triangle on its own three. */
  geometry(): Geometry {
    const { stride, halves, boxOffset, laneOffset } = this.layout;
    const buffer = new Buffer({ data: this.floats, label: 'ground vertices', usage: BufferUsage.VERTEX });
    const geometry = new Geometry({
      attributes: {
        // The position comes first: it counts the vertices.
        aPosition: { buffer, format: 'float32x2', stride, offset: 0 },
        aCell: { buffer, format: 'sint16x4', stride, offset: CELL_OFFSET },
        aUV: { buffer, format: halves ? 'float16x2' : 'float32x2', stride, offset: UV_OFFSET },
        aSampleBounds: { buffer, format: halves ? 'float16x4' : 'float32x4', stride, offset: boxOffset },
      },
    });
    if (laneOffset >= 0)
      geometry.addAttribute('aBrightnessUV', { buffer, format: 'float32x2', stride, offset: laneOffset });
    return geometry;
  }
}

/** A ground mesh's vertices, for an edit that moves them: their buffer, its views, and the bytes a
 *  vertex takes. A vertex's y is float `v * stride / 4 + 1`; its cell's column and row are 16-bit
 *  integers `(v * stride + 8) / 2` and the one after. */
export interface MovableVertices {
  readonly buffer: Buffer;
  readonly floats: Float32Array;
  readonly shorts: Int16Array;
  readonly stride: number;
  readonly count: number;
}

export function movableVertices(geometry: Geometry): MovableVertices | null {
  const position = geometry.getAttribute('aPosition');
  const { buffer, stride } = position;
  const floats = buffer.data;
  if (!(floats instanceof Float32Array) || stride === undefined) return null;
  const shorts = new Int16Array(floats.buffer, floats.byteOffset, floats.byteLength / SHORT_BYTES);
  return { buffer, floats, shorts, stride, count: floats.byteLength / stride };
}

/** The 16-bit integer of `aCell` holding a vertex's column, from its first byte, in 16-bit integers. */
export const CELL_COLUMN = CELL_OFFSET / SHORT_BYTES;
