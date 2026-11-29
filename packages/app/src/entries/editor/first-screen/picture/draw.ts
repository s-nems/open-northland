import {
  type PictureColour,
  type PicturePixels,
  type PicturePlan,
  UNRECOGNISED,
} from '@open-northland/editor/terrain';
import { encodePcx } from '@open-northland/formats/pcx';

const CHANNELS = 4;
const RGB = 3;
const OPAQUE = 0xff;
const PALETTE_ENTRIES = 0x100;
const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
/** What the map preview paints a cell of a colour outside the legend with: a pink no ground has. An
 *  editor design value. */
export const STRANGE_PINK = 0xff3fb4;

/** A canvas of `width x height` px whose pixel `at` `colourAt` gives as `0xRRGGBB`. */
function canvasOf(width: number, height: number, colourAt: (at: number) => number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (context === null) return canvas;
  const image = context.createImageData(width, height);
  const { data } = image;
  for (let at = 0; at < width * height; at++) {
    const colour = colourAt(at);
    data[at * CHANNELS] = (colour >> RED_SHIFT) & OPAQUE;
    data[at * CHANNELS + 1] = (colour >> GREEN_SHIFT) & OPAQUE;
    data[at * CHANNELS + 2] = colour & OPAQUE;
    data[at * CHANNELS + RGB] = OPAQUE;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

/** The picture as the author drew it, a pixel a pixel; a palette picture without a palette shows its
 *  indexes as greys. */
export function pictureCanvas(pixels: PicturePixels): HTMLCanvasElement {
  const { width, height } = pixels;
  if (pixels.kind === 'rgba') {
    const { rgba } = pixels;
    return canvasOf(
      width,
      height,
      (at) =>
        ((rgba[at * CHANNELS] ?? 0) << RED_SHIFT) |
        ((rgba[at * CHANNELS + 1] ?? 0) << GREEN_SHIFT) |
        (rgba[at * CHANNELS + 2] ?? 0),
    );
  }
  const { palette } = pixels;
  const colours = Array.from({ length: PALETTE_ENTRIES }, (_, index) =>
    palette === undefined
      ? (index << RED_SHIFT) | (index << GREEN_SHIFT) | index
      : ((palette[index * RGB] ?? 0) << RED_SHIFT) |
        ((palette[index * RGB + 1] ?? 0) << GREEN_SHIFT) |
        (palette[index * RGB + 2] ?? 0),
  );
  return canvasOf(width, height, (at) => colours[pixels.pixels[at] ?? 0] ?? 0);
}

/** The map `plan` lays, a cell a pixel in its ground's colour from `colourOf`, a cell of a colour
 *  outside the legend in {@link STRANGE_PINK}. */
export function mapCanvas(plan: PicturePlan, colourOf: (material: string) => number): HTMLCanvasElement {
  const colours = plan.names.map(colourOf);
  return canvasOf(plan.size.width, plan.size.height, (at) => {
    const index = plan.cells[at] ?? UNRECOGNISED;
    return index === UNRECOGNISED ? STRANGE_PINK : (colours[index] ?? STRANGE_PINK);
  });
}

/**
 * The template „Pobierz wzór” gives: a PCX of `side x side` pixels all of the material `ground`,
 * whose palette holds every row of `legend` at its index, so a paint program offers the legend's
 * colours as its palette. The other entries stay black.
 */
export function templatePcx(
  legend: readonly PictureColour[],
  ground: string,
  side: number,
): Uint8Array<ArrayBuffer> {
  const palette = new Uint8Array(PALETTE_ENTRIES * RGB);
  for (const { index, colour } of legend) {
    palette.set(
      [(colour >> RED_SHIFT) & OPAQUE, (colour >> GREEN_SHIFT) & OPAQUE, colour & OPAQUE],
      index * RGB,
    );
  }
  const fill = legend.find((row) => row.material === ground)?.index ?? 0;
  return new Uint8Array(
    encodePcx({ width: side, height: side, pixels: new Uint8Array(side * side).fill(fill), palette }),
  );
}
