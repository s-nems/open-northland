import { BufferImageSource, type TextureSource } from 'pixi.js';

const CORNERS = 3;
const RGBA = 4;
/** A triangle's UV values: its corners' page UVs, then its box's low and high corners. */
const BOX_FIRST = 2 * CORNERS;
const UV_VALUES = BOX_FIRST + 4;
/** Texels a record takes: its box; its first two corners' UVs; its third corner's UV and page layer. */
const RECORD_TEXELS = 3;
const BOX_TEXEL = 0;
const CORNERS_TEXEL = 1;
const LAST_TEXEL = 2;
/** Records a row of the table holds; its width in texels stays within WebGL 2's guaranteed 2048. */
const ROW_RECORDS = 512;
const ROW_TEXELS = ROW_RECORDS * RECORD_TEXELS;
/** Rows a table starts with. */
const FIRST_ROWS = 1;
/** Records a vertex can name in its 16-bit `aCell` field. */
const MAX_RECORDS = 0x7fff;

/** A triangle's page UVs: its corners' UVs in the order its vertices follow, then the box over them. */
export interface TriangleUVs {
  readonly floats: Float32Array;
}

/** The {@link TriangleUVs} of a triangle whose corners sample `uvs` (`[u0,v0, u1,v1, u2,v2]`). */
export function triangleUVsOf(uvs: readonly number[]): TriangleUVs {
  const floats = new Float32Array(UV_VALUES);
  floats.set(uvs.slice(0, BOX_FIRST));
  const us = [floats[0] ?? 0, floats[2] ?? 0, floats[4] ?? 0];
  const vs = [floats[1] ?? 0, floats[3] ?? 0, floats[5] ?? 0];
  floats.set([Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)], BOX_FIRST);
  return { floats };
}

/** The UVs of a flat triangle, which samples one white texel. */
export const NO_UVS = triangleUVsOf(new Array(BOX_FIRST).fill(0));

/**
 * The GLSL of a ground vertex's page UV, its triangle's UV box and its page layer, read exactly from the
 * table record its triangle names; a triangle's vertices follow in order, so a vertex's corner is its
 * index's place in its three.
 */
export const TRIANGLE_UV_GLSL = `
  uniform highp sampler2D uUVTable;
  vec2 triangleUV(int record, out vec4 box, out float layer) {
    ivec2 at = ivec2(record % ${ROW_RECORDS} * ${RECORD_TEXELS}, record / ${ROW_RECORDS});
    box = texelFetch(uUVTable, at + ivec2(${BOX_TEXEL}, 0), 0);
    vec4 last = texelFetch(uUVTable, at + ivec2(${LAST_TEXEL}, 0), 0);
    layer = last.z;
    int corner = gl_VertexID % ${CORNERS};
    if (corner == ${CORNERS - 1}) return last.xy;
    vec4 corners = texelFetch(uUVTable, at + ivec2(${CORNERS_TEXEL}, 0), 0);
    return corner == 0 ? corners.xy : corners.zw;
  }
`;

const tableTexture = (texels: Float32Array, rows: number): BufferImageSource =>
  new BufferImageSource({
    resource: texels,
    width: ROW_TEXELS,
    height: rows,
    format: 'rgba32float',
    // A float texture filtered linearly is incomplete without an extension; the shader fetches texels.
    scaleMode: 'nearest',
    alphaMode: 'no-premultiply-alpha',
    label: 'ground triangle UVs',
  });

/**
 * The page UVs of the triangles a map's ground and roads draw, one record per triangle's UVs and page
 * layer, in a float texture the ground shaders read by the record a vertex names. A record is added on
 * first sight and kept with the map; {@link flush} uploads the records added since the last.
 */
export class TriangleUVTable {
  private texels = new Float32Array(FIRST_ROWS * ROW_TEXELS * RGBA);
  private source = tableTexture(this.texels, FIRST_ROWS);
  private records = 0;
  /** Records added since the last upload, from this one. */
  private firstUnsent = 0;
  private readonly byObject = new WeakMap<TriangleUVs, Map<number, number>>();
  private readonly byValue = new Map<string, number>();

  /** `rebind` takes the texture the shaders read whenever a grown table replaces it. */
  constructor(private readonly rebind: (texture: TextureSource) => void) {}

  get texture(): TextureSource {
    return this.source;
  }

  /** The record of `uvs` on page layer `layer`. */
  record(uvs: TriangleUVs, layer: number): number {
    let layers = this.byObject.get(uvs);
    if (layers === undefined) {
      layers = new Map();
      this.byObject.set(uvs, layers);
    }
    let record = layers.get(layer);
    if (record === undefined) {
      const key = `${layer} ${uvs.floats.join(' ')}`;
      record = this.byValue.get(key) ?? this.add(uvs, layer);
      this.byValue.set(key, record);
      layers.set(layer, record);
    }
    return record;
  }

  /** Upload the records added since the last flush. */
  flush(): void {
    if (this.firstUnsent === this.records) return;
    const firstRow = Math.floor(this.firstUnsent / ROW_RECORDS);
    const lastRow = Math.floor((this.records - 1) / ROW_RECORDS);
    this.firstUnsent = this.records;
    this.source.update(firstRow * ROW_TEXELS, (lastRow + 1) * ROW_TEXELS);
  }

  destroy(): void {
    this.source.destroy();
  }

  private add(uvs: TriangleUVs, layer: number): number {
    const record = this.records++;
    if (record > MAX_RECORDS) throw new Error('A map draws more triangle UVs than a vertex can name');
    if (record * RECORD_TEXELS * RGBA >= this.texels.length) this.grow();
    const { floats } = uvs;
    const at = record * RECORD_TEXELS * RGBA;
    this.texels.set(floats.subarray(BOX_FIRST), at + BOX_TEXEL * RGBA);
    this.texels.set(floats.subarray(0, 4), at + CORNERS_TEXEL * RGBA);
    this.texels.set([floats[4] ?? 0, floats[5] ?? 0, layer, 0], at + LAST_TEXEL * RGBA);
    return record;
  }

  /** Double the rows; the new texture uploads whole, the records written since the last flush with it. */
  private grow(): void {
    const texels = new Float32Array(2 * this.texels.length);
    texels.set(this.texels);
    this.texels = texels;
    const old = this.source;
    this.source = tableTexture(texels, texels.length / (ROW_TEXELS * RGBA));
    this.firstUnsent = this.records;
    this.rebind(this.source);
    old.destroy();
  }
}
