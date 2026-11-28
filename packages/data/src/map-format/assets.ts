import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { ASSET_ID_HEX_DIGITS, AssetId } from './ids.js';

const MIB = 1024 * 1024;
const MAX_PICTURE_BYTES = 2 * MIB;
/** The longest side of a picture, in px. */
export const MAX_PICTURE_SIDE = 1024;
const MAX_RECORDING_BYTES = MIB + MIB / 2;
/** Every recording is mono (MAP-FORMAT.md "Assets"). */
export const RECORDING_CHANNELS = 1;
/** Every recording's bit rate (MAP-FORMAT.md "Recording conversion"). */
export const RECORDING_BITRATE = 32_000;
const BITS_PER_BYTE = 8;
/** The longest recording the cap holds at that rate, about 393 s. */
export const MAX_RECORDING_SECONDS = (MAX_RECORDING_BYTES * BITS_PER_BYTE) / RECORDING_BITRATE;
/** The most assets one map lists. */
export const MAX_MAP_ASSETS = 512;
/** The most bytes the assets of one map hold together. */
export const MAX_MAP_ASSET_BYTES = 24 * MIB;

const side = z.number().int().min(1).max(MAX_PICTURE_SIDE);

/** A picture or recording of the map, named by its bytes. */
export const Asset = z.discriminatedUnion('type', [
  z.strictObject({
    id: AssetId,
    type: z.literal('image/png'),
    bytes: z.number().int().min(1).max(MAX_PICTURE_BYTES),
    width: side,
    height: side,
  }),
  /** Ogg Opus, mono, 48 kHz. */
  z.strictObject({
    id: AssetId,
    type: z.literal('audio/ogg'),
    bytes: z.number().int().min(1).max(MAX_RECORDING_BYTES),
  }),
]);
export type Asset = z.infer<typeof Asset>;

/** `meta.assets`. The caps on one file, on the count and on the bytes together refuse the map. */
export const MapAssets = z
  .array(Asset)
  .max(MAX_MAP_ASSETS)
  .refine((assets) => assets.reduce((total, asset) => total + asset.bytes, 0) <= MAX_MAP_ASSET_BYTES, {
    message: `assets hold more than ${MAX_MAP_ASSET_BYTES} bytes together`,
  });

/** The most bytes one file of each asset type holds. */
export const ASSET_MAX_BYTES: Readonly<Record<Asset['type'], number>> = {
  'image/png': MAX_PICTURE_BYTES,
  'audio/ogg': MAX_RECORDING_BYTES,
};

/** The id of an asset with these stored bytes. */
export function assetIdOf(bytes: Uint8Array): AssetId {
  return bytesToHex(sha256(bytes)).slice(0, ASSET_ID_HEX_DIGITS);
}

/** The bytes every file of a type opens with: the PNG signature, and the capture pattern of an Ogg
 *  page (RFC 3533). */
const ASSET_SIGNATURES: readonly (readonly [Asset['type'], readonly number[]])[] = [
  ['image/png', [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  ['audio/ogg', [0x4f, 0x67, 0x67, 0x53]],
];

/** The asset type whose files open as `bytes` do, or null when none does. */
export function assetTypeOf(bytes: Uint8Array): Asset['type'] | null {
  const match = ASSET_SIGNATURES.find(([, signature]) => signature.every((byte, at) => bytes[at] === byte));
  return match?.[0] ?? null;
}

/** A PNG's first chunk is its header (PNG specification, "IHDR Image header"): after the signature,
 *  the chunk's length, 13, and its type, then the width and height as big-endian 32-bit numbers. */
const PNG_IHDR_LENGTH_AT = 8;
const PNG_IHDR_TYPE_AT = 12;
const PNG_WIDTH_AT = 16;
const PNG_HEIGHT_AT = 20;
const PNG_IHDR_END = 24;
const PNG_IHDR_BYTES = 13;
const PNG_IHDR_TYPE = 'IHDR';

/** The sides in px a PNG's header chunk gives, or null when `bytes` do not open with one. */
export function pngSides(bytes: Uint8Array): { readonly width: number; readonly height: number } | null {
  if (bytes.length < PNG_IHDR_END) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const typed = [...PNG_IHDR_TYPE].every((char, i) => bytes[PNG_IHDR_TYPE_AT + i] === char.charCodeAt(0));
  if (!typed || view.getUint32(PNG_IHDR_LENGTH_AT) !== PNG_IHDR_BYTES) return null;
  return { width: view.getUint32(PNG_WIDTH_AT), height: view.getUint32(PNG_HEIGHT_AT) };
}
