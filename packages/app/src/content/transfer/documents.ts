import {
  ASSET_MAX_BYTES,
  type Asset,
  type AssetId,
  assetOfSuffix,
  type BriefingDocument,
  decodeTerrain,
  type LoweredScript,
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  MAX_MAP_DOCUMENT_BYTES,
  type MapAssetFile,
  type MapFileSuffix,
  type MetaDocument,
  placedDocument,
  placedTextDocument,
  roomRulesFingerprint,
  ScriptDocument,
  type StringsDocument,
  TerrainDocument,
  type TextDocumentKind,
  type TextDocuments,
} from '@open-northland/data/map-format';
import { MAX_BLOB_BYTES } from '@open-northland/net-protocol';
import { diag } from '../../diag/log.js';
import type { ContentIr } from '../ir/rows.js';
import { lowerMapScript } from '../map/loader.js';
import { mapAssetsProblem } from '../map-source/asset-check.js';
import { assetFileSuffix, type MapFileSource, mapFilePath, storedMapFetch } from '../map-source/files.js';
import { type ContentFetch, contentFetch } from '../url.js';

export const MAX_MAP_TRANSFER_BYTES = MAX_BLOB_BYTES;
export interface VerifiedMapDocuments {
  readonly mapId: string;
  readonly fingerprint: string;
}
/** The map's words: its string table, briefing pages and meta; an absent one is null. They travel with
 *  the map and change no rule, so the fingerprint leaves them out: a player who already holds the map
 *  under the same fingerprint reads the words of their own copy. */
export interface MapTextDocuments {
  readonly strings: unknown;
  readonly briefing: unknown;
  readonly meta: unknown;
}
const NO_TEXT_DOCUMENTS: MapTextDocuments = { strings: null, briefing: null, meta: null };
/** The documents a room envelope carries: the fingerprinted two and the map's words. */
export interface MapTransferDocuments extends MapTextDocuments {
  readonly map: unknown;
  readonly script: unknown;
}
/** The boot inputs parsed from the documents, shared by every reader of one verified handle. The
 *  terrain stays a document, which each reader decodes into lanes of its own, and the script one,
 *  which each reader lowers over its content. */
interface ParsedDocuments {
  readonly map: TerrainDocument;
  readonly script: ScriptDocument | null;
  readonly strings: StringsDocument | null;
  readonly briefing: BriefingDocument | null;
  readonly meta: MetaDocument | null;
}
/** A verified map's asset files: none, the ones a room delivered, checked against the meta document's
 *  listing, or the ones of the store its documents were read from, which hold what they listed when
 *  the map was installed. */
type HeldAssets =
  | { readonly kind: 'none' }
  | { readonly kind: 'delivered'; readonly files: ReadonlyMap<AssetId, MapAssetFile> }
  | { readonly kind: 'stored'; readonly fetch: ContentFetch };
interface Retained {
  readonly raw: MapTransferDocuments;
  readonly parsed: ParsedDocuments;
  readonly assets: HeldAssets;
}
const NO_ASSETS: HeldAssets = { kind: 'none' };
const retained = new WeakMap<VerifiedMapDocuments, Retained>();

/** A map id names a file on every peer, so it is one plain ASCII token. */
export function isMapId(mapId: string): boolean {
  return /^[a-z0-9_-]{1,128}$/i.test(mapId);
}

export function validMapId(mapId: string): void {
  if (!isMapId(mapId)) throw new Error('Invalid lobby map id');
}

/** `raw` as map `mapId`'s script document, null as absent; throws when it is not one. */
function placedScript(mapId: string, raw: unknown): ScriptDocument | null {
  if (raw === null) return null;
  const read = placedDocument(ScriptDocument, raw, { document: 'script', map: mapId, subMap: null });
  if (!read.ok) throw new Error(`The script document is not this map's: ${read.problem}`);
  return read.document;
}

/** `raw` as map `mapId`'s `kind` document, null as absent; throws when it is not one. */
function placed<K extends TextDocumentKind>(mapId: string, kind: K, raw: unknown): TextDocuments[K] | null {
  if (raw === null) return null;
  const read = placedTextDocument(kind, raw, mapId);
  if (!read.ok) throw new Error(`The ${kind} document is not this map's: ${read.problem}`);
  return read.document;
}

