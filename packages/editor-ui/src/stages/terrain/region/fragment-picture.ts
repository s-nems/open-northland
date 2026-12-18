import {
  COLUMN_STEP,
  interiorTriangle,
  type Region,
  ROW_SHIFT,
  ROW_STEP,
  regionSteps,
} from '@open-northland/editor/model';
import { TRIANGLES } from '@open-northland/editor/terrain';
import { TILE_HALF_H, TILE_HALF_W } from '@open-northland/render';

/** The box a fragment's picture fits, in the picture's own pixels: twice the card's frame in design px,
 *  so it stays sharp at an interface scale of two. An editor design value. */
const PICTURE_BOX = { width: 176, height: 128 } as const;
/** Screen px of one step across and of one step down, as the map draws a cell. */
const STEP_PX = { u: (2 * TILE_HALF_W) / COLUMN_STEP, v: TILE_HALF_H / ROW_STEP } as const;
const OPAQUE = 0xff;
/** What marks a landscape object and a unit on the picture, `0xRRGGBB`. Editor design values. */
const OBJECT_MARK = 0x1c2416;
const UNIT_MARK = 0xfff2c8;
const RGBA = 4;

/**
 * `region` drawn small: each triangle in its ground's colour (`regionColours`), a dark dot on each
 * landscape object and a light one on each unit, in the proportions the map draws its cells in. It
 * reads the region once per pixel of the picture, never once per cell, so a copy of a whole map costs
 * what a small island does. Null for a region of a single row or column, which holds no triangle.
 */
export function fragmentPixels(region: Region, colours: Uint32Array): ImageData | null {
  const across = COLUMN_STEP * region.columns - ROW_SHIFT;
  const down = ROW_STEP * (region.rows - 1);
  if (region.columns < 2 || down === 0) return null;
  const scale = Math.min(PICTURE_BOX.width / (across * STEP_PX.u), PICTURE_BOX.height / (down * STEP_PX.v));
  const width = Math.max(1, Math.round(across * STEP_PX.u * scale));
  const height = Math.max(1, Math.round(down * STEP_PX.v * scale));
  const image = new ImageData(width, height);
  const paint = (x: number, y: number, colour: number): void => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const at = (y * width + x) * RGBA;
    image.data[at] = (colour >> 16) & OPAQUE;
    image.data[at + 1] = (colour >> 8) & OPAQUE;
    image.data[at + 2] = colour & OPAQUE;
    image.data[at + 3] = OPAQUE;
  };
  for (let y = 0; y < height; y++) {
    const v = ((y + 0.5) / height) * down;
    const row = Math.min(region.rows - 2, Math.floor(v / ROW_STEP));
    /** How far down the band between two rows of vertices the pixel lies, 0 to 1. */
    const depth = v / ROW_STEP - row;
    const shift = ((row + region.shift) & 1) * ROW_SHIFT;
    for (let x = 0; x < width; x++) {
      const u = ((x + 0.5) / width) * across;
      // In vertex steps of this row: an A hangs from its vertex and widens going down, a B lies between two.
      const along = (u - shift) / COLUMN_STEP;
      const nearest = Math.round(along);
      const inA = Math.abs(along - nearest) * 2 <= depth;
      const column = inA ? nearest : Math.floor(along);
      if (column < 0 || column >= region.columns) continue;
      if (!interiorTriangle(region, row, column, inA ? 'a' : 'b')) continue;
      paint(x, y, colours[(row * region.columns + column) * TRIANGLES + (inA ? 0 : 1)] ?? 0);
    }
  }
  const mark = (at: number, colour: number): void => {
    const [u, v] = regionSteps(region, at);
    paint(Math.floor((u / across) * width), Math.floor((v / down) * height), colour);
  };
  for (const at of region.nodes.objects.at) mark(at, OBJECT_MARK);
  for (const { at } of region.units) mark(at, UNIT_MARK);
  return image;
}

/** `pixels` as the bytes of a PNG; null where the page cannot draw or encode one. */
export async function pngOf(pixels: ImageData): Promise<Uint8Array | null> {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const context = canvas.getContext('2d');
  if (context === null) return null;
  context.putImageData(pixels, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  return blob === null ? null : new Uint8Array(await blob.arrayBuffer());
}
