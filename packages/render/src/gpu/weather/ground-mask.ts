import {
  type CellBox,
  type ElevationField,
  elevationLiftPerUnit,
  type WaterField,
} from '../../data/terrain/index.js';

const BYTE_MAX = 255;
/** RG8 rows pad to WebGL's default 4-byte unpack alignment: two texels. */
const ROW_ALIGN_TEXELS = 2;

/** World px a full `g` byte lifts: the elevation lane is a byte lane, so `g` holds it exactly. */
export const GROUND_MASK_FULL_LIFT = BYTE_MAX * elevationLiftPerUnit();

/** One byte pair per map cell: r its water surface 0..1, g its elevation. */
export interface GroundMask {
  readonly data: Uint8Array;
  /** The padded texture width in texels; the map's own width is `width`. */
  readonly texWidth: number;
  readonly width: number;
  readonly height: number;
}

/** The ground reactions' per-cell lookup: where water lies, and how far the ground there is raised. */
export function buildGroundMask(
  width: number,
  height: number,
  water: WaterField,
  elevation: ElevationField,
): GroundMask {
  const texWidth = Math.ceil(Math.max(1, width) / ROW_ALIGN_TEXELS) * ROW_ALIGN_TEXELS;
  const rows = Math.max(1, height);
  const mask = { data: new Uint8Array(texWidth * rows * 2), texWidth, width, height };
  writeGroundMaskBox(mask, water, elevation, { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 });
  return mask;
}

/** Rewrite the cells of `box`, within the map, from the ground's water and elevation now. */
export function writeGroundMaskBox(
  mask: GroundMask,
  water: WaterField,
  elevation: ElevationField,
  box: CellBox,
): void {
  const { data, texWidth } = mask;
  const liftPerUnit = elevationLiftPerUnit();
  for (let row = box.minRow; row <= box.maxRow; row++) {
    for (let col = box.minCol; col <= box.maxCol; col++) {
      const i = (row * texWidth + col) * 2;
      data[i] = Math.round(water.surfaceCell(col, row) * BYTE_MAX);
      data[i + 1] = Math.round(elevation.liftAt(col, row) / liftPerUnit);
    }
  }
}
