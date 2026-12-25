import type { AssetId } from '@open-northland/data';
import {
  ASSET_MAX_BYTES,
  type Asset,
  assetOfSuffix,
  assetShareOf,
  type BriefingDocument,
  decodeTerrain,
  isPictureType,
  type LoweredScript,
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  MAX_MAP_DOCUMENT_BYTES,
  type MapAssetFile,
  type MapContentNames,
  type MapFileSuffix,
  type MetaDocument,
  placedDocument,
  placedTextDocument,
  roomRulesFingerprint,
  ScriptDocument,
  type StageRefusals,
  TerrainDocument,
  type TextDocumentKind,
  type TextDocuments,
  type TextsDocument,
  validateMap,
} from '@open-northland/map-format';
import { MAX_BLOB_BYTES } from '@open-northland/net-protocol';
import { diag } from '@open-northland/platform/log';
import type { ContentIr } from '../ir/rows.js';
import { lowerMapScript } from '../map/loader.js';
import { mapAssetsProblem } from '../map-source/asset-check.js';
import { assetFileSuffix, type MapFileSource, mapFilePath, storedMapFetch } from '../map-source/files.js';
import { readBodyCapped } from '../net.js';
import { type ContentFetch, contentFetch } from '../url.js';

export const MAX_MAP_TRANSFER_BYTES = MAX_BLOB_BYTES;
export interface VerifiedMapDocuments {
  readonly mapId: string;
  readonly fingerprint: string;
}
/** The map's words: its texts, briefing pages and meta; an absent one is null. They travel with
 *  the map and change no rule, so the fingerprint leaves them out: a player who already holds the map
 *  under the same fingerprint reads the words of their own copy. */
export interface MapTextDocuments {
  readonly texts: unknown;
  readonly briefing: unknown;
  readonly meta: unknown;
}
const NO_TEXT_DOCUMENTS: MapTextDocuments = { texts: null, briefing: null, meta: null };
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
  readonly texts: TextsDocument | null;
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

/** Own the exact raw documents whose room fingerprint was taken, and the map's text beside them.
 *  Throws on a document that is not its schema's. */
export function verifyMapDocuments(
  mapId: string,
  map: unknown,
  script: unknown,
  words: MapTextDocuments = NO_TEXT_DOCUMENTS,
): VerifiedMapDocuments {
  return verified(mapId, map, script, words, NO_ASSETS);
}

/** `handle` with the asset files a room `delivered` beside it, by asset id, once they are the meta
 *  document's files, any film but no other file missing, and pass the checks of an installed map's
 *  files. Throws otherwise. */
export function deliveredMapAssets(
  handle: VerifiedMapDocuments,
  delivered: ReadonlyMap<AssetId, Uint8Array>,
): VerifiedMapDocuments {
  const own = retainedOf(handle);
  const listing = own.parsed.meta?.assets ?? [];
  const files = new Map<AssetId, MapAssetFile>();
  for (const { id, type } of listing) {
    const bytes = delivered.get(id);
    if (bytes !== undefined) files.set(id, { type, bytes });
  }
  const expected = listing.filter((asset) => assetShareOf(asset.type) !== 'films' || files.has(asset.id));
  const problem =
    files.size === delivered.size ? mapAssetsProblem(expected, files) : 'holds an unlisted file';
  if (problem !== null) throw new Error(`Map files refused: ${problem}`);
  const copy = Object.freeze({ mapId: handle.mapId, fingerprint: handle.fingerprint });
  retained.set(copy, { ...own, assets: { kind: 'delivered', files } });
  return copy;
}

function verified(
  mapId: string,
  map: unknown,
  script: unknown,
  words: MapTextDocuments,
  assets: HeldAssets,
): VerifiedMapDocuments {
  validMapId(mapId);
  const { texts, briefing, meta } = words;
  const text = JSON.stringify({ map, script, texts, briefing, meta });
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
    texts: placed(mapId, 'texts', raw.texts),
    briefing: placed(mapId, 'briefing', raw.briefing),
    meta: placed(mapId, 'meta', raw.meta),
  });
  const handle = Object.freeze({
    mapId,
    fingerprint: roomRulesFingerprint(
      {
        terrain: lanes,
        script: parsed.script,
        items: parsed.meta?.items,
        peoples: parsed.meta?.peoples,
        balance: parsed.meta?.balance,
      },
      parsed.meta?.subMaps.map((subMap) => subMap.id) ?? [],
    ),
  });
  retained.set(handle, { raw, parsed, assets });
  return handle;
}

function retainedOf(handle: VerifiedMapDocuments): Retained {
  const value = retained.get(handle);
  if (value === undefined) throw new Error('Unverified map documents');
  return value;
}

/**
 * What the game's loader makes of the room copy `handle` holds, against the content `names`: the first
 * stage that refuses it, null for a map it plays. Every member reads the same documents against the
 * same content in the same stage order, so all reach one verdict, whatever their language. A document
 * the handle holds none of is missing; the files a room delivered were checked when they arrived.
 */
