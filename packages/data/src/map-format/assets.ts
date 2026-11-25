import { z } from 'zod';
import { AssetId } from './ids.js';

const MIB = 1024 * 1024;
const MAX_PICTURE_BYTES = 2 * MIB;
/** The longest side of a picture, in px. */
const MAX_PICTURE_SIDE = 1024;
const MAX_RECORDING_BYTES = MIB + MIB / 2;
const MAX_MAP_ASSETS = 512;
const MAX_MAP_ASSET_BYTES = 24 * MIB;

const side = z.number().int().min(1).max(MAX_PICTURE_SIDE);

/** A picture or recording of the map, named by its bytes. */
const Asset = z.discriminatedUnion('type', [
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
