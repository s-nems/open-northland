import type { SubMapId } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import {
  type DecodedTerrain,
  filmIds,
  type LoweredScript,
  listedForMultiplayer,
  lowerScript,
  MAP_DOCUMENT_SUFFIXES,
  type MapContentNames,
  type MetaDocument,
  placedDocument,
  placedTextDocument,
  recordingIds,
  ScriptDocument,
  type ScriptLowerer,
  ScriptNotLowered,
  type SubMapDocumentKind,
  subMapDocumentSuffix,
  type TextDocumentKind,
  type TextDocuments,
  type TextsDocument,
} from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';
import { loadIr } from '../ir/load.js';
import type { ContentIr } from '../ir/rows.js';
import { type ContentFetch, contentFetch } from '../url.js';
import { mapContentNamesOf } from './content-names.js';
import { decodeTerrainDocument } from './ground.js';

/**
 * The map fetch boundary: app-layer I/O for a map's documents, never allowed in the pure sim. A map
 * start reads and checks the whole map through `documents.ts`; these read one document each.
 */

/**
 * A map id must be a bare filename stem, so `?map=` can only ever fetch the files of one map under
 * `content/maps/` and never traverse out of the maps dir. Null for anything else.
 */
function safeMapId(id: string): string | null {
  return /^[a-z0-9_-]+$/i.test(id) ? id : null;
}

/** The names of the content the page serves, null without content or its ground rows. */
export async function servedContentNames(): Promise<MapContentNames | null> {
  const ir = await loadIr();
  return ir === null ? null : mapContentNamesOf(ir);
}

/** The served content and its names, which a map is checked and lowered against; throws the player's
 *  missing-content message without them. */
export async function requireServedContent(): Promise<{
  readonly ir: ContentIr;
  readonly names: MapContentNames;
}> {
  const ir = await loadIr();
  const names = ir === null ? null : mapContentNamesOf(ir);
  if (ir === null || names === null) throw new Error(messages().common.missingContentTitle);
  return { ir, names };
}

/** Where a map's `kind` document is served: the main map's, `subMap` null, or one sub-map's. */
function documentPath(id: string, kind: SubMapDocumentKind, subMap: SubMapId | null): string {
  return `/maps/${id}${subMap === null ? MAP_DOCUMENT_SUFFIXES[kind] : subMapDocumentSuffix(subMap, kind)}`;
}

/**
 * Load a map's terrain document (`/maps/<id>.terrain.json`, a sub-map's
 * `/maps/<id>.sub-<subMap>.terrain.json`) with its lanes decoded, which `lowerMapTerrain` turns into
 * the terrain the renderer and sim read once the content is in. Returns null (and logs) on a bad id,
 * a 404, or a malformed document.
 */
export async function loadTerrainMap(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
  subMap: SubMapId | null = null,
): Promise<DecodedTerrain | null> {
  const safe = safeMapId(id);
  if (safe === null) {
    diag.warn('content', `loadTerrainMap: ignoring unsafe map id "${id}"`);
    return null;
  }
  try {
    const path = documentPath(safe, 'terrain', subMap);
    const res = await fetchImpl(path);
    if (!res.ok) {
      diag.warn('content', `loadTerrainMap: ${path} -> HTTP ${res.status}`);
      return null;
    }
    return decodeTerrainDocument(await res.json());
  } catch (err) {
    diag.warn('content', `loadTerrainMap: failed to load "${safe}" (${String(err)})`);
    return null;
  }
}

/**
 * One of a map's documents as its schema parses it, or null when it is absent, malformed, or placed
 * by its header in another map; all but absence warn.
 */
async function loadTextDocument<K extends TextDocumentKind>(
  id: string,
  kind: K,
  fetchImpl: ContentFetch,
  subMap: SubMapId | null = null,
): Promise<TextDocuments[K] | null> {
  const safe = safeMapId(id);
  if (safe === null) return null;
  const path =
    kind === 'meta' ? `/maps/${safe}${MAP_DOCUMENT_SUFFIXES.meta}` : documentPath(safe, kind, subMap);
  try {
    const res = await fetchImpl(path);
    if (!res.ok) return null;
    const read = placedTextDocument(kind, await res.json(), safe, subMap);
    if (read.ok) return read.document;
    diag.warn('content', `malformed ${path} (${read.problem})`);
  } catch (err) {
    diag.warn('content', `unreadable ${path} (${String(err)})`);
  }
  return null;
}

