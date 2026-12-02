import type { ContentSet, LoweredMapScript, TerrainEntities, TerrainMapFile } from '@open-northland/data';
import { decodedTerrainOf, type EditorTerrain } from '@open-northland/editor/model';
import type { Simulation } from '@open-northland/sim';
import type { ContentIr } from '../../../content/ir/rows.js';
import { lowerMapTerrain } from '../../../content/map/ground.js';
import type { WorldTerrain } from '../../../entries/map/world.js';
import { buildEditorWorld, type EditorWorld } from './build.js';
import { patchedTerrain, type TerrainPost } from './terrain-post.js';

/** What every world of one opened map is built on. */
export interface EditorWorldContent {
  readonly ir: ContentIr;
  /** Null builds on the sandbox catalog. */
  readonly content: ContentSet | null;
}

/** The documents one world is built from: plain structured-cloneable data. */
export interface EditorWorldRequest {
  /** What the map's terrain changed in since the request before, whole in the first; null when it is
   *  the terrain of the request before. */
  readonly terrain: TerrainPost | null;
  /** The script as the world build reads it, and its authored units; null when the content could not
   *  lower the script, and the world draws without it. */
  readonly script: LoweredMapScript | null;
  readonly entities: TerrainEntities | null;
}

/**
 * Builds the editor's world again and again for one opened map. A request without a terrain builds on
 * the lowered map, the collision terrain and the terrain graph of the build before, which a unit edit
 * leaves as they are; a request with one writes it into the builder's own copy of the terrain, lowers
 * that as a match does and makes them anew. `built` hears the simulation of each world built.
 */
export function createEditorWorldBuilder(
  { ir, content }: EditorWorldContent,
  built?: (sim: Simulation) => void,
): (request: EditorWorldRequest) => EditorWorld {
  let terrain: EditorTerrain | null = null;
  /** The lowering of `terrain` as it stands; null once a post changed it. */
  let map: TerrainMapFile | null = null;
  let kept: WorldTerrain | undefined;
  return ({ terrain: post, script, entities }) => {
    if (post?.kind === 'whole') terrain = post.terrain;
    else if (post?.kind === 'patch' && terrain !== null) terrain = patchedTerrain(terrain, post);
    if (post !== null) {
      map = null;
      kept = undefined;
    }
    if (terrain === null) throw new Error("the editor world's first build carries the whole terrain");
    map ??= lowerMapTerrain(decodedTerrainOf(terrain), ir);
    const adopted = kept;
    // A build that throws leaves a graph half taken over, so the next one makes its own.
    kept = undefined;
    const made = buildEditorWorld({ map, script, entities, ir, content }, adopted);
    kept = made.terrain ?? undefined;
    built?.(made.sim);
    return made.world;
  };
}
