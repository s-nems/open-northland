import { BufferImageSource } from 'pixi.js';
import type { SceneTerrain } from '../../data/scene/index.js';
import {
  type BrightnessField,
  type CellBox,
  composeShadingBox,
  composeShadingLane,
  makeBrightnessField,
} from '../../data/terrain/index.js';
import { type PaddedLane, padLaneBox, padLaneRows } from './lane-texture.js';

/** WebGL's default UNPACK_ALIGNMENT, in R8 texels (1 byte each). */
const ROW_ALIGN = 4;

/**
 * The map's composed shading lane in one array: the CPU field the flat ground and the anchored sprites
 * sample, and, for the textured ground, the R8 texture its shader samples per fragment. One source, so
 * the mesh and the fallbacks cannot disagree, and a region edit recomposes both in place.
 */
export class ShadingLane {
  readonly field: BrightnessField;
  /** The padded lane texture, absent for the untextured placeholder ground. */
  readonly texture: BufferImageSource | undefined;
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
  }
}
