import {
  type BriefingDocument,
  decodeTerrain,
  type LoweredScript,
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  MAX_MAP_DOCUMENT_BYTES,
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
import type { ContentIr } from '../ir/rows.js';
import { lowerMapScript } from '../map/loader.js';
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
 *  terrain stays a document, which each reader decodes into lanes of its own, and the script one,
 *  which each reader lowers over its content. */
interface ParsedDocuments {
  readonly map: TerrainDocument;
  readonly script: ScriptDocument | null;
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
  const lanes = decodeTerrain(terrain);
  const parsed = deepFreeze({
    map: terrain,
    script: placedScript(mapId, raw.script),
    strings: placed(mapId, 'strings', raw.strings),
    briefing: placed(mapId, 'briefing', raw.briefing),
    meta: placed(mapId, 'meta', raw.meta),
  });
  const handle = Object.freeze({
    mapId,
    fingerprint: roomRulesFingerprint(
      { terrain: lanes, script: parsed.script },
      parsed.meta?.subMaps.map((subMap) => subMap.id) ?? [],
    ),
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
  return verifyMapDocuments(mapId, map, read.get('script') ?? null, words);
}
