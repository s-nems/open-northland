import type { PictureEncoding, PictureSides } from '@open-northland/editor/assets';
import { webpPicture } from '@open-northland/map-format';
import type { DecodedPicture } from './serve.js';

const PNG = 'image/png';
const WEBP = 'image/webp';
/** The quality a picture is written at as lossy WebP, from 0 to 1: an editor design value for
 *  photographs, which writes a 1024 px photograph in a fifteenth of its PNG. */
const PHOTOGRAPH_WEBP_QUALITY = 0.8;
/** At the highest quality Chromium writes lossless WebP, which keeps small pixel art exact; another
 *  engine may write its largest lossy file, which the fit weighs as lossy. */
const LOSSLESS_WEBP_QUALITY = 1;

/** The bytes of a canvas written as `type`, with the type the browser actually wrote: one that
 *  cannot write a type writes PNG instead, as Safari does for WebP. */
export async function canvasFile(canvas: OffscreenCanvas, type: string, quality?: number) {
  const blob = await canvas.convertToBlob(quality === undefined ? { type } : { type, quality });
  return { type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) };
}

/** `canvas`'s picture at `sides` as WebP when it is a file the map's own check reads at those sides;
 *  its bitstream says whether it kept every pixel. */
async function webpOf(
  canvas: OffscreenCanvas,
  sides: PictureSides,
  quality: number,
): Promise<PictureEncoding[]> {
  const { type, bytes } = await canvasFile(canvas, WEBP, quality);
  const read = type === WEBP ? webpPicture(bytes) : null;
  if (read === null || read.width !== sides.width || read.height !== sides.height) return [];
  return [{ type: WEBP, bytes, lossy: !read.lossless }];
}

/** Whether this browser's canvas writes WebP, asked by writing one pixel, never by its name. */
async function writesWebp(): Promise<boolean> {
  try {
    const pixel = { width: 1, height: 1 };
    const canvas = new OffscreenCanvas(pixel.width, pixel.height);
    // A canvas without a context has nothing to write.
    canvas.getContext('2d')?.fillRect(0, 0, pixel.width, pixel.height);
    return (await webpOf(canvas, pixel, PHOTOGRAPH_WEBP_QUALITY)).length > 0;
  } catch {
    return false;
  }
}

/**
 * The picture `bytes` hold as the browser decodes it (`createImageBitmap`: its first frame, turned
 * as its EXIF says), written as {@link bitmapPicture} writes it; null when no decoder reads it.
 */
export async function browserPicture(bytes: Uint8Array<ArrayBuffer>): Promise<DecodedPicture | null> {
  try {
    return await bitmapPicture(await createImageBitmap(new Blob([bytes])));
  } catch {
    return null;
  }
}

/** `bitmap` written by one `OffscreenCanvas` at each size asked for: as PNG, and where the browser
 *  writes WebP also as lossy and lossless WebP. The picture owns the bitmap and closes it. */
export async function bitmapPicture(bitmap: ImageBitmap): Promise<DecodedPicture> {
  const webp = await writesWebp();
  // Sized at each write, so it never holds the whole decoded picture a second time.
  const canvas = new OffscreenCanvas(1, 1);
  return {
    width: bitmap.width,
    height: bitmap.height,
    async encode(sides) {
      canvas.width = sides.width;
      canvas.height = sides.height;
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('upload: no 2d context to write a picture');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, sides.width, sides.height);
      const png = { type: PNG, bytes: (await canvasFile(canvas, PNG)).bytes, lossy: false } as const;
      if (!webp) return [png];
      const photograph = await webpOf(canvas, sides, PHOTOGRAPH_WEBP_QUALITY);
      const best = await webpOf(canvas, sides, LOSSLESS_WEBP_QUALITY);
      return [png, ...photograph, ...best];
    },
    close: () => bitmap.close(),
  };
}
