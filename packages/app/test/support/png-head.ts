const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The header chunk after the signature: its length and type, then width and height. */
const IHDR_LENGTH_AT = 8;
const IHDR_TYPE_AT = 12;
const IHDR_WIDTH_AT = 16;
const IHDR_HEIGHT_AT = 20;
const IHDR_END = 24;
const IHDR_BYTES = 13;

/** A PNG's signature and header chunk for `width` by `height` px, then `tail`: as much of a picture
 *  as the asset stage reads, which checks bytes and sides, never pixels. */
export function pngHeaded(width: number, height: number, ...tail: number[]): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(IHDR_END + tail.length);
  const view = new DataView(bytes.buffer);
  bytes.set(PNG_SIGNATURE);
  view.setUint32(IHDR_LENGTH_AT, IHDR_BYTES);
  bytes.set(new TextEncoder().encode('IHDR'), IHDR_TYPE_AT);
  view.setUint32(IHDR_WIDTH_AT, width);
  view.setUint32(IHDR_HEIGHT_AT, height);
  bytes.set(tail, IHDR_END);
  return bytes;
}
