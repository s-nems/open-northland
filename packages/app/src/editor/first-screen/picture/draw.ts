import {
  type PictureColour,
  type PicturePixels,
  type PicturePlan,
  UNRECOGNISED,
} from '@open-northland/editor/terrain';
import { rgbChannels, rgbColour } from '../../layers/rgb.js';

const CHANNELS = 4;
const RGB = 3;
const PALETTE_ENTRIES = 0x100;
const OPAQUE = 0xff;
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
    data.set(rgbChannels(colour), at * CHANNELS);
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
    return canvasOf(width, height, (at) =>
      rgbColour(rgba[at * CHANNELS] ?? 0, rgba[at * CHANNELS + 1] ?? 0, rgba[at * CHANNELS + 2] ?? 0),
    );
  }
  const { palette } = pixels;
  const colours = Array.from({ length: PALETTE_ENTRIES }, (_, index) =>
    palette === undefined
      ? rgbColour(index, index, index)
      : rgbColour(palette[index * RGB] ?? 0, palette[index * RGB + 1] ?? 0, palette[index * RGB + 2] ?? 0),
  );
  return canvasOf(width, height, (at) => colours[pixels.pixels[at] ?? 0] ?? 0);
}

/** The map `plan` lays, a cell a pixel in its ground's colour from `colourOf`, a cell of a colour
 *  outside the legend in {@link STRANGE_PINK}. */
export function mapCanvas(
  plan: Pick<PicturePlan, 'size' | 'names' | 'cells'>,
  colourOf: (material: string) => number,
): HTMLCanvasElement {
  const colours = plan.names.map(colourOf);
  return canvasOf(plan.size.width, plan.size.height, (at) => {
    const index = plan.cells[at] ?? UNRECOGNISED;
    return index === UNRECOGNISED ? STRANGE_PINK : (colours[index] ?? STRANGE_PINK);
  });
}
