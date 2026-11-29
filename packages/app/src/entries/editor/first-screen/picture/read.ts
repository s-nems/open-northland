import { MAP_SIDE, sideRefusal } from '@open-northland/editor/model';
import type { PicturePixels } from '@open-northland/editor/terrain';
import { decodePcx, pcxHeader } from '@open-northland/formats/pcx';

/** The largest file „Nowa mapa” reads as a map picture: a PNG of the largest map, uncompressed at 16
 *  bits a channel, takes 8 MB. An editor design value. */
export const MOST_PICTURE_MIB = 16;
const MIB = 1024 * 1024;
export const MOST_PICTURE_BYTES = MOST_PICTURE_MIB * MIB;

/** Why a file gives no map picture: too large a file, not a PCX or PNG, a PCX of other than 256
 *  palette colours or of a layout the decoder does not read, a picture of a side no map has, or bytes
 *  no decoder reads. */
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
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
/** Where the first chunk's type and IHDR's sides sit (PNG spec section 11.2.2). */
const PNG_FIRST_TYPE = 12;
const PNG_WIDTH = 16;
const PNG_HEIGHT = 20;
const PNG_HEADER_END = 24;
const IHDR = 'IHDR';

const isPng = (bytes: Uint8Array): boolean => PNG_SIGNATURE.every((byte, at) => bytes[at] === byte);

/** The refusal of a picture `width x height`, null for a side every map may have. */
function sidesRefusal(width: number, height: number): PictureReadRefusal | null {
  return sideRefusal(width) === null && sideRefusal(height) === null
    ? null
    : { refused: 'side', width, height };
}

/** The palette picture `bytes` hold, checked from its header before a pixel is allocated: an 8-bit
 *  PCX of one plane and a side a map has, RLE-packed in rows as long as the decoder reads them. */
export function readPcxPicture(bytes: Uint8Array): PicturePixels | PictureReadRefusal {
  let header: ReturnType<typeof pcxHeader>;
  try {
    header = pcxHeader(bytes);
  } catch {
    return { refused: 'broken' };
  }
  if (header.bitsPerPixel !== PCX_BITS || header.planes !== PCX_PLANES) return { refused: 'pcxColours' };
  const sides = sidesRefusal(header.width, header.height);
  if (sides !== null) return sides;
  if (!header.rleMarked || header.bytesPerLine !== ((header.width + 1) & ~1)) return { refused: 'pcxLayout' };
  try {
    const { width, height, pixels, palette } = decodePcx(bytes, MAP_SIDE.most * MAP_SIDE.most);
    return { kind: 'indexed', width, height, pixels, palette };
  } catch {
    return { refused: 'broken' };
  }
}

/** The sides a PNG's header declares, null for bytes without a PNG header. */
export function pngSides(bytes: Uint8Array): { readonly width: number; readonly height: number } | null {
  if (bytes.length < PNG_HEADER_END || !isPng(bytes)) return null;
  const type = String.fromCharCode(...bytes.subarray(PNG_FIRST_TYPE, PNG_WIDTH));
  if (type !== IHDR) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(PNG_WIDTH), height: view.getUint32(PNG_HEIGHT) };
}

/** The pixels of the PNG `bytes` as the browser decodes them, its colours as written, once its header
 *  declared sides a map has. */
async function readPngPicture(bytes: Uint8Array<ArrayBuffer>): Promise<PicturePixels | PictureReadRefusal> {
  const sides = pngSides(bytes);
  if (sides === null) return { refused: 'broken' };
  const refused = sidesRefusal(sides.width, sides.height);
  if (refused !== null) return refused;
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
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext('2d');
    if (context === null) return { refused: 'broken' };
    context.drawImage(bitmap, 0, 0);
    return { kind: 'rgba', width, height, rgba: context.getImageData(0, 0, width, height).data };
  } finally {
    bitmap.close();
  }
}

/** The pixels of the map picture `file` holds, a PCX or a PNG told apart by their first bytes, or why
 *  it gives none. The file's size is checked before it is read. */
export async function readMapPicture(file: Blob): Promise<PicturePixels | PictureReadRefusal> {
  if (file.size > MOST_PICTURE_BYTES) return { refused: 'fileSize', bytes: file.size };
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { refused: 'broken' };
  }
  if (isPng(bytes)) return readPngPicture(bytes);
  if (bytes[0] === PCX_MARK) return readPcxPicture(bytes);
  return { refused: 'format' };
}
