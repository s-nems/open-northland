import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { ASSET_ID_HEX_DIGITS, AssetId } from '@open-northland/data';
import { z } from 'zod';
import { Label } from './ids.js';
import { PNG_SIGNATURE } from './picture.js';

const MIB = 1024 * 1024;
const MAX_PICTURE_BYTES = 2 * MIB;
/** The longest side of a picture, in px. */
export const MAX_PICTURE_SIDE = 1024;
/** How a recording is encoded: speech and sound effects mono at a low rate, music stereo at a rate
 *  that keeps it clean (MAP-FORMAT.md "Recording conversion"). `maxBytes` is what the cap on one file
 *  of the profile is; the longest recording of it is that many bytes at its rate. */
export const RECORDING_PROFILES = {
  voice: { channels: 1, bitrate: 32_000, maxBytes: MIB + MIB / 2 },
  music: { channels: 2, bitrate: 96_000, maxBytes: 6 * MIB },
} as const;
export type RecordingProfile = keyof typeof RECORDING_PROFILES;
const BITS_PER_BYTE = 8;
/** The longest recording of `profile`: about 393 s of voice, 524 s of music. */
export function maxRecordingSeconds(profile: RecordingProfile): number {
  const { maxBytes, bitrate } = RECORDING_PROFILES[profile];
  return (maxBytes * BITS_PER_BYTE) / bitrate;
}
/** The profile a stored recording of `channels` channels is held to, or null for a count none takes. */
export function recordingProfileOf(channels: number): RecordingProfile | null {
  if (channels === RECORDING_PROFILES.voice.channels) return 'voice';
  if (channels === RECORDING_PROFILES.music.channels) return 'music';
  return null;
}
/** The most bytes one film file holds, a design value: as large as a room's largest transfer
 *  (`MAX_BLOB_BYTES` of the net protocol). A film is WebM with one VP9 picture and at most one Opus
 *  sound track. */
export const MAX_FILM_BYTES = 32 * MIB;
/** A film's largest picture in px, a design value: 480 lines, as wide as 16:9 makes them to an even
 *  width. */
export const MAX_FILM_WIDTH = 854;
export const MAX_FILM_HEIGHT = 480;
/** The video bitrate in bit/s a film is encoded at when its length leaves room, a design value for
 *  VP9 at the largest picture; a longer film gets less so it fits `MAX_FILM_BYTES`. */
export const FILM_VIDEO_BITRATE = 1_000_000;
/** A film's sound bitrate in bit/s, Opus at 48 kHz in mono or stereo: a design value between a voice
 *  recording's and music's (`RECORDING_PROFILES`). */
export const FILM_SOUND_BITRATE = 80_000;
/** The lowest video bitrate a film is encoded at, a design value; a film that would need less to fit
 *  `MAX_FILM_BYTES` is refused as too long, which with sound is one of about 16 minutes. */
export const MIN_FILM_VIDEO_BITRATE = 200_000;
/** The cap on one recording file of either profile. */
const MAX_RECORDING_BYTES = Math.max(RECORDING_PROFILES.voice.maxBytes, RECORDING_PROFILES.music.maxBytes);
/** The most assets one map lists. */
export const MAX_MAP_ASSETS = 512;
/** The most bytes the assets of one map hold together. */
export const MAX_MAP_ASSET_BYTES = 24 * MIB;

const side = z.number().int().min(1).max(MAX_PICTURE_SIDE);

/** A picture stored as `type`, under the same caps whichever type it is. */
const picture = <Type extends string>(type: Type) =>
  z.strictObject({
    id: AssetId,
    type: z.literal(type),
    bytes: z.number().int().min(1).max(MAX_PICTURE_BYTES),
    width: side,
    height: side,
    label: Label.optional(),
  });

/** A picture or recording of the map, named by its bytes. */
export const Asset = z.discriminatedUnion('type', [
  picture('image/png'),
  /** A still WebP, lossy or lossless (RFC 9649). */
  picture('image/webp'),
  /** Ogg Opus, 48 kHz, mono or stereo (`RECORDING_PROFILES`). */
  z.strictObject({
    id: AssetId,
    type: z.literal('audio/ogg'),
    bytes: z.number().int().min(1).max(MAX_RECORDING_BYTES),
    label: Label.optional(),
  }),
]);
export type Asset = z.infer<typeof Asset>;

/** The types a picture is stored as. */
export const PICTURE_TYPES = ['image/png', 'image/webp'] as const satisfies readonly Asset['type'][];
export type PictureType = (typeof PICTURE_TYPES)[number];
export type PictureAsset = Extract<Asset, { readonly type: PictureType }>;

/** Whether an asset of `type` is a picture. */
export function isPictureType(type: string): type is PictureType {
  return (PICTURE_TYPES as readonly string[]).includes(type);
}

/** Whether `asset` is a picture. */
export function isPictureAsset(asset: Asset): asset is PictureAsset {
  return isPictureType(asset.type);
}

/** The extension each asset type is stored under. */
export const ASSET_EXTENSIONS = {
  'image/png': '.png',
  'image/webp': '.webp',
  'audio/ogg': '.ogg',
} as const satisfies Record<Asset['type'], string>;

/** The map's recordings in the order `meta.assets` lists them: a rule line's recording lowers to its
 *  place here, which the game reads back to play it. */
export function recordingIds(assets: readonly Asset[]): AssetId[] {
  return assets.filter((asset) => !isPictureAsset(asset)).map((asset) => asset.id);
}

/** What a place that names an asset takes: a picture of either type, or a recording. */
export type AssetKind = 'picture' | 'recording';

export function assetKindOf(type: Asset['type']): AssetKind {
  return isPictureType(type) ? 'picture' : 'recording';
}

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
  'image/webp': MAX_PICTURE_BYTES,
  'audio/ogg': MAX_RECORDING_BYTES,
};

/** The id of an asset with these stored bytes. */
export function assetIdOf(bytes: Uint8Array): AssetId {
  return bytesToHex(sha256(bytes)).slice(0, ASSET_ID_HEX_DIGITS);
}

/** The bytes every file of a type holds at its start, as offset and bytes: the PNG signature, a
 *  WebP's `RIFF` form of type `WEBP` (RFC 9649 section 2.4), and the capture pattern of an Ogg page
 *  (RFC 3533). */
const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));
const WEBP_FORM_AT = 8;
const ASSET_SIGNATURES: readonly (readonly [
  Asset['type'],
  readonly (readonly [number, readonly number[]])[],
])[] = [
  ['image/png', [[0, PNG_SIGNATURE]]],
  [
    'image/webp',
    [
      [0, ascii('RIFF')],
      [WEBP_FORM_AT, ascii('WEBP')],
    ],
  ],
  ['audio/ogg', [[0, ascii('OggS')]]],
];

/** The asset type whose files open as `bytes` do, or null when none does. */
export function assetTypeOf(bytes: Uint8Array): Asset['type'] | null {
  const match = ASSET_SIGNATURES.find(([, parts]) =>
    parts.every(([at, signature]) => signature.every((byte, i) => bytes[at + i] === byte)),
  );
  return match?.[0] ?? null;
}
