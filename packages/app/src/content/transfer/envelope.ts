import { bytesToBase64 } from '@open-northland/data';
import type { MapAssetFile } from '@open-northland/data/map-format';
import { gzipText } from '@open-northland/net-client';
import type { MapTransferDocuments } from './documents.js';

/** The envelope's JSON travels and is cached as its gzip, base64 encoded; the relay limit bounds the
 *  compressed bytes. */
export const MAP_ENVELOPE_VERSION = 7;
/** One asset file in the envelope: its id and its bytes as base64. */
export interface EnvelopeAsset {
  readonly id: string;
  readonly data: string;
}

/** The gzip of the envelope of `documents` and the asset `files` in their order; `assets` is null when
 *  no file travels. */
export function mapEnvelopeGzip(
  mapId: string,
  documents: MapTransferDocuments,
  files: ReadonlyMap<string, MapAssetFile> | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const assets =
    files === null || files.size === 0
      ? null
      : [...files].map(([id, file]): EnvelopeAsset => ({ id, data: bytesToBase64(file.bytes) }));
  return gzipText(JSON.stringify({ version: MAP_ENVELOPE_VERSION, mapId, ...documents, assets }));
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
