import { base64ToBytes, bytesToBase64, type MapProvenance } from '@open-northland/data';
import {
  ASSET_ID_HEX_DIGITS,
  ASSET_MAX_BYTES,
  AssetId,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  MAX_MAP_DOCUMENT_BYTES,
  type MapAssetFile,
} from '@open-northland/data/map-format';
import { gzipText, inflateText } from '@open-northland/net-client';
import {
  heldMapAssets,
  MAX_MAP_TRANSFER_BYTES,
  type MapTransferDocuments,
  rawVerifiedMapDocuments,
  type VerifiedMapDocuments,
  verifyMapDocuments,
} from './documents.js';

export type DeliverableMapOrigin = 'mod' | 'user' | 'catalog';
const DELIVERABLE_ORIGINS: readonly DeliverableMapOrigin[] = ['mod', 'user', 'catalog'];

export function isDeliverableMapOrigin(kind: unknown): kind is DeliverableMapOrigin {
  return DELIVERABLE_ORIGINS.some((origin) => origin === kind);
}

/** Base-game and unknown maps never travel between players; the mod's, a player's own and catalogue
 *  maps may. */
export function mapDeliveryAllowed(provenance: Pick<MapProvenance, 'kind'> | null | undefined): boolean {
  return isDeliverableMapOrigin(provenance?.kind);
}

/** The envelope's JSON travels and is cached as its gzip, base64 encoded; the relay limit bounds the
 *  compressed bytes. */
const MAP_ENVELOPE_VERSION = 7;
/** The envelope's keys: the two fingerprinted documents, the map's text documents and its asset files,
 *  of the main map alone, since a network game starts no sub-map. */
const ENVELOPE_KEYS = ['version', 'mapId', 'map', 'script', 'strings', 'briefing', 'meta', 'assets'];
/** One asset file in the envelope: its id and its bytes as base64. */
interface EnvelopeAsset {
  readonly id: string;
  readonly data: string;
}
const ENVELOPE_ASSET_KEYS = ['id', 'data'];
/** The envelope's own keys and map id beside documents already bounded by the local limit. */
const ENVELOPE_OVERHEAD_BYTES = 1024;
const BASE64_GROUP_BYTES = 3;
const BASE64_GROUP_CHARS = 4;
const base64Length = (bytes: number): number => Math.ceil(bytes / BASE64_GROUP_BYTES) * BASE64_GROUP_CHARS;
const BASE64_TEXT = /^[A-Za-z0-9+/]*={0,2}$/;
const isBase64 = (text: string): boolean => text.length % BASE64_GROUP_CHARS === 0 && BASE64_TEXT.test(text);
/** The bytes a base64 text of `isBase64` holds, read off its length and padding. */
const base64Bytes = (text: string): number =>
  (text.length / BASE64_GROUP_CHARS) * BASE64_GROUP_BYTES -
  (text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0);
/** What one asset entry holds beside its bytes' base64, as the encoder writes it: the JSON around an id
 *  and an empty `data`, the comma after it, and one more base64 group, the most an entry's own padding
 *  adds past its share of the assets' base64 together. */
const ASSET_ENTRY_BYTES =
  JSON.stringify({ id: '0'.repeat(ASSET_ID_HEX_DIGITS), data: '' } satisfies EnvelopeAsset).length +
  ','.length +
  BASE64_GROUP_CHARS;
/** The most text a received envelope inflates to, about 96 MiB: the documents at their cap with the
 *  envelope's keys, and a map's asset files at their cap as entries. `verifyMapDocuments` holds the
 *  documents alone to their cap. */
const MAX_INFLATED_MAP_ENVELOPE_BYTES =
  MAX_MAP_DOCUMENT_BYTES +
  ENVELOPE_OVERHEAD_BYTES +
  base64Length(MAX_MAP_ASSET_BYTES) +
  MAX_MAP_ASSETS * ASSET_ENTRY_BYTES;
/** The most bytes one asset file holds, of the type with the largest cap, and its base64's length. */
const MAX_ASSET_FILE_BYTES = Math.max(...Object.values(ASSET_MAX_BYTES));
const MAX_ASSET_DATA_LENGTH = base64Length(MAX_ASSET_FILE_BYTES);
/** The longest base64 text a map transfer is, also what the room map cache keeps of one map. */
export const MAX_MAP_TRANSFER_TEXT_LENGTH = base64Length(MAX_MAP_TRANSFER_BYTES);
/** RFC 1952's two identification bytes, which open every gzip member. */
const GZIP_ID = [0x1f, 0x8b] as const;

