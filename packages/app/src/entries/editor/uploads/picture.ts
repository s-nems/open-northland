import type { DecodedPicture } from './serve.js';

/**
 * The picture `bytes` hold as the browser decodes it (`createImageBitmap`: its first frame, turned
 * as its EXIF says), written as PNG by one `OffscreenCanvas` at each size asked for; null when no
 * decoder reads it.
 */
export async function browserPicture(bytes: Uint8Array<ArrayBuffer>): Promise<DecodedPicture | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes]));
  } catch {
    return null;
  }
  // Sized at each write, so it never holds the whole decoded picture a second time.
  const canvas = new OffscreenCanvas(1, 1);
  return {
    width: bitmap.width,
    height: bitmap.height,
    async encode({ width, height }) {
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('upload: no 2d context to write a picture');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return new Uint8Array(await blob.arrayBuffer());
    },
    close: () => bitmap.close(),
  };
}
