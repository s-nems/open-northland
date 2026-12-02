import type { Graphics } from 'pixi.js';

/** The colours the overlays over the map share: the dark ink lines and marks are edged with, the light
 *  of a mark or a word, a lit thing's gold and parchment. Editor design values. */
export const INK = 0x14110c;
export const LIGHT = 0xfff6de;
export const GOLD = 0xffe9a8;
export const PARCHMENT = 0xf6ecd4;
/** No tint: a sprite or a word in its own colours. */
export const UNTINTED = 0xffffff;
/** The edge of a plate that notes something, and of one that says why a click is refused. */
export const NOTE_EDGE = 0xb58a3f;
export const REFUSED_EDGE = 0xc4161c;

/** How wide a plate's edge is, in screen px. */
const PLATE_EDGE_PX = 1;

/** The typeface of a word over the map, and its size in screen px. */
export const LABEL_FONT = 'Alegreya Sans, sans-serif';
export const LABEL_PX = 13;
/** A plate's back: dark, or warm under a lit thing's word and the region tool's. */
export const LABEL_BACK = 0x0f1512;
export const WARM_LABEL_BACK = 0x3a2c10;

/** How a plate sits round its words, in screen px: its padding, how far below its anchor it hangs, and its
 *  back. */
export interface PlateStyle {
  readonly padX: number;
  readonly padY: number;
  readonly gap: number;
  readonly back: number;
  readonly backAlpha: number;
}

/** The plate behind words of `size`, centred under its anchor `style.gap` px below it, edged in `edge`. */
export function drawLabelPlate(
  plate: Graphics,
  size: { readonly width: number; readonly height: number },
  style: PlateStyle,
  edge: number,
): void {
  plate
    .clear()
    .rect(
      -size.width / 2 - style.padX,
      style.gap - style.padY,
      size.width + 2 * style.padX,
      size.height + 2 * style.padY,
    )
    .fill({ color: style.back, alpha: style.backAlpha })
    .stroke({ color: edge, width: PLATE_EDGE_PX });
}
