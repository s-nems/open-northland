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

/** The typeface of a word over the map, and its size in screen px. */
export const LABEL_FONT = 'Alegreya Sans, sans-serif';
export const LABEL_PX = 13;
/** A plate's back: dark, or warm under a lit thing's word and the region tool's. */
export const LABEL_BACK = 0x0f1512;
export const WARM_LABEL_BACK = 0x3a2c10;
/** Every plate over the map, in screen px: its padding round its words, how far from its anchor its words
 *  stand, how opaque its back is and how wide its edge. */
export const LABEL_PAD_X_PX = 6;
export const LABEL_PAD_Y_PX = 3;
export const LABEL_GAP_PX = 16;
export const LABEL_BACK_ALPHA = 0.94;
const PLATE_EDGE_PX = 1;

/** Where a plate's words stand in its container, and their size. */
export interface PlateWords {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** The plate behind `words` on `back`, edged in `edge` where one is given. */
export function drawLabelPlate(plate: Graphics, words: PlateWords, back: number, edge: number | null): void {
  plate
    .clear()
    .rect(
      words.left - LABEL_PAD_X_PX,
      words.top - LABEL_PAD_Y_PX,
      words.width + 2 * LABEL_PAD_X_PX,
      words.height + 2 * LABEL_PAD_Y_PX,
    )
    .fill({ color: back, alpha: LABEL_BACK_ALPHA });
  if (edge !== null) plate.stroke({ color: edge, width: PLATE_EDGE_PX });
}
