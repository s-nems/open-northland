import { ASSET_ID_HEX_DIGITS } from '@open-northland/data';
import type { Asset, MapAssetFile } from '@open-northland/data/map-format';
import { gzipParts } from '@open-northland/net-client';
import { MAX_BLOB_BYTES } from '@open-northland/net-protocol';
import { mapAssetsProblem } from '../map-source/asset-check.js';
import type { MapTransferDocuments } from './documents.js';

/**
 * The room envelope's layout, which travels and is cached as its gzip, base64 encoded; the relay
 * limit bounds the compressed bytes. Integers are 32-bit little-endian. A header holds
 * `ENVELOPE_MAGIC`, the version and the byte length of the documents; the documents follow as UTF-8
 * JSON, then each file as its id in ASCII, its byte length and its bytes, in `meta.assets` order. No
 * file passes through the JSON, and a map whose files do not travel has none after it.
 */
export const ENVELOPE_MAGIC = [0x4f, 0x4e, 0x52, 0x4d];
export const MAP_ENVELOPE_VERSION = 8;
const UINT32_BYTES = 4;
export const ENVELOPE_VERSION_AT = ENVELOPE_MAGIC.length;
export const ENVELOPE_DOCUMENTS_LENGTH_AT = ENVELOPE_VERSION_AT + UINT32_BYTES;
export const ENVELOPE_HEADER_BYTES = ENVELOPE_DOCUMENTS_LENGTH_AT + UINT32_BYTES;
/** One file's header: its id's hex digits, then its byte length. */
export const FILE_LENGTH_AT = ASSET_ID_HEX_DIGITS;
export const FILE_HEADER_BYTES = FILE_LENGTH_AT + UINT32_BYTES;

/** The gzip of the envelope of `documents` and the asset `files` in their order. */
function mapEnvelopeGzip(
  mapId: string,
  documents: MapTransferDocuments,
  files: ReadonlyMap<string, MapAssetFile> | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const text = new TextEncoder().encode(JSON.stringify({ mapId, ...documents }));
  const header = new Uint8Array(ENVELOPE_HEADER_BYTES);
  const view = new DataView(header.buffer);
  header.set(ENVELOPE_MAGIC);
  view.setUint32(ENVELOPE_VERSION_AT, MAP_ENVELOPE_VERSION, true);
  view.setUint32(ENVELOPE_DOCUMENTS_LENGTH_AT, text.byteLength, true);
  const parts: Uint8Array<ArrayBuffer>[] = [header, text];
  for (const [id, file] of files ?? []) {
    const entry = new Uint8Array(FILE_HEADER_BYTES);
    entry.set(new TextEncoder().encode(id));
    new DataView(entry.buffer).setUint32(FILE_LENGTH_AT, file.bytes.byteLength, true);
    parts.push(entry, new Uint8Array(file.bytes));
  }
  return gzipParts(parts);
}

/** The bytes of the gzip a room sends a joining player for `documents` and `files`, as
 *  `encodeMapTransfer` writes it before the relay limit decides whether the files travel. */
export async function mapEnvelopeBytes(
  mapId: string,
  documents: MapTransferDocuments,
  files: ReadonlyMap<string, MapAssetFile>,
): Promise<number> {
  return (await mapEnvelopeGzip(mapId, documents, files)).byteLength;
}

/** Why a room envelope's files stay behind: the sender's copy of one fails the checks of an installed
 *  map's files, or they and the documents pass the relay limit together. */
export type FilesLeftOut =
  | { readonly kind: 'damaged'; readonly problem: string }
  | { readonly kind: 'tooLarge' };

/** A room envelope's gzip, and why its files stayed behind, null when they travel with it. */
export interface WrittenEnvelope {
  readonly compressed: Uint8Array<ArrayBuffer>;
  readonly leftOut: FilesLeftOut | null;
}

/**
 * The envelope a room sends for `documents` and the `files` its meta document lists in `listing`.
 * The files travel only when they pass the checks every receiver runs and fit the relay limit beside
 * the documents; otherwise the documents go alone. Throws when even they do not fit.
 */
export async function writeRoomEnvelope(
  mapId: string,
  documents: MapTransferDocuments,
  listing: readonly Asset[],
  files: ReadonlyMap<string, MapAssetFile> | null,
): Promise<WrittenEnvelope> {
  let leftOut: FilesLeftOut | null = null;
  if (files !== null && listing.length > 0) {
    const problem = mapAssetsProblem(listing, files);
    if (problem !== null) leftOut = { kind: 'damaged', problem };
    else {
      const compressed = await mapEnvelopeGzip(mapId, documents, files);
      if (compressed.byteLength <= MAX_BLOB_BYTES) return { compressed, leftOut: null };
      leftOut = { kind: 'tooLarge' };
    }
  }
  const compressed = await mapEnvelopeGzip(mapId, documents, null);
  if (compressed.byteLength > MAX_BLOB_BYTES) throw new Error('Map envelope exceeds transfer limit');
  return { compressed, leftOut };
}
