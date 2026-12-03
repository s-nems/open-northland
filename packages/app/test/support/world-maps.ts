import type { TerrainEntities, TerrainMapFile } from '@open-northland/data';
import {
  type DecodedTerrain,
  decodeTerrain,
  encodeTerrain,
  MAP_FORMAT_VERSION,
  mapRulesFingerprint,
  ScriptDocument,
  TerrainDocument,
} from '@open-northland/map-format';
import { halfCellMapFromCells, type TerrainMap } from '@open-northland/sim';
import { GRASS } from '../../src/catalog/buildings.js';
import type { ContentIr } from '../../src/content/ir/rows.js';
import { lowerMapTerrain } from '../../src/content/map/ground.js';
import type { AuthoredEntities } from '../../src/game/world/index.js';

/** The synthetic maps the world-builder tests run over - the one place their grids are described. */

/** The one ground pattern of {@link decodedTerrain}, which content without ground rows walks as land. */
const MEADOW_PATTERN = 'meadow 01';

/** A HALF-CELL grid (the sim's node resolution) with typeIds the synthetic strip never declares
 *  (5, 16, 22, …), cycling per node. */
export function mixedGrid(width: number, height: number): TerrainMap {
  return {
    resolution: 'half-cell',
    width,
    height,
    typeIds: Array.from({ length: width * height }, (_, i) => [5, 16, 22, 5][i % 4] as number),
  };
}

/**
 * A `width x height` meadow map as its decoded terrain document: no overlays, objects, fish or
 * exceptions, flat. `lanes` replaces what a case authors.
 */
export function decodedTerrain(
  width: number,
  height: number,
  lanes: Partial<DecodedTerrain> = {},
): DecodedTerrain {
  const cells = width * height;
  const none = new Uint32Array(0);
  return {
    header: { document: 'terrain', format: MAP_FORMAT_VERSION, map: 'test' },
    width,
    height,
    materials: { names: ['meadow green'], cells: new Uint16Array(cells) },
    ground: { names: [MEADOW_PATTERN], a: new Uint16Array(cells), b: new Uint16Array(cells) },
    transitions: {
      names: [],
      layers: [
        { a: new Uint16Array(cells), b: new Uint16Array(cells) },
        { a: new Uint16Array(cells), b: new Uint16Array(cells) },
      ],
    },
    elevation: new Uint8Array(cells),
    shade: { cells: none, values: new Uint8Array(0) },
    roughness: { nodes: none, values: new Uint8Array(0) },
    roads: { nodes: none },
    objects: {
      names: [],
      nodes: none,
      types: new Uint16Array(0),
      levels: new Uint8Array(0),
      owners: { nodes: none, seats: new Uint8Array(0) },
      chests: [],
    },
    fish: [],
    picks: { transitions: none },
    ...lanes,
  };
}

/** {@link decodedTerrain} as the game holds it once loaded, its ground read through `ir`'s rows. */
export function meadowMap(width: number, height: number, ir: ContentIr = {}): TerrainMapFile {
  return lowerMapTerrain(decodedTerrain(width, height), ir);
}

/** The 6×6 meadow map the authored-entity cases stand on; its 12×12 node lattice is what the authored
 *  half-cell coords (0..11 per axis) bounds-check against. */
export const AUTHORED_MAP_SIDE = 6;

/** A one-cell map's terrain document as its file holds it, its height `elevation` so two can differ. */
export function tinyTerrainDocument(elevation = 0): TerrainDocument {
  return JSON.parse(
    JSON.stringify(encodeTerrain(decodedTerrain(1, 1, { elevation: Uint8Array.of(elevation) }))),
  );
}

/** The rules fingerprint of a map's terrain and script documents as its files serve them. */
export function servedFingerprint(terrain: unknown, script: unknown): string {
  return mapRulesFingerprint({
    terrain: decodeTerrain(TerrainDocument.parse(terrain)),
    script: script === null ? null : ScriptDocument.parse(script),
  });
}

/** The authored map's terrain document, as a map's files serve it. */
export function authoredTerrainDocument(): TerrainDocument {
  return encodeTerrain(decodedTerrain(AUTHORED_MAP_SIDE, AUTHORED_MAP_SIDE));
}

/** The authored map as the game holds it once loaded. */
export function authoredMapFile(): TerrainMapFile {
  return meadowMap(AUTHORED_MAP_SIDE, AUTHORED_MAP_SIDE);
}

/** The authored map's ground as an all-grass sim grid of the sandbox content. */
export function authoredMap(): TerrainMap {
  return halfCellMapFromCells({
    width: AUTHORED_MAP_SIDE,
    height: AUTHORED_MAP_SIDE,
    typeIds: new Array(AUTHORED_MAP_SIDE * AUTHORED_MAP_SIDE).fill(GRASS),
  });
}

/** `entities` as a map's script carries them, the lanes a case does not author empty. */
export function scriptEntities(entities: AuthoredEntities): TerrainEntities {
  return { vehicles: [], guides: [], familyLinks: [], ...entities };
}
