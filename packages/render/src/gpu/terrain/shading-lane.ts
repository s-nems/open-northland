import { BufferImageSource } from 'pixi.js';
import type { SceneTerrain } from '../../data/scene/index.js';
import {
  type BrightnessField,
  type CellBox,
  cellNode,
  composeShadingBox,
  composeShadingLane,
  makeBrightnessField,
  nodeLaneUV,
} from '../../data/terrain/index.js';
import { type PaddedLane, padLaneBox, padLaneRows } from './lane-texture.js';

/** WebGL's default UNPACK_ALIGNMENT, in R8 texels (1 byte each). */
const ROW_ALIGN = 4;
/** The columns a ground vertex's cell reaches past the map's west edge: a triangle's corner one cell
 *  west. Its east and south reach one cell past the map too. */
const WEST_REACH = 1;
/** The rows of the lane coordinate texture: a column's lane `u`, then a row's lane `v`. */
const U_ROW = 0;
const V_ROW = 1;
const COORDINATE_ROWS = 2;

/** The GLSL of a ground vertex's brightness-lane UV from its cell, read exactly as `nodeLaneUV` gave it. */
export const LANE_UV_GLSL = `
  uniform highp sampler2D uLaneCoords;
  vec2 cellLaneUV(ivec2 cell) {
    return vec2(texelFetch(uLaneCoords, ivec2(cell.x + ${WEST_REACH}, ${U_ROW}), 0).r,
      texelFetch(uLaneCoords, ivec2(cell.y, ${V_ROW}), 0).r);
  }
`;

/** Per column a ground vertex can name, its lane `u`, and per row its lane `v`, as `nodeLaneUV` gives
 *  them: the columns from one west of the map to one east, the rows to one below. */
function laneCoordinates(width: number, height: number, paddedWidth: number): BufferImageSource {
  const columns = width + 2 * WEST_REACH;
  const rows = height + 1;
  const texels = Math.max(columns, rows);
  const data = new Float32Array(texels * COORDINATE_ROWS);
  for (let i = 0; i < columns; i++) {
    const [hx, hy] = cellNode(i - WEST_REACH, 0);
    data[U_ROW * texels + i] = nodeLaneUV(hx, hy, width, height, paddedWidth)[0];
  }
  for (let row = 0; row < rows; row++) {
    const [hx, hy] = cellNode(0, row);
    data[V_ROW * texels + row] = nodeLaneUV(hx, hy, width, height, paddedWidth)[1];
  }
  return new BufferImageSource({
    resource: data,
    width: texels,
    height: COORDINATE_ROWS,
    format: 'r32float',
    // A float texture filtered linearly is incomplete without an extension; the shader fetches texels.
    scaleMode: 'nearest',
    label: 'lane coordinates',
  });
}

/**
 * The map's composed shading lane in one array: the CPU field the flat ground and the anchored sprites
 * sample, and, for the textured ground, the R8 texture its shader samples per fragment. One source, so
 * the mesh and the fallbacks cannot disagree, and a region edit recomposes both in place.
 */
export class ShadingLane {
  readonly field: BrightnessField;
  /** The padded lane texture, absent for the untextured placeholder ground. */
  readonly texture: BufferImageSource | undefined;
  /** Beside {@link texture}, the lane UV of each column and row a ground vertex names. */
  readonly coordinates: BufferImageSource | undefined;
  private readonly padded: PaddedLane | undefined;

  private constructor(
    private readonly values: Uint8Array,
    private readonly width: number,
    private readonly height: number,
    textured: boolean,
  ) {
    this.field = makeBrightnessField(values, width, height);
    this.padded = textured ? padLaneRows(values, width, height, ROW_ALIGN) : undefined;
    this.texture =
      this.padded === undefined
        ? undefined
        : new BufferImageSource({
            resource: this.padded.data,
            width: this.padded.paddedWidth,
            height,
            format: 'r8unorm',
            // Bilinear + edge clamp mirrors the CPU sampler and is a contract, not an inherited default:
            // other sources in this codebase are flipped to 'nearest' for pixel art.
            scaleMode: 'linear',
            addressMode: 'clamp-to-edge',
          });
    this.coordinates =
      this.padded === undefined ? undefined : laneCoordinates(width, height, this.padded.paddedWidth);
  }

  /** The lane of `terrain`, or undefined when it has nothing to shade with. */
  static of(terrain: SceneTerrain, textured: boolean): ShadingLane | undefined {
    const { width, height } = terrain;
    const values = composeShadingLane(terrain.brightness, terrain.elevation, width, height);
    if (values === undefined || values.length === 0 || width <= 0 || height <= 0) return undefined;
    return new ShadingLane(values, width, height, textured);
  }

  /** The lane texture's padded width, the brightness-lane `u` denominator; 0 without a texture. */
  get texWidth(): number {
    return this.padded?.paddedWidth ?? 0;
  }

  /** Recompose `box`'s cells after the map's brightness or elevation lane changed there, and upload
   *  their rows. */
  recompose(brightness: ArrayLike<number>, elevation: ArrayLike<number> | undefined, box: CellBox): void {
    composeShadingBox(this.values, brightness, elevation, this.width, this.height, box);
    if (this.padded === undefined || this.texture === undefined) return;
    padLaneBox(this.padded, this.values, this.width, box);
    const rowTexels = this.padded.paddedWidth;
    this.texture.update(box.minRow * rowTexels, (box.maxRow + 1) * rowTexels);
  }

  destroy(): void {
    this.texture?.destroy();
    this.coordinates?.destroy();
  }
}
