import { pictureHeader } from '@open-northland/formats/picture-header';
import { DEFAULT_IMPORT_LIMITS } from '@open-northland/map-import/input';

const PNG_SIGNATURE_BYTES = 8;
const CHUNK_OVERHEAD = 12;
const CHUNK_TYPE_OFFSET = 4;
const IHDR_BYTES = 13;
const IHDR = 0x49484452;
const IDAT = 0x49444154;
const IEND = 0x49454e44;

/** Bounds a PNG's dimensions, as its header declares them, before a browser decodes it, and rejects
 *  an incomplete container: the header chunk first, image data, and the end chunk last. */
export function boundedMapPicture(bytes: Uint8Array): boolean {
  const header = pictureHeader(bytes);
  if (header?.format !== 'png' || header.width * header.height > DEFAULT_IMPORT_LIMITS.picturePixels)
    return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = PNG_SIGNATURE_BYTES;
  let sawData = false;
  let sawHeader = false;
  while (offset + CHUNK_OVERHEAD <= bytes.byteLength) {
    const length = view.getUint32(offset);
    const type = view.getUint32(offset + CHUNK_TYPE_OFFSET);
    const end = offset + CHUNK_OVERHEAD + length;
    if (end > bytes.byteLength) return false;
    if (!sawHeader && type !== IHDR) return false;
    if (type === IHDR) {
      if (sawHeader || length !== IHDR_BYTES) return false;
      sawHeader = true;
    }
    if (type === IDAT && length > 0) sawData = true;
    if (type === IEND) return sawData && length === 0 && end === bytes.byteLength;
    offset = end;
  }
  return false;
}
