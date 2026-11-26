import { ASSET_ID_HEX_DIGITS, type MapAssetFile } from '@open-northland/data/map-format';
import { gzipParts } from '@open-northland/net-client';
import type { MapTransferDocuments } from './documents.js';

/**
 * The room envelope's layout, which travels and is cached as its gzip, base64 encoded; the relay
 * limit bounds the compressed bytes. Integers are 32-bit little-endian. A header holds
 * `ENVELOPE_MAGIC`, the version and the byte length of the documents; the documents follow as UTF-8
 * JSON, then each file as its id in ASCII, its byte length and its bytes, in `meta.assets` order. No
 * file passes through the JSON, and a map whose files do not travel has none after it.
 */
export const ENVELOPE_MAGIC = [0x4f, 0x4e, 0x52, 0x4d];
export const MAP_ENVELOPE_VERSION = 7;
const UINT32_BYTES = 4;
export const ENVELOPE_VERSION_AT = ENVELOPE_MAGIC.length;
export const ENVELOPE_DOCUMENTS_LENGTH_AT = ENVELOPE_VERSION_AT + UINT32_BYTES;
export const ENVELOPE_HEADER_BYTES = ENVELOPE_DOCUMENTS_LENGTH_AT + UINT32_BYTES;
/** One file's header: its id's hex digits, then its byte length. */
export const FILE_LENGTH_AT = ASSET_ID_HEX_DIGITS;
export const FILE_HEADER_BYTES = FILE_LENGTH_AT + UINT32_BYTES;

/** The gzip of the envelope of `documents` and the asset `files` in their order. */
export function mapEnvelopeGzip(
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
