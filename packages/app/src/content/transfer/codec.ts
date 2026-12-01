import { base64ToBytes, bytesToBase64, type MapProvenance } from '@open-northland/data';
import {
  type Asset,
  AssetId,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  MAX_MAP_DOCUMENT_BYTES,
  outsideCopyRefusal,
} from '@open-northland/data/map-format';
import { inflateBytes } from '@open-northland/net-client';
import { diag } from '../../diag/log.js';
import { MapRefusedError } from '../map/refusal-text.js';
import {
  deliveredMapAssets,
  heldMapAssets,
  MAX_MAP_TRANSFER_BYTES,
  rawVerifiedMapDocuments,
  readVerifiedMapDocuments,
  type VerifiedMapDocuments,
  verifyMapDocuments,
} from './documents.js';
import {
  ENVELOPE_DOCUMENTS_LENGTH_AT,
  ENVELOPE_HEADER_BYTES,
  ENVELOPE_MAGIC,
  ENVELOPE_VERSION_AT,
  FILE_HEADER_BYTES,
  FILE_LENGTH_AT,
  type FilesLeftOut,
  MAP_ENVELOPE_VERSION,
} from './envelope.js';
import { type EnvelopeWriter, IN_THREAD_ENVELOPES } from './envelopes.js';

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

/** The documents' keys: the map's id, the two fingerprinted documents and the map's text documents, of
 *  the main map alone, since a network game starts no sub-map. */
const DOCUMENT_KEYS = ['mapId', 'map', 'script', 'strings', 'briefing', 'meta'];
/** The JSON's own keys and map id beside documents already bounded by the local limit. */
const ENVELOPE_OVERHEAD_BYTES = 1024;
/** The longest documents JSON a received envelope holds, as long as the documents alone may be. */
const MAX_DOCUMENTS_JSON_BYTES = MAX_MAP_DOCUMENT_BYTES + ENVELOPE_OVERHEAD_BYTES;
/** The most bytes a received envelope inflates to, about 88 MiB: its header, the documents JSON at its
 *  bound, and a map's files at their cap, each with its header. */
const MAX_INFLATED_MAP_ENVELOPE_BYTES =
  ENVELOPE_HEADER_BYTES + MAX_DOCUMENTS_JSON_BYTES + MAX_MAP_ASSET_BYTES + MAX_MAP_ASSETS * FILE_HEADER_BYTES;
const BASE64_GROUP_BYTES = 3;
const BASE64_GROUP_CHARS = 4;
const isBase64 = (text: string): boolean =>
  text.length % BASE64_GROUP_CHARS === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(text);
/** The longest base64 text a map transfer is, also what the room map cache keeps of one map. */
export const MAX_MAP_TRANSFER_TEXT_LENGTH =
  Math.ceil(MAX_MAP_TRANSFER_BYTES / BASE64_GROUP_BYTES) * BASE64_GROUP_CHARS;
/** RFC 1952's two identification bytes, which open every gzip member. */
const GZIP_ID = [0x1f, 0x8b] as const;

/** How `encodeMapTransfer` writes, and who hears that the files stayed behind. */
export interface EncodeOptions {
  readonly envelopes?: EnvelopeWriter;
  readonly filesLeftOut?: (reason: FilesLeftOut) => void;
}

/** The documents with the asset files the handle holds, or without them when the files fail the
 *  checks every receiver runs or the two pass the relay limit together: the joiner then plays without
 *  pictures and recordings. */
export async function encodeMapTransfer(
  handle: VerifiedMapDocuments,
  provenance: Pick<MapProvenance, 'kind'>,
  options: EncodeOptions = {},
): Promise<string> {
  if (!mapDeliveryAllowed(provenance)) throw new Error('Map origin does not permit delivery');
  const documents = rawVerifiedMapDocuments(handle);
  const listing = readVerifiedMapDocuments(handle).meta?.assets ?? [];
  const files = await heldMapAssets(handle);
  const envelopes = options.envelopes ?? IN_THREAD_ENVELOPES;
  const { compressed, leftOut } = await envelopes.write(handle.mapId, documents, listing, files);
  if (leftOut !== null) {
    diag.warn('content', 'room map sent without its files', { mapId: handle.mapId, ...leftOut });
    options.filesLeftOut?.(leftOut);
  }
  return bytesToBase64(compressed);
}