export function roomCopyRefusal(handle: VerifiedMapDocuments, names: MapContentNames): StageRefusals | null {
  const { raw } = retainedOf(handle);
  const text = (value: unknown): string | undefined => (value === null ? undefined : JSON.stringify(value));
  const checked = validateMap(
    {
      copy: 'room',
      documents: {
        terrain: text(raw.map),
        script: text(raw.script),
        texts: text(raw.texts),
        briefing: text(raw.briefing),
        meta: text(raw.meta),
      },
      assets: null,
    },
    names,
  );
  return checked.ok ? null : checked;
}

/** The verified raw documents themselves, for the transfer envelope to serialize; never mutate them. */
export function rawVerifiedMapDocuments(handle: VerifiedMapDocuments): MapTransferDocuments {
  return retainedOf(handle).raw;
}

/** The asset files `handle` holds, in the meta document's order, for a room envelope to carry; null
 *  when it holds none. A file its store cannot give back at its listed length is left out, so the
 *  envelope's check of the files finds it missing. */
export async function heldMapAssets(
  handle: VerifiedMapDocuments,
): Promise<ReadonlyMap<AssetId, MapAssetFile> | null> {
  const { assets, parsed } = retainedOf(handle);
  if (assets.kind !== 'stored') return assets.kind === 'delivered' ? assets.files : null;
  const files = new Map<AssetId, MapAssetFile>();
  for (const asset of parsed.meta?.assets ?? []) {
    const bytes = await storedAsset(handle.mapId, asset, assets.fetch).catch(() => null);
    if (bytes === null || bytes.byteLength !== asset.bytes)
      diag.warn('content', 'map file unreadable for a room', { mapId: handle.mapId, asset: asset.id });
    else files.set(asset.id, { type: asset.type, bytes });
  }
  return files;
}

/** One listed file of a map's store, null past its type's cap or when the store lacks it. */
async function storedAsset(mapId: string, asset: Asset, fetchImpl: ContentFetch): Promise<Uint8Array | null> {
  const response = await fetchImpl(mapFilePath(mapId, assetFileSuffix(asset)));
  if (!response.ok) return null;
  return readBodyCapped(response, ASSET_MAX_BYTES[asset.type]);
}

/** The films the meta document of a room copy lists that the copy came without: those a room left
 *  behind, every one of a copy that came without files. A copy read from its own store lacks none. */
export function missingFilms(handle: VerifiedMapDocuments): readonly AssetId[] {
  const { assets, parsed } = retainedOf(handle);
  if (assets.kind === 'stored') return [];
  return (parsed.meta?.assets ?? [])
    .filter((asset) => assetShareOf(asset.type) === 'films')
    .filter((film) => assets.kind === 'none' || !assets.files.has(film.id))
    .map((film) => film.id);
}

/** The menu picture a room delivered with `handle`; null for a copy without its own delivered
 *  files, without a pictured meta, or whose picture stayed behind. */
export function deliveredMapPicture(handle: VerifiedMapDocuments): MapAssetFile | null {
  const { assets, parsed } = retainedOf(handle);
  if (assets.kind !== 'delivered' || parsed.meta?.picture === undefined) return null;
  const file = assets.files.get(parsed.meta.picture);
  return file !== undefined && isPictureType(file.type) ? file : null;
}

/** Where the mission book reads the files a room delivered with `handle`; null for a copy whose files,
 *  if any, are its store's. */
export function deliveredMapFiles(handle: VerifiedMapDocuments): MapFileSource | null {
  const { assets, parsed } = retainedOf(handle);
  if (assets.kind !== 'delivered') return null;
  const read = async (suffix: MapFileSuffix): Promise<Uint8Array | null> => {
    const asset = assetOfSuffix(suffix);
    if (asset === null) return null;
    const file = assets.files.get(asset.id);
    return file?.type === asset.type ? file.bytes : null;
  };
  const lacking = new Set(
    (parsed.meta?.assets ?? []).filter((asset) => !assets.files.has(asset.id)).map((asset) => asset.id),
  );
  return { mapId: handle.mapId, fetch: storedMapFetch(handle.mapId, read), served: false, lacking };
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
  const { script, texts, meta } = readVerifiedMapDocuments(handle, mapId);
  return script === null ? null : lowerMapScript(script, ir, { texts, meta, room: true, mainScript: null });
}

async function readDocument(path: string, fetchImpl: ContentFetch): Promise<unknown> {
  const response = await fetchImpl(path);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Cannot read ${path}: HTTP ${response.status}`);
  if (response.body === null) throw new Error('Empty map document');
  const bytes = await readBodyCapped(response, MAX_MAP_DOCUMENT_BYTES);
  if (bytes === null) throw new Error('Map document exceeds local size limit');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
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
  const words = { texts: own('texts'), briefing: own('briefing'), meta: own('meta') };
  return verified(mapId, map, read.get('script') ?? null, words, { kind: 'stored', fetch: fetchImpl });
}
