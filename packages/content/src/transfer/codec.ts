import { AssetId, base64ToBytes, bytesToBase64, type MapProvenance } from '@open-northland/data';
import {
  type Asset,
  assetShareOf,
  MAX_MAP_ASSET_BYTES,
  MAX_MAP_ASSETS,
  MAX_MAP_DOCUMENT_BYTES,
} from '@open-northland/map-format';
import { inflateBytes } from '@open-northland/net-client';
import { MAX_BLOB_BYTES } from '@open-northland/net-protocol';
import { diag } from '@open-northland/platform/log';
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
  MAP_ENVELOPE_VERSION,
  type WrittenEnvelope,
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
const DOCUMENT_KEYS = ['mapId', 'map', 'script', 'texts', 'briefing', 'meta'];
/** The JSON's own keys and map id beside documents already bounded by the local limit. */
const ENVELOPE_OVERHEAD_BYTES = 1024;
/** The longest documents JSON a received envelope holds, as long as the documents alone may be. */
const MAX_DOCUMENTS_JSON_BYTES = MAX_MAP_DOCUMENT_BYTES + ENVELOPE_OVERHEAD_BYTES;
/** The most bytes of films one envelope carries: a film gzip cannot shrink, so no more than the relay
 *  limit of them travels, however many the map holds. */
const MAX_ENVELOPE_FILM_BYTES = MAX_BLOB_BYTES;
/** The most bytes a received envelope inflates to, about 184 MiB: its header, the documents JSON at its
 *  bound, a map's files but its films at their cap, the films one envelope carries, and a header for
 *  each file. */
const MAX_INFLATED_MAP_ENVELOPE_BYTES =
  ENVELOPE_HEADER_BYTES +
  MAX_DOCUMENTS_JSON_BYTES +
  MAX_MAP_ASSET_BYTES +
  MAX_ENVELOPE_FILM_BYTES +
  MAX_MAP_ASSETS * FILE_HEADER_BYTES;
const BASE64_GROUP_BYTES = 3;
const BASE64_GROUP_CHARS = 4;
const isBase64 = (text: string): boolean =>
  text.length % BASE64_GROUP_CHARS === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(text);
/** The longest base64 text a map transfer is, also what the room map cache keeps of one map. */
export const MAX_MAP_TRANSFER_TEXT_LENGTH =
  Math.ceil(MAX_MAP_TRANSFER_BYTES / BASE64_GROUP_BYTES) * BASE64_GROUP_CHARS;
/** RFC 1952's two identification bytes, which open every gzip member. */
const GZIP_ID = [0x1f, 0x8b] as const;

/** What stayed behind of a written envelope: every file, or some films. */
export type LeftOut = Pick<WrittenEnvelope, 'leftOut' | 'filmsLeftOut'>;

/** How `encodeMapTransfer` writes, and who hears that files stayed behind. */
export interface EncodeOptions {
  readonly envelopes?: EnvelopeWriter;
  readonly leftOut?: (left: LeftOut) => void;
}

/** The documents with the asset files the handle holds, as `writeRoomEnvelope` chooses them: without
 *  any when one but a film fails the checks every receiver runs or they pass the relay limit, the
 *  joiner then playing without pictures, recordings and films; without a film that fails them or finds
 *  no room left. */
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
  const { compressed, leftOut, filmsLeftOut } = await envelopes.write(
    handle.mapId,
    documents,
    listing,
    files,
  );
  if (leftOut !== null)
    diag.warn('content', 'room map sent without its files', { mapId: handle.mapId, ...leftOut });
  else if (filmsLeftOut.length > 0)
    diag.warn('content', 'room map sent without some films', { mapId: handle.mapId, films: filmsLeftOut });
  if (leftOut !== null || filmsLeftOut.length > 0) options.leftOut?.({ leftOut, filmsLeftOut });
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

/** The most bytes the files of each share an envelope carries hold together. */
const ENVELOPE_SHARE_BYTES = { files: MAX_MAP_ASSET_BYTES, films: MAX_ENVELOPE_FILM_BYTES } as const;

/**
 * The files after the documents, by asset id, null when none travels. Each is read in the order of the
 * checks: at most `MAX_MAP_ASSETS` of them, each id of the format's form and once, listed by the meta
 * document, in the envelope's order (every file but the films in listing order, then films in theirs,
 * any of which may be missing), at the length its header gives, before its bytes are read, and each
 * share within its bound. Hash and type are `deliveredMapAssets`'s to check, and so is a missing file
 * but a film.
 */
function envelopeFiles(
  payload: Uint8Array,
  filesAt: number,
  listing: readonly Asset[],
): ReadonlyMap<AssetId, Uint8Array> | null {
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const order = [
    ...listing.filter((asset) => assetShareOf(asset.type) === 'files'),
    ...listing.filter((asset) => assetShareOf(asset.type) === 'films'),
  ];
  const placeOf = new Map(order.map((asset, place) => [asset.id, place]));
  const files = new Map<AssetId, Uint8Array>();
  const shares = { files: 0, films: 0 };
  /** The place in `order` the next file may take at the earliest. */
  let next = 0;
  for (let at = filesAt; at < payload.byteLength; ) {
    if (files.size === MAX_MAP_ASSETS) throw new Error('Map envelope holds too many files');
    if (at + FILE_HEADER_BYTES > payload.byteLength) throw new Error('Invalid map file');
    const parsed = AssetId.safeParse(String.fromCharCode(...payload.subarray(at, at + FILE_LENGTH_AT)));
    if (!parsed.success) throw new Error('Invalid map file');
    const id = parsed.data;
    if (files.has(id)) throw new Error('Map envelope holds one file twice');
    const place = placeOf.get(id);
    const asset = place === undefined ? undefined : order[place];
    if (place === undefined || asset === undefined)
      throw new Error('Map files include one the meta document does not list');
    // Only a film may be passed over; the files before the films all travel.
    const passedOver = order.slice(next, place);
    if (place < next || passedOver.some((skipped) => assetShareOf(skipped.type) !== 'films'))
      throw new Error('Map files are not in the order the meta lists');
    next = place + 1;
    const length = view.getUint32(at + FILE_LENGTH_AT, true);
    if (length !== asset.bytes) throw new Error('Map file is not its listed length');
    const share = assetShareOf(asset.type);
    shares[share] += length;
    if (shares[share] > ENVELOPE_SHARE_BYTES[share]) throw new Error('Map files exceed their size limit');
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
  const { texts, briefing, meta } = record;
  const handle = verifyMapDocuments(expected.mapId, record.map, record.script, { texts, briefing, meta });
  if (handle.fingerprint !== expected.fingerprint) throw new Error('Map fingerprint does not match creator');
  const { meta: listing } = readVerifiedMapDocuments(handle);
  const files = envelopeFiles(payload, filesAt, listing?.assets ?? []);
  return files === null ? handle : deliveredMapAssets(handle, files);
}
