import { BufferImageSource } from 'pixi.js';
import { TILE_HALF_H, TILE_HALF_W } from '../../data/projection/index.js';
import { type CellBox, type ElevationField, elevationLiftPerUnit } from '../../data/terrain/index.js';

/** WebGL's default UNPACK_ALIGNMENT, in R8 texels (1 byte each). */
const ROW_ALIGN = 4;
const BYTE_MAX = 255;
/** World px a node row steps down. */
const NODE_ROW_PX = TILE_HALF_H / 2;
/** Elevation units a node row's step spans: a node's lifted y is a whole number of these steps, and a
 *  power of two, so one float scale makes them px exactly. */
const UNITS_PER_ROW = NODE_ROW_PX / elevationLiftPerUnit();
if (!Number.isInteger(Math.log2(UNITS_PER_ROW))) throw new Error('A node row must span 2^n elevation units');

/**
 * The GLSL of a shaded ground vertex's world position: the centre node of its cell, lifted by the cell's
 * elevation units in `uLift`. Integer arithmetic until one exact scale, so it is the float the CPU
 * computes for the node; a cell off the texture, or on the map's border ring, is not lifted.
 */
export const CELL_POSITION_GLSL = `
  uniform highp sampler2D uLift;
  vec2 cellPosition(ivec2 cell) {
    ivec2 node = ivec2(2 * cell.x + (cell.y & 1), 2 * cell.y);
    int units = 0;
    if (all(greaterThanEqual(cell, ivec2(0))) && all(lessThan(cell, textureSize(uLift, 0))))
      units = int(round(texelFetch(uLift, cell, 0).r * ${BYTE_MAX.toFixed(1)}));
    int steps = node.y * ${NODE_ROW_PX * UNITS_PER_ROW} - units * ${NODE_ROW_PX};
    return vec2(float(node.x * ${TILE_HALF_W}), float(steps) * ${(1 / UNITS_PER_ROW).toFixed(8)});
  }
`;

/**
 * A map's node lifts in elevation units, one byte per cell, as the shaded ground's vertex stage reads
 * them: each cell's own elevation, as `nodeLift` lifts its centre node, so 0 on the map's border ring
 * and everywhere while the field is flat; each row padded with zeros for upload. A region edit uploads
 * the rows it changed.
 */
export class LiftLane {
  readonly texture: BufferImageSource;
  private readonly units: Uint8Array;
  private readonly paddedWidth: number;

  /** `lane` is the elevation lane `elevation` reads, row-major. */
  constructor(
    private readonly lane: ArrayLike<number> | undefined,
    private readonly elevation: ElevationField,
    private readonly width: number,
    private readonly height: number,
  ) {
    this.paddedWidth = Math.ceil(width / ROW_ALIGN) * ROW_ALIGN;
    this.units = new Uint8Array(this.paddedWidth * height);
    this.write({ minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 });
    this.texture = new BufferImageSource({
      resource: this.units,
      width: this.paddedWidth,
      height,
      format: 'r8unorm',
      scaleMode: 'nearest',
      label: 'ground lift',
    });
  }

  /** Read `box`'s cells again after the elevation lane changed there, and upload their rows. */
  update(box: CellBox): void {
    this.write(box);
    this.texture.update(box.minRow * this.paddedWidth, (box.maxRow + 1) * this.paddedWidth);
  }

  destroy(): void {
    this.texture.destroy();
  }

  private write(box: CellBox): void {
    const { lane, width, height, paddedWidth } = this;
    const flat = lane === undefined || this.elevation.maxLift <= 0;
    for (let row = box.minRow; row <= box.maxRow; row++) {
      const ring = row <= 0 || row >= height - 1;
      for (let col = box.minCol; col <= box.maxCol; col++) {
        const edge = ring || col <= 0 || col >= width - 1;
        this.units[row * paddedWidth + col] = flat || edge ? 0 : (lane[row * width + col] ?? 0);
      }
    }
  }
}