/** Frozen through, so no reader of a shared parse can change what the next one boots from. */
function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

/** Own the exact raw documents whose room fingerprint was taken, the map's text beside them, and the
 *  asset files a room `delivered` by asset id. Throws on a document that is not its schema's and on
 *  delivered files that are not exactly the meta document's listing as an install checks it. */
export function verifyMapDocuments(
  mapId: string,
  map: unknown,
  script: unknown,
  words: MapTextDocuments = NO_TEXT_DOCUMENTS,
  delivered: ReadonlyMap<AssetId, Uint8Array> | null = null,
): VerifiedMapDocuments {
  return verified(mapId, map, script, words, (meta) =>
    delivered === null
      ? NO_ASSETS
      : { kind: 'delivered', files: deliveredFiles(meta?.assets ?? [], delivered) },
  );
}

/** The `delivered` files as the `listing` types them, once they are exactly its files and pass the
 *  checks of an installed map's files. */
function deliveredFiles(
  listing: readonly Asset[],
  delivered: ReadonlyMap<AssetId, Uint8Array>,
): ReadonlyMap<AssetId, MapAssetFile> {
  const listed = new Set(listing.map((asset) => asset.id));
  if ([...delivered.keys()].some((id) => !listed.has(id)))
    throw new Error('Map files include one the meta document does not list');
  const files = new Map<AssetId, MapAssetFile>();
  for (const { id, type } of listing) {
    const bytes = delivered.get(id);
    if (bytes !== undefined) files.set(id, { type, bytes });
  }
  const problem = mapAssetsProblem(listing, files);
  if (problem !== null) throw new Error(`Map files refused: ${problem}`);
  return files;
}

function verified(
  mapId: string,
  map: unknown,
  script: unknown,
  words: MapTextDocuments,
  assets: (meta: MetaDocument | null) => HeldAssets,
): VerifiedMapDocuments {
  validMapId(mapId);
  const { strings, briefing, meta } = words;
  const text = JSON.stringify({ map, script, strings, briefing, meta });
  if (
    text.length > MAX_MAP_DOCUMENT_BYTES ||
    new TextEncoder().encode(text).byteLength > MAX_MAP_DOCUMENT_BYTES
  ) {
    throw new Error('Map documents exceed local size limit');
  }
  const raw: MapTransferDocuments = JSON.parse(text);
  const terrain = TerrainDocument.parse(raw.map);
  // A lane the format refuses fails the handle here rather than the boot that reads it.
  const lanes = decodeTerrain(terrain);
  const parsed = deepFreeze({
    map: terrain,
    script: placedScript(mapId, raw.script),
    strings: placed(mapId, 'strings', raw.strings),
    briefing: placed(mapId, 'briefing', raw.briefing),
    meta: placed(mapId, 'meta', raw.meta),
  });
  const held = assets(parsed.meta);
  const handle = Object.freeze({
    mapId,
    fingerprint: roomRulesFingerprint(
      { terrain: lanes, script: parsed.script },
      parsed.meta?.subMaps.map((subMap) => subMap.id) ?? [],
    ),
  });
  retained.set(handle, { raw, parsed, assets: held });
  return handle;
}

function retainedOf(handle: VerifiedMapDocuments): Retained {
  const value = retained.get(handle);
  if (value === undefined) throw new Error('Unverified map documents');
  return value;
}

/** The verified raw documents themselves, for the transfer envelope to serialize; never mutate them. */
export function rawVerifiedMapDocuments(handle: VerifiedMapDocuments): MapTransferDocuments {
  return retainedOf(handle).raw;
}

/** The asset files `handle` holds, in the meta document's order, for a room envelope to carry; null
 *  when it holds none, or when its store cannot give back each file it lists at that file's length. */