/** The envelope's documents JSON, refused unless the header opens it as this version's and it holds
 *  no more than the documents' bound; the files start at `filesAt`. */
function envelopeDocuments(payload: Uint8Array): { readonly text: string; readonly filesAt: number } {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  if (
    payload.byteLength < ENVELOPE_HEADER_BYTES ||
    ENVELOPE_MAGIC.some((byte, at) => payload[at] !== byte) ||
    view.getUint32(ENVELOPE_VERSION_AT, true) !== MAP_ENVELOPE_VERSION
  )
    throw new Error('Map envelope does not match room');
  const length = view.getUint32(ENVELOPE_DOCUMENTS_LENGTH_AT, true);
  const filesAt = ENVELOPE_HEADER_BYTES + length;
  if (length > MAX_DOCUMENTS_JSON_BYTES || filesAt > payload.byteLength)
    throw new Error('Map envelope documents exceed their bound');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(
    payload.subarray(ENVELOPE_HEADER_BYTES, filesAt),
  );
  return { text, filesAt };
}

/**
 * The files after the documents, by asset id, null when none travels. Each is read in the order of the
 * checks: at most `MAX_MAP_ASSETS` of them, each id of the format's form and once, listed by the meta
 * document and in its order, at the length its header gives, before its bytes are read, and all of
 * them within `MAX_MAP_ASSET_BYTES`. Hash and type are `deliveredMapAssets`'s to check.
 */
function envelopeFiles(
  payload: Uint8Array,
  filesAt: number,
  listing: readonly Asset[],
): ReadonlyMap<AssetId, Uint8Array> | null {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const listed = new Map(listing.map((asset) => [asset.id, asset]));
  const files = new Map<AssetId, Uint8Array>();
  let total = 0;
  for (let at = filesAt; at < payload.byteLength; ) {
    if (files.size === MAX_MAP_ASSETS) throw new Error('Map envelope holds too many files');
    if (at + FILE_HEADER_BYTES > payload.byteLength) throw new Error('Invalid map file');
    const parsed = AssetId.safeParse(String.fromCharCode(...payload.subarray(at, at + FILE_LENGTH_AT)));
    if (!parsed.success) throw new Error('Invalid map file');
    const id = parsed.data;
    if (files.has(id)) throw new Error('Map envelope holds one file twice');
    const asset = listed.get(id);
    if (asset === undefined) throw new Error('Map files include one the meta document does not list');
    if (listing[files.size]?.id !== id) throw new Error('Map files are not in the order the meta lists');
    const length = view.getUint32(at + FILE_LENGTH_AT, true);
    if (length !== asset.bytes) throw new Error('Map file is not its listed length');
    total += length;
    if (total > MAX_MAP_ASSET_BYTES) throw new Error('Map files exceed their size limit');
    const start = at + FILE_HEADER_BYTES;
    if (start + length > payload.byteLength) throw new Error('Map file runs past the envelope');
    files.set(id, payload.slice(start, start + length));
    at = start + length;
  }
  return files.size === 0 ? null : files;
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
  const payload = await inflateBytes(compressed, MAX_INFLATED_MAP_ENVELOPE_BYTES, 'map blob');
  const { text, filesAt } = envelopeDocuments(payload);
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Invalid map envelope');
  const record = raw as Record<string, unknown>;
  if (
    Object.keys(record).some((key) => !DOCUMENT_KEYS.includes(key)) ||
    DOCUMENT_KEYS.some((key) => !Object.hasOwn(record, key)) ||
    record.mapId !== expected.mapId
  ) {
    throw new Error('Map envelope does not match room');
  }
  const { strings, briefing, meta } = record;
  const handle = verifyMapDocuments(expected.mapId, record.map, record.script, { strings, briefing, meta });
  if (handle.fingerprint !== expected.fingerprint) throw new Error('Map fingerprint does not match creator');
  const { script, meta: listing } = readVerifiedMapDocuments(handle);
  // A member plays the maps this build ships from its own copy, so a peer's documents are never its
  // conversion of an original.
  const refused = script === null ? null : outsideCopyRefusal(script);
  if (refused !== null) throw new MapRefusedError(refused);
  const files = envelopeFiles(payload, filesAt, listing?.assets ?? []);
  return files === null ? handle : deliveredMapAssets(handle, files);
}
