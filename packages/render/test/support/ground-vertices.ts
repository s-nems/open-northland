import type { BufferImageSource, Geometry, Shader } from 'pixi.js';

/** The `aCell` field naming a vertex's triangle's UV record, and the one holding its water code. */
export const CELL_RECORD = 2;
export const CELL_WATER = 3;
const CELL_FIELDS = 4;
const CORNERS = 3;
const RGBA = 4;
/** A UV table record's texels and a table row's records, as `uv-table.ts` lays them out. */
const RECORD_TEXELS = 3;
const ROW_RECORDS = 512;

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
  attributeValues(geometry, 'aCell').filter((_, i) => i % CELL_FIELDS === field);

/** What a mesh's vertex reads from its triangle's UV record. */
export interface VertexUV {
  readonly uv: readonly number[];
  readonly box: readonly number[];
  readonly layer: number;
}

/** Each vertex of `mesh` as its vertex stage reads its UV record from the table its shader binds. */
export function vertexUVs(
  mesh: { readonly geometry: Geometry; readonly shader: Shader | null } | undefined,
): VertexUV[] {
  const table = mesh?.shader?.resources.uUVTable as BufferImageSource | undefined;
  const texels = table?.resource;
  if (!(texels instanceof Float32Array) || table === undefined) return [];
  const width = table.width;
  return cellField(mesh?.geometry, CELL_RECORD).map((record, v) => {
    const at = (Math.floor(record / ROW_RECORDS) * width + (record % ROW_RECORDS) * RECORD_TEXELS) * RGBA;
    const texel = (i: number): number[] => Array.from(texels.slice(at + i * RGBA, at + (i + 1) * RGBA));
    const [box, corners, last] = [texel(0), texel(1), texel(2)];
    const corner = v % CORNERS;
    const uv = corner === CORNERS - 1 ? last.slice(0, 2) : corners.slice(2 * corner, 2 * corner + 2);
    return { uv, box, layer: last[2] ?? -1 };
  });
}
