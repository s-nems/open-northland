import { MapScript, mapDocumentsFingerprint } from '@open-northland/data';
import {
  BriefingDocument,
  type DocumentSchema,
  decodeTerrain,
  type Header,
  MAX_MAP_DOCUMENT_BYTES,
  type MapDocumentKind,
  MetaDocument,
  placedDocument,
  StringsDocument,
  TerrainDocument,
} from '@open-northland/data/map-format';
import { MAX_BLOB_BYTES } from '@open-northland/net-protocol';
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
interface Documents extends MapTextDocuments {
  readonly map: unknown;
  readonly script: unknown;
}
/** The boot inputs parsed from the documents, shared by every reader of one verified handle. The
 *  terrain stays a document, which each reader decodes into lanes of its own. */
interface ParsedDocuments {
  readonly map: TerrainDocument;
  readonly script: ReturnType<typeof MapScript.parse> | null;
  readonly strings: StringsDocument | null;
  readonly briefing: BriefingDocument | null;
  readonly meta: MetaDocument | null;
}
interface Retained {
  readonly raw: Documents;
  readonly parsed: ParsedDocuments;
}
const retained = new WeakMap<VerifiedMapDocuments, Retained>();

/** A map id names a file on every peer, so it is one plain ASCII token. */
export function isMapId(mapId: string): boolean {
  return /^[a-z0-9_-]{1,128}$/i.test(mapId);
}

export function validMapId(mapId: string): void {
  if (!isMapId(mapId)) throw new Error('Invalid lobby map id');
}

/** `raw` as map `mapId`'s `kind` document; throws when it is not one. */
function placed<Doc extends { readonly header: Header }>(
  mapId: string,
  kind: MapDocumentKind,
  schema: DocumentSchema<Doc>,
  raw: unknown,
): Doc {
  const read = placedDocument(schema, raw, { document: kind, map: mapId, subMap: null });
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

/** Own the exact raw documents whose fingerprint was verified, including unknown script fields, and
 *  the map's text beside them. Throws on a text document that is not its schema's. */
export function verifyMapDocuments(
  mapId: string,
  map: unknown,
  script: unknown,
  words: MapTextDocuments = NO_TEXT_DOCUMENTS,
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
  const raw: Documents = JSON.parse(text);
  const terrain = TerrainDocument.parse(raw.map);
  // A lane the format refuses fails the handle here rather than the boot that reads it.
  decodeTerrain(terrain);
  const parsed = deepFreeze({
    map: terrain,
    script: raw.script === null ? null : MapScript.parse(raw.script),
    strings: raw.strings === null ? null : placed(mapId, 'strings', StringsDocument, raw.strings),
    briefing: raw.briefing === null ? null : placed(mapId, 'briefing', BriefingDocument, raw.briefing),
    meta: raw.meta === null ? null : placed(mapId, 'meta', MetaDocument, raw.meta),
  });
  const handle = Object.freeze({
    mapId,
    fingerprint: mapDocumentsFingerprint({ map: raw.map, script: raw.script }),
  });
  retained.set(handle, { raw, parsed });
  return handle;
}

function retainedOf(handle: VerifiedMapDocuments): Retained {
  const value = retained.get(handle);
  if (value === undefined) throw new Error('Unverified map documents');
  return value;
}

/** The verified raw documents themselves, for the transfer envelope to serialize; never mutate them. */
export function rawVerifiedMapDocuments(handle: VerifiedMapDocuments): Documents {
  return retainedOf(handle).raw;
}

/** The boot inputs, parsed once at verification and frozen. */
export function readVerifiedMapDocuments(
  handle: VerifiedMapDocuments,
  mapId: string = handle.mapId,
): ParsedDocuments {
  if (handle.mapId !== mapId) throw new Error('Verified map does not match boot map');
  return retainedOf(handle).parsed;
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
  const [map, script, strings, briefing, meta] = await Promise.all(
    ['.json', '.script.json', '.strings.json', '.briefing.json', '.meta.json'].map((suffix) =>
      readDocument(`/maps/${mapId}${suffix}`, fetchImpl),
    ),
  );
  if (map === null) return null;
  // A local text document that is not this map's as its schema reads it plays as absent, as a
  // single-player boot reads it.
  const own = <Doc extends { readonly header: Header }>(
    kind: MapDocumentKind,
    schema: DocumentSchema<Doc>,
    value: unknown,
  ): unknown =>
    placedDocument(schema, value, { document: kind, map: mapId, subMap: null }).ok ? value : null;
  const words = {
    strings: own('strings', StringsDocument, strings),
    briefing: own('briefing', BriefingDocument, briefing),
    meta: own('meta', MetaDocument, meta),
  };
  return verifyMapDocuments(mapId, map, script, words);
}
