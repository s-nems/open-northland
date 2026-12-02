import { MAP_SIDE, sideRefusal } from '@open-northland/editor/model';
import type { PicturePixels } from '@open-northland/editor/terrain';
import { decodePcx, pcxHeader } from '@open-northland/formats/pcx';
import { pictureHeader } from '@open-northland/formats/picture-header';

/** The largest file „Nowa mapa” reads as a map picture: a PNG of the largest map, uncompressed at 16
 *  bits a channel, takes 8 MB. An editor design value. */
export const MOST_PICTURE_MIB = 16;
const MIB = 1024 * 1024;
export const MOST_PICTURE_BYTES = MOST_PICTURE_MIB * MIB;

/** Why a file gives no map picture: too large a file, not a PCX or PNG, a PCX of other than 256
 *  palette colours or of a layout the decoder does not read, a picture of a side no map has, or bytes
 *  no decoder reads in full. */
export type PictureReadRefusal =
  | { readonly refused: 'fileSize'; readonly bytes: number }
  | { readonly refused: 'format' }
  | { readonly refused: 'pcxColours' }
  | { readonly refused: 'pcxLayout' }
  | { readonly refused: 'side'; readonly width: number; readonly height: number }
  | { readonly refused: 'broken' };

const PCX_MARK = 0x0a;
const PCX_BITS = 8;
const PCX_PLANES = 1;

/** The refusal of a picture `width x height`, null for a side every map may have. */
function sidesRefusal(width: number, height: number): PictureReadRefusal | null {
  return sideRefusal(width) === null && sideRefusal(height) === null
    ? null
    : { refused: 'side', width, height };
}

/**
 * The palette picture `bytes` hold, checked from its header before a pixel is allocated: an 8-bit PCX
 * of one plane and a side a map has, RLE-packed in rows of its width or the width padded to even, as
 * writers differ. A file whose pixel data ends before its last row is refused.
 */
export function readPcxPicture(bytes: Uint8Array): PicturePixels | PictureReadRefusal {
  let header: ReturnType<typeof pcxHeader>;
  try {
    header = pcxHeader(bytes);
  } catch {
    return { refused: 'broken' };
  }
  const { width, height, bytesPerLine } = header;
  if (header.bitsPerPixel !== PCX_BITS || header.planes !== PCX_PLANES) return { refused: 'pcxColours' };
  const sides = sidesRefusal(width, height);
  if (sides !== null) return sides;
  if (!header.rleMarked || bytesPerLine < width || bytesPerLine > width + 1) return { refused: 'pcxLayout' };
  try {
    const { pixels, palette, complete } = decodePcx(bytes, MAP_SIDE.most * MAP_SIDE.most, bytesPerLine);
    return complete ? { kind: 'indexed', width, height, pixels, palette } : { refused: 'broken' };
  } catch {
    return { refused: 'broken' };
  }
}

/** The pixels of the PNG `bytes` of the sides its header declares, as the browser decodes it, its
 *  colours as written. */
async function readPngPicture(
  bytes: Uint8Array<ArrayBuffer>,
  sides: { readonly width: number; readonly height: number },
): Promise<PicturePixels | PictureReadRefusal> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes]), {
      colorSpaceConversion: 'none',
      premultiplyAlpha: 'none',
    });
  } catch {
    return { refused: 'broken' };
  }
  try {
    const { width, height } = bitmap;
    if (width !== sides.width || height !== sides.height) return { refused: 'broken' };
    const context = new OffscreenCanvas(width, height).getContext('2d');
    if (context === null) return { refused: 'broken' };
    context.drawImage(bitmap, 0, 0);
    return { kind: 'rgba', width, height, rgba: context.getImageData(0, 0, width, height).data };
  } catch {
    return { refused: 'broken' };
  } finally {
    bitmap.close();
  }
}

/** The pixels of the map picture `file` holds, a PCX or a PNG told apart by their first bytes, or why
 *  it gives none. The file's size is checked before it is read, a PNG's sides before it is decoded. */
export async function readMapPicture(file: Blob): Promise<PicturePixels | PictureReadRefusal> {
  if (file.size > MOST_PICTURE_BYTES) return { refused: 'fileSize', bytes: file.size };
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { refused: 'broken' };
  }
  const header = pictureHeader(bytes);
  if (header?.format === 'png')
    return sidesRefusal(header.width, header.height) ?? readPngPicture(bytes, header);
  if (header === null && bytes[0] === PCX_MARK) return readPcxPicture(bytes);
  return { refused: 'format' };
}
