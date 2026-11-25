import { MapBriefing, MapMeta, MapScript, MapStrings, type TerrainMapFile } from '@open-northland/data';
import {
  type DecodedTerrain,
  decodeTerrain,
  groundTable,
  lowerTerrain,
  type MaterialTable,
  mapConversionView,
  materialTable,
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

/**
 * A decoded map's meta sidecar, or null when it is absent or malformed (the map then plays no music
 * and the mission book has no map name or menu description to fall back on).
 */
export async function loadMapMeta(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<MapMeta | null> {
  const safe = safeMapId(id);
  if (safe === null) return null;
  try {
    const res = await fetchImpl(`/maps/${safe}.meta.json`);
    if (!res.ok) return null;
    return MapMeta.parse(await res.json());
  } catch (err) {
    // Otherwise a corrupt sidecar is indistinguishable from a map that authored nothing.
    diag.warn('content', `loadMapMeta: malformed /maps/${safe}.meta.json (${String(err)})`);
    return null;
  }
}

/**
 * A decoded map's briefing sidecar: the mission-window pages per language and cutscene id. A 404 is
 * normal absence (a map without briefings) and returns null silently; a malformed file warns.
 */
export async function loadMapBriefing(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<MapBriefing | null> {
  const safe = safeMapId(id);
  if (safe === null) return null;
  try {
    const res = await fetchImpl(`/maps/${safe}.briefing.json`);
    if (!res.ok) return null;
    return MapBriefing.parse(await res.json());
  } catch (err) {
    diag.warn('content', `loadMapBriefing: malformed /maps/${safe}.briefing.json (${String(err)})`);
    return null;
  }
}

/**
 * A decoded map's own string table per language: the tribute descriptions, human names and info lines
 * its script points at by id. A 404 is normal absence and returns null silently; a malformed file warns.
 */
export async function loadMapStrings(
  id: string,
  fetchImpl: ContentFetch = contentFetch,
): Promise<MapStrings | null> {
  const safe = safeMapId(id);
  if (safe === null) return null;
  try {
    const res = await fetchImpl(`/maps/${safe}.strings.json`);
    if (!res.ok) return null;
    return MapStrings.parse(await res.json());
  } catch (err) {
    diag.warn('content', `loadMapStrings: malformed /maps/${safe}.strings.json (${String(err)})`);
    return null;
  }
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