/** A map's meta document: its title, listing, music and assets. */
export function loadMapMeta(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<MetaDocument | null> {
  return loadTextDocument(id, 'meta', fetchImpl);
}

/** A map's or one sub-map's texts document: the texts its script and the meta name by id. */
export function loadMapTexts(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
  subMap: SubMapId | null = null,
): Promise<TextsDocument | null> {
  return loadTextDocument(id, 'texts', fetchImpl, subMap);
}

/**
 * A map's script the game cannot read: a document the format refuses, one placed in another map, or
 * one the content cannot lower. Its message tells the player so; `cause` says what was wrong.
 */
export class MapScriptUnreadable extends Error {
  constructor(cause: string) {
    super(messages().common.unreadableScriptTitle, { cause });
  }
}

/** The failure of reading map `mapId`'s script, logged with what was wrong. */
function unreadableScript(mapId: string, cause: string): MapScriptUnreadable {
  diag.warn('content', `the script of ${mapId} cannot be read (${cause})`);
  return new MapScriptUnreadable(cause);
}

/**
 * Load a map's or one sub-map's script document: its seats, rules and units. A 404 is normal absence
 * and returns null; a file that is there and is not this map's script document throws
 * `MapScriptUnreadable`. A fetch that fails, or a body that does not arrive, rejects with its own
 * error: the script was not read, which says nothing about whether it can be.
 */
export async function loadScriptDocument(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
  subMap: SubMapId | null = null,
): Promise<ScriptDocument | null> {
  const safe = safeMapId(id);
  if (safe === null) return null;
  const res = await fetchImpl(documentPath(safe, 'script', subMap));
  if (!res.ok) return null;
  let raw: unknown;
  try {
    raw = await res.json();
  } catch (err) {
    // A body that is no JSON is a script nobody can read; any other failure is the transport's.
    if (!(err instanceof SyntaxError)) throw err;
    throw unreadableScript(safe, String(err));
  }
  const read = placedDocument(ScriptDocument, raw, { document: 'script', map: safe, subMap });
  if (!read.ok) throw unreadableScript(safe, read.problem);
  return read.document;
}

/** The map's documents a script is lowered beside; an absent one names no seat and no sub-map. */
interface ScriptNeighbours {
  readonly texts?: TextsDocument | null;
  readonly meta?: MetaDocument | null;
  /** A network room plays the map: without a meta document to list it, its main script plays as
   *  multiplayer. A listing present decides alone, so an unlisted map stays single-player. */
  readonly room?: boolean;
  /** The map's main script, beside a sub-map's: the counters it shares are the sub-map's too. Null for a
   *  main script itself. Required, so no caller lowers a sub-map without them. */
  readonly mainScript: ScriptDocument | null;
  /** Lowers the script, by default whole: a lowerer of the scripts before it keeps their rules. */
  readonly lower?: ScriptLowerer;
}

/**
 * The script the world build reads of a script document: its names joined to the content's type ids,
 * its rules as the triggers the mission decoder reads, its units as authored placements. Throws
 * `MapScriptUnreadable` for a document the content cannot lower.
 */
export function lowerMapScript(
  document: ScriptDocument,
  ir: ContentIr,
  { texts, meta, room = false, mainScript, lower = lowerScript }: ScriptNeighbours,
): LoweredScript {
  const listed = meta != null ? listedForMultiplayer(meta.listing.types) : room;
  try {
    return lower(document, ir, {
      ...(texts == null ? {} : { texts: texts.texts }),
      ...(meta == null
        ? {}
        : {
            subMaps: meta.subMaps.map((subMap) => subMap.id),
            recordings: recordingIds(meta.assets),
            films: filmIds(meta.assets),
          }),
      multiplayer: document.header.subMap === undefined && listed,
      ...(mainScript?.sharedCounters === undefined ? {} : { sharedCounters: mainScript.sharedCounters }),
    });
  } catch (err) {
    if (!(err instanceof ScriptNotLowered)) throw err;
    throw unreadableScript(document.header.map, err.message);
  }
}

/** A map's or one sub-map's script as the world build reads it, loaded with the documents it is
 *  lowered beside: its own texts, the map's meta and, for a sub-map, its main script; null when it has none. */
export async function loadMapScript(
  id: string,
  ir: ContentIr,
  fetchImpl: ContentFetch = contentFetch,
  subMap: SubMapId | null = null,
): Promise<LoweredScript | null> {
  const [document, texts, meta, mainScript] = await Promise.all([
    loadScriptDocument(id, fetchImpl, subMap),
    loadMapTexts(id, fetchImpl, subMap),
    loadMapMeta(id, fetchImpl),
    subMap === null ? null : loadScriptDocument(id, fetchImpl),
  ]);
  return document === null ? null : lowerMapScript(document, ir, { texts, meta, mainScript });
}