/** The gzip of the envelope of `documents` and the asset `files` in their order; `assets` is null when
 *  no file travels. */
function mapEnvelopeGzip(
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

/** The documents with the asset files the handle holds, or without them when the two do not fit the
 *  relay limit together: the joiner then plays without pictures and recordings. */
export async function encodeMapTransfer(
  handle: VerifiedMapDocuments,
  provenance: Pick<MapProvenance, 'kind'>,
): Promise<string> {
  if (!mapDeliveryAllowed(provenance)) throw new Error('Map origin does not permit delivery');
  const documents = rawVerifiedMapDocuments(handle);
  const files = await heldMapAssets(handle);
  const whole = files === null ? null : await mapEnvelopeGzip(handle.mapId, documents, files);
  const compressed =
    whole !== null && whole.byteLength <= MAX_MAP_TRANSFER_BYTES
      ? whole
      : await mapEnvelopeGzip(handle.mapId, documents, null);
  if (compressed.byteLength > MAX_MAP_TRANSFER_BYTES) throw new Error('Map envelope exceeds transfer limit');
  return bytesToBase64(compressed);
}

/**
 * The asset files of a received envelope's `assets` by asset id, null when it carries none. The list
 * and each entry are bounded before anything is decoded: at most `MAX_MAP_ASSETS` entries, each an
 * id of the format's form, once, with base64 of no more bytes than the largest file holds, and the
 * bytes of all of them within `MAX_MAP_ASSET_BYTES`. Whether they are the meta document's files is
 * `verifyMapDocuments`'s to check.
 */
function envelopeAssets(raw: unknown): ReadonlyMap<AssetId, Uint8Array> | null {
  if (raw === null) return null;
  if (!Array.isArray(raw) || raw.length > MAX_MAP_ASSETS) throw new Error('Invalid map envelope files');
  const files = new Map<AssetId, Uint8Array>();
  let total = 0;
  for (const entry of raw as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
      throw new Error('Invalid map file');
    const keys = Object.keys(entry);
    const { id, data } = entry as Record<string, unknown>;
    const parsed = AssetId.safeParse(id);
    if (
      keys.length !== ENVELOPE_ASSET_KEYS.length ||
      keys.some((key) => !ENVELOPE_ASSET_KEYS.includes(key)) ||
      !parsed.success ||
      typeof data !== 'string' ||
      data.length > MAX_ASSET_DATA_LENGTH ||
      !isBase64(data) ||
      base64Bytes(data) > MAX_ASSET_FILE_BYTES
    )
      throw new Error('Invalid map file');
    if (files.has(parsed.data)) throw new Error('Map envelope holds one file twice');
    total += base64Bytes(data);
    if (total > MAX_MAP_ASSET_BYTES) throw new Error('Map files exceed their size limit');
    files.set(parsed.data, base64ToBytes(data));
  }
  return files;
}

export async function decodeMapTransfer(
  bytes: string,
  expected: {
    readonly mapId: string;
    readonly fingerprint: string;
    readonly provenance: Pick<MapProvenance, 'kind'>;
  },
): Promise<VerifiedMapDocuments> {
  if (!mapDeliveryAllowed(expected.provenance)) throw new Error('Map origin does not permit delivery');
  if (bytes.length > MAX_MAP_TRANSFER_TEXT_LENGTH || !isBase64(bytes))
    throw new Error('Invalid or oversized map blob');
  const compressed = base64ToBytes(bytes);
  if (compressed.byteLength > MAX_MAP_TRANSFER_BYTES) throw new Error('Map blob exceeds transfer limit');
  if (compressed[0] !== GZIP_ID[0] || compressed[1] !== GZIP_ID[1]) throw new Error('Map blob is not gzip');
  const raw: unknown = JSON.parse(await inflateText(compressed, MAX_INFLATED_MAP_ENVELOPE_BYTES, 'map blob'));
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Invalid map envelope');
  const record = raw as Record<string, unknown>;
  if (
    Object.keys(record).some((key) => !ENVELOPE_KEYS.includes(key)) ||
    ENVELOPE_KEYS.some((key) => !Object.hasOwn(record, key)) ||
    record.version !== MAP_ENVELOPE_VERSION ||
    record.mapId !== expected.mapId
  ) {
    throw new Error('Map envelope does not match room');
  }
  const { strings, briefing, meta } = record;
  const files = envelopeAssets(record.assets);
  const handle = verifyMapDocuments(
    expected.mapId,
    record.map,
    record.script,
    { strings, briefing, meta },
    files,
  );
  if (handle.fingerprint !== expected.fingerprint) throw new Error('Map fingerprint does not match creator');
  return handle;
}
