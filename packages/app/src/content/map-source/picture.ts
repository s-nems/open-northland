import {
  ASSET_MAX_BYTES,
  MAX_PICTURE_SIDE,
  type PictureType,
  pictureSides,
} from '@open-northland/data/map-format';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const CHUNK_OVERHEAD = 12;
const CHUNK_TYPE_OFFSET = 4;
const IHDR_BYTES = 13;
const IHDR = 0x49484452;
const IDAT = 0x49444154;
const IEND = 0x49454e44;

/** Whether `bytes` are a whole PNG container: the signature, the header chunk first, image data,
 *  and the end chunk last. Its sides are the asset stage's to check against its listing. */
export function wholeMapPicture(bytes: Uint8Array): boolean {
  if (!PNG_SIGNATURE.every((byte, at) => bytes[at] === byte)) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = PNG_SIGNATURE.length;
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

/** Whether a stored file of picture `type` is one a menu may show: its container is of that type
 *  (`pictureSides` reads none of another), under the format's caps on a picture's bytes and sides and
 *  at least a pixel each way, a PNG whole. A picture the meta document lists is bounded by its
 *  listing; this bounds the one an editor map's row names unlisted, its terrain preview, before a
 *  browser decodes it. */
export function shownMapPicture(type: PictureType, bytes: Uint8Array): boolean {
  if (bytes.byteLength > ASSET_MAX_BYTES[type]) return false;
  const sides = pictureSides(type, bytes);
  if (sides === null || Math.min(sides.width, sides.height) < 1) return false;
  if (Math.max(sides.width, sides.height) > MAX_PICTURE_SIDE) return false;
  return type !== 'image/png' || wholeMapPicture(bytes);
}