export async function heldMapAssets(
  handle: VerifiedMapDocuments,
): Promise<ReadonlyMap<AssetId, MapAssetFile> | null> {
  const { assets, parsed } = retainedOf(handle);
  if (assets.kind !== 'stored') return assets.kind === 'delivered' ? assets.files : null;
  const files = new Map<AssetId, MapAssetFile>();
  try {
    for (const asset of parsed.meta?.assets ?? [])
      files.set(asset.id, await storedAsset(handle.mapId, asset, assets.fetch));
  } catch (error) {
    diag.warn('content', 'map files unreadable for a room', { mapId: handle.mapId, error: String(error) });
    return null;
  }
  return files;
}

/** One listed file of a map's store, refused when it declares more than its type's cap and at any
 *  other length than listed. */
async function storedAsset(mapId: string, asset: Asset, fetchImpl: ContentFetch): Promise<MapAssetFile> {
  const response = await fetchImpl(mapFilePath(mapId, assetFileSuffix(asset)));
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${asset.id}`);
  if (Number(response.headers.get('content-length')) > ASSET_MAX_BYTES[asset.type])
    throw new Error(`${asset.id} exceeds its size limit`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength !== asset.bytes) throw new Error(`${asset.id} is not its listed length`);
  return { type: asset.type, bytes };
}

/** Where the mission book reads the files a room delivered with `handle`; null for a copy whose files,
 *  if any, are its store's. */
export function deliveredMapFiles(handle: VerifiedMapDocuments): MapFileSource | null {
  const { assets } = retainedOf(handle);
  if (assets.kind !== 'delivered') return null;
  const read = async (suffix: MapFileSuffix): Promise<Uint8Array | null> => {
    const asset = assetOfSuffix(suffix);
    if (asset === null) return null;
    const file = assets.files.get(asset.id);
    return file?.type === asset.type ? file.bytes : null;
  };
  return { mapId: handle.mapId, fetch: storedMapFetch(handle.mapId, read), served: false };
}

/** The boot inputs, parsed once at verification and frozen. */
export function readVerifiedMapDocuments(
  handle: VerifiedMapDocuments,
  mapId: string = handle.mapId,
): ParsedDocuments {
  if (handle.mapId !== mapId) throw new Error('Verified map does not match boot map');
  return retainedOf(handle).parsed;
}

/** The verified script as the world build reads it over the content `ir`; null when the map has none.
 *  Throws `MapScriptUnreadable` for one the content cannot lower. */
export function lowerVerifiedMapScript(
  handle: VerifiedMapDocuments,
  ir: ContentIr,
  mapId: string = handle.mapId,
): LoweredScript | null {
  const { script, strings, meta } = readVerifiedMapDocuments(handle, mapId);
  return script === null ? null : lowerMapScript(script, ir, { strings, meta });
}

async function readDocument(path: string, fetchImpl: ContentFetch): Promise<unknown> {
  const response = await fetchImpl(path);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Cannot read ${path}: HTTP ${response.status}`);
  const length = Number(response.headers.get('content-length'));
  if (length > MAX_MAP_DOCUMENT_BYTES) throw new Error('Map document exceeds local size limit');
  if (response.body === null) throw new Error('Empty map document');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_MAP_DOCUMENT_BYTES) throw new Error('Map document exceeds local size limit');
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function loadVerifiedMapDocuments(
  mapId: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<VerifiedMapDocuments | null> {
  validMapId(mapId);
  const read = new Map(
    await Promise.all(
      MAP_DOCUMENTS.map(
        async (kind) =>
          [kind, await readDocument(`/maps/${mapId}${MAP_DOCUMENT_SUFFIXES[kind]}`, fetchImpl)] as const,
      ),
    ),
  );
  const map = read.get('terrain') ?? null;
  if (map === null) return null;
  // A local text document that is not this map's as its schema reads it plays as absent, as a
  // single-player boot reads it.
  const own = (kind: TextDocumentKind): unknown => {
    const value = read.get(kind) ?? null;
    return placedTextDocument(kind, value, mapId).ok ? value : null;
  };
  const words = { strings: own('strings'), briefing: own('briefing'), meta: own('meta') };
  return verified(mapId, map, read.get('script') ?? null, words, () => ({
    kind: 'stored',
    fetch: fetchImpl,
  }));
}
