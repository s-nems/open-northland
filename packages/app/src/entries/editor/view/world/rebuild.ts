import type { ContentSet, MapScript, TerrainEntities, TerrainMapFile } from '@open-northland/data';
import { decodedTerrainOf, type EditorTerrain } from '@open-northland/editor/model';
import type { ContentIr } from '../../../../content/ir/rows.js';
import { lowerMapTerrain } from '../../../../content/map/loader.js';
import type { WorldTerrain } from '../../../map/world.js';
import { buildEditorWorld, type EditorWorld } from './build.js';

/** What every world of one opened map is built on. */
export interface EditorWorldContent {
  readonly ir: ContentIr;
  /** Null builds on the sandbox catalog. */
  readonly content: ContentSet | null;
}

/** The documents one world is built from: plain structured-cloneable data. */
export interface EditorWorldRequest {
  /** The map's terrain as it now stands, which crosses to the worker as a copy of its lanes; null
   *  when it is the terrain of the build before. */
  readonly terrain: EditorTerrain | null;
  /** The script as the world build reads it, and its authored units. */
  readonly script: MapScript | null;
  readonly entities: TerrainEntities | null;
}

/**
 * Builds the editor's world again and again for one opened map. A request without a terrain builds on
 * the lowered map, the collision terrain and the terrain graph of the build before, which a unit edit
 * leaves as they are; a request with one lowers it as a match does and makes them anew.
 */
export function createEditorWorldBuilder({
  ir,
  content,
}: EditorWorldContent): (request: EditorWorldRequest) => EditorWorld {
  let map: TerrainMapFile | null = null;
  let kept: WorldTerrain | undefined;
  return ({ terrain, script, entities }) => {
    if (terrain !== null) {
      map = lowerMapTerrain(decodedTerrainOf(terrain), ir);
      kept = undefined;
    }
    if (map === null) throw new Error("the editor world's first build carries the terrain");
    const adopted = kept;
    // A build that throws leaves a graph half taken over, so the next one makes its own.
    kept = undefined;
    const built = buildEditorWorld({ map, script, entities, ir, content }, adopted);
    kept = built.terrain ?? undefined;
    return built.world;
  };
}
