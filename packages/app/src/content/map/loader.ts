import { MapScript, type TerrainMapFile } from '@open-northland/data';
import {
  BriefingDocument,
  type DecodedTerrain,
  type DocumentSchema,
  decodeTerrain,
  groundTable,
  type Header,
  lowerTerrain,
  type MapDocumentKind,
  type MaterialTable,
  MetaDocument,
  mapConversionView,
  materialTable,
  placedDocument,
  StringsDocument,
  TerrainDocument,
} from '@open-northland/data/map-format';
import { diag } from '../../diag/index.js';
import type { ContentIr } from '../ir/rows.js';
import { type ContentFetch, contentFetch } from '../url.js';

/**
 * The map fetch boundary: app-layer I/O for a map's documents, never allowed in the pure sim. The maps
 * are gitignored, so a checkout without `content/` degrades to the demo world.
 */

/**
 * A map id must be a bare filename stem, so `?map=` can only ever fetch a single
 * `content/maps/<id>.json` and never traverse out of the maps dir. Null for anything else.
 */
function safeMapId(id: string): string | null {
  return /^[a-z0-9_-]+$/i.test(id) ? id : null;
}

/** A served terrain document with its lanes decoded; throws on a document the format refuses. */
export function decodeTerrainDocument(raw: unknown): DecodedTerrain {
  return decodeTerrain(TerrainDocument.parse(raw));
}

/** The game's terrain of a decoded map: its computed lanes over the content's ground rows. */
export function lowerMapTerrain(terrain: DecodedTerrain, ir: ContentIr): TerrainMapFile {
  const grounds = groundTable({
    patterns: ir.gfxPatterns ?? [],
    triangleTypes: ir.trianglePatternTypes ?? [],
  });
  return lowerTerrain(terrain, grounds);
}

/** The content's ground materials, or null for an IR without the pattern rows. */
export function groundMaterials({
  gfxPatterns,
  gfxPatternPointTypes,
  trianglePatternTypes,
}: ContentIr): MaterialTable | null {
  if (gfxPatterns === undefined || gfxPatternPointTypes === undefined || trianglePatternTypes === undefined)
    return null;
  return materialTable(mapConversionView({ gfxPatterns, gfxPatternPointTypes, trianglePatternTypes }));
}

/**
 * Load a map's terrain document (`/maps/<id>.json`) with its lanes decoded, which `lowerMapTerrain`
 * turns into the terrain the renderer and sim read once the content is in. Returns null (and logs) on
 * a bad id, a 404, or a malformed document, so the entry degrades to the synthetic strip. `fetchImpl`
 * is injectable for testing without a network.
 */
export async function loadTerrainMap(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<DecodedTerrain | null> {
  const safe = safeMapId(id);
  if (safe === null) {
    diag.warn('content', `loadTerrainMap: ignoring unsafe map id "${id}"`);
    return null;
  }
  try {
    const res = await fetchImpl(`/maps/${safe}.json`);
    if (!res.ok) {
      diag.warn(
        'content',
        `loadTerrainMap: /maps/${safe}.json -> HTTP ${res.status} (falling back to the strip)`,
      );
      return null;
    }
    return decodeTerrainDocument(await res.json());
  } catch (err) {
    diag.warn(
      'content',
      `loadTerrainMap: failed to load "${safe}" (${String(err)}); falling back to the strip`,
    );
    return null;
  }
}

/** The suffix each document of a map besides its terrain and script is served under. */
const TEXT_DOCUMENT_SUFFIXES = {
  meta: '.meta.json',
  strings: '.strings.json',
  briefing: '.briefing.json',
} as const satisfies Partial<Record<MapDocumentKind, string>>;

/**
 * One of a map's documents as `schema` parses it, or null when it is absent, malformed, or placed by
 * its header in another map; all but absence warn. The map then plays without it: no music, no
 * names or pages.
 */
async function loadTextDocument<Doc extends { readonly header: Header }>(
  id: string,
  document: keyof typeof TEXT_DOCUMENT_SUFFIXES,
  schema: DocumentSchema<Doc>,
  fetchImpl: ContentFetch,
): Promise<Doc | null> {
  const safe = safeMapId(id);
  if (safe === null) return null;
  const path = `/maps/${safe}${TEXT_DOCUMENT_SUFFIXES[document]}`;
  try {
    const res = await fetchImpl(path);
    if (!res.ok) return null;
    const read = placedDocument(schema, await res.json(), { document, map: safe, subMap: null });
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
  return loadTextDocument(id, 'meta', MetaDocument, fetchImpl);
}

/** A map's briefing document: the mission-window pages its script opens. */
export function loadMapBriefing(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<BriefingDocument | null> {
  return loadTextDocument(id, 'briefing', BriefingDocument, fetchImpl);
}

/** A map's strings document: the texts its script and meta name by id. */
export function loadMapStrings(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<StringsDocument | null> {
  return loadTextDocument(id, 'strings', StringsDocument, fetchImpl);
}

/**
 * Load a decoded map's script sidecar: the player roster, diplomacy and mission triggers. A 404 is normal
 * absence and returns null silently; a malformed file returns null with a warning, so the entry degrades
 * to the roster-less defaults.
 */
export async function loadMapScript(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<MapScript | null> {
  const safe = safeMapId(id);
  if (safe === null) return null;
  try {
    const res = await fetchImpl(`/maps/${safe}.script.json`);
    if (!res.ok) return null;
    return MapScript.parse(await res.json());
  } catch (err) {
    diag.warn('content', `loadMapScript: malformed /maps/${safe}.script.json (${String(err)})`);
    return null;
  }
}
