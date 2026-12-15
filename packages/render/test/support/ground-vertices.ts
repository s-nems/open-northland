import type { Geometry } from 'pixi.js';
import { fromHalfBits } from '../../src/gpu/terrain/half-float.js';

/** The `aCell` field naming a vertex's page layer, and the one holding its water code. */
export const CELL_LAYER = 2;
export const CELL_WATER = 3;

/** The values attribute `name` of `geometry` reads, vertex by vertex, as the GPU reads them from the
 *  interleaved ground buffer; empty when the geometry lacks it. */
export function attributeValues(geometry: Geometry | undefined, name: string): number[] {
  const attribute = geometry?.attributes[name];
  if (attribute === undefined) return [];
  const data = attribute.buffer.data;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const format = attribute.format ?? 'float32';
  const [, kind = 'float32', size = '1'] = /^([a-z]+\d+)(?:x(\d))?$/.exec(format) ?? [];
  const width = Number(size);
  const read: Record<string, [number, (at: number) => number]> = {
    float32: [4, (at) => view.getFloat32(at, true)],
    float16: [2, (at) => fromHalfBits(view.getUint16(at, true))],
    sint16: [2, (at) => view.getInt16(at, true)],
  };
  const reader = read[kind];
  if (reader === undefined) throw new Error(`no reader for ${format}`);
  const [bytes, value] = reader;
  const stride = attribute.stride ?? bytes * width;
  const offset = attribute.offset ?? 0;
  const values: number[] = [];
  for (let v = 0; v < (geometry?.vertexCount ?? 0); v++)
    for (let i = 0; i < width; i++) values.push(value(offset + v * stride + i * bytes));
  return values;
}

/** Field `field` of each vertex's `aCell`. */
export const cellField = (geometry: Geometry | undefined, field: number): number[] =>
  attributeValues(geometry, 'aCell').filter((_, i) => i % 4 === field);
