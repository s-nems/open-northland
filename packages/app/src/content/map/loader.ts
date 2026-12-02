import { HumanPalettes, type TerrainMapFile } from '@open-northland/data';
import {
  type DecodedTerrain,
  decodeTerrain,
  type GroundTable,
  groundTable,
  groundView,
  type LoweredScript,
  lowerScript,
  lowerTerrain,
  MAP_DOCUMENT_SUFFIXES,
  type MapContentNames,
  type MapEquipmentNames,
  type MaterialTable,
  type MetaDocument,
  mapContentNames,
  materialTable,
  placedDocument,
  placedTextDocument,
  ScriptDocument,
  ScriptNotLowered,
  type SubMapDocumentKind,
  type SubMapId,
  subMapDocumentSuffix,
  TerrainDocument,
  type TextDocumentKind,
  type TextDocuments,
  type TextsDocument,
} from '@open-northland/data/map-format';
import { systems } from '@open-northland/sim';
import { diag } from '../../diag/index.js';
import { messages } from '../../i18n/index.js';
import { loadIr } from '../ir/load.js';
import type { ContentIr } from '../ir/rows.js';
import { equipClassOf } from '../real-content.js';
import { type ContentFetch, contentFetch } from '../url.js';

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

/** A served terrain document with its lanes decoded; throws on a document the format refuses. */
export function decodeTerrainDocument(raw: unknown): DecodedTerrain {
  return decodeTerrain(TerrainDocument.parse(raw));
}

/** The content's rows a map's ground table is made of. */
export function mapGroundRows(ir: ContentIr): Parameters<typeof groundTable>[0] {
  return { patterns: ir.gfxPatterns ?? [], triangleTypes: ir.trianglePatternTypes ?? [] };
}

/** The content's ground rows as a map's computed lanes read them. */
export function mapGroundTable(ir: ContentIr): GroundTable {
  return groundTable(mapGroundRows(ir));
}

/** The names of the served content, which a map's documents are checked against, or null for an IR
 *  without the pattern rows; any other lane the IR lacks names nothing. */
export function mapContentNamesOf(ir: ContentIr): MapContentNames | null {
  const { gfxPatterns, gfxPatternPointTypes, trianglePatternTypes } = ir;
  if (gfxPatterns === undefined || gfxPatternPointTypes === undefined || trianglePatternTypes === undefined)
    return null;
  const palettes = HumanPalettes.safeParse(ir.humanPalettes);
  return mapContentNames(
    {
      tribes: ir.tribes ?? [],
      animals: ir.animals ?? [],
      jobs: ir.jobs ?? [],
      goods: ir.goods ?? [],
      vehicles: ir.vehicles ?? [],
      buildings: ir.buildings ?? [],
      jobExperience: ir.jobExperience ?? [],
      humanPalettes: palettes.success ? palettes.data : { recipes: [] },
      buildingBobs: ir.buildingBobs ?? [],
      landscapeGfx: ir.landscapeGfx ?? [],
      gfxPatternTransitions: ir.gfxPatternTransitions ?? [],
      gfxPatterns,
      gfxPatternPointTypes,
      trianglePatternTypes,
    },
    {
      equipment: equipmentNames(ir),
      bodies: (ir.jobs ?? []).flatMap((job) =>
        job.id !== undefined && systems.mayTakeOwnBody(job.id) ? [job.id] : [],
      ),
    },
  );
}

/** The goods of the served content a placed person may hold, by the game's rule of who holds what. */
function equipmentNames(ir: ContentIr): MapEquipmentNames {
  const classes = (ir.goods ?? []).flatMap((good) => {
    const equip = equipClassOf(good);
    return equip === undefined ? [] : [{ good: good.id, equip }];
  });
  const jobs = new Set((ir.jobs ?? []).flatMap((job) => (job.id === undefined ? [] : [job.id])));
  return {
    goods: classes.map(({ good, equip }) => ({ good, slot: equip.category })),
    holders: [...jobs].flatMap((job) => {
      const goods = classes.filter(({ equip }) => systems.mayStartWith(job, equip)).map(({ good }) => good);
      return goods.length === 0 ? [] : [{ job, goods }];
    }),
  };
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

/** The game's terrain of a decoded map: its computed lanes over the content's ground rows. */
export function lowerMapTerrain(terrain: DecodedTerrain, ir: ContentIr): TerrainMapFile {
  return lowerTerrain(terrain, mapGroundTable(ir));
}

/** The content's ground materials, or null for an IR without the pattern rows. */
export function groundMaterials({
  gfxPatterns,
  gfxPatternPointTypes,
  trianglePatternTypes,
}: ContentIr): MaterialTable | null {
  if (gfxPatterns === undefined || gfxPatternPointTypes === undefined || trianglePatternTypes === undefined)
    return null;
  return materialTable(groundView({ gfxPatterns, gfxPatternPointTypes, trianglePatternTypes }));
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
export interface ScriptNeighbours {
  readonly texts?: TextsDocument | null;
  readonly meta?: MetaDocument | null;
}

/**
 * The script the world build reads of a script document: its names joined to the content's type ids,
 * its rules as the triggers the mission decoder reads, its units as authored placements. Throws
 * `MapScriptUnreadable` for a document the content cannot lower.
 */
export function lowerMapScript(
  document: ScriptDocument,
  ir: ContentIr,
  { texts, meta }: ScriptNeighbours = {},
): LoweredScript {
  try {
    return lowerScript(document, ir, {
      ...(texts == null ? {} : { texts: texts.texts }),
      ...(meta == null ? {} : { subMaps: meta.subMaps.map((subMap) => subMap.id) }),
    });
  } catch (err) {
    if (!(err instanceof ScriptNotLowered)) throw err;
    throw unreadableScript(document.header.map, err.message);
  }
}

/** A map's or one sub-map's script as the world build reads it, loaded with the documents it is
 *  lowered beside: its own texts and the map's meta; null when it has none. */
export async function loadMapScript(
  id: string,
  ir: ContentIr,
  fetchImpl: ContentFetch = contentFetch,
  subMap: SubMapId | null = null,
): Promise<LoweredScript | null> {
  const [document, texts, meta] = await Promise.all([
    loadScriptDocument(id, fetchImpl, subMap),
    loadMapTexts(id, fetchImpl, subMap),
    loadMapMeta(id, fetchImpl),
  ]);
  return document === null ? null : lowerMapScript(document, ir, { texts, meta });
}
