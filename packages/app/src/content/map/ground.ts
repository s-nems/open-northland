import type { TerrainMapFile } from '@open-northland/data';
import {
  type DecodedTerrain,
  decodeTerrain,
  type GroundTable,
  groundTable,
  groundView,
  lowerTerrain,
  type MaterialTable,
  materialTable,
  TerrainDocument,
} from '@open-northland/map-format';
import type { ContentIr } from '../ir/rows.js';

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
