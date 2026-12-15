import type { ContentSet, LoweredMapScript, TerrainEntities, TerrainMapFile } from '@open-northland/data';
import {
  decodedGroundOf,
  decodedObjectsOf,
  decodedTerrainOf,
  type EditorTerrain,
} from '@open-northland/editor/model';
import { lowerTerrain, relowerTerrain } from '@open-northland/map-format';
import { createLandscapeCountsCache, type Simulation } from '@open-northland/sim';
import type { ContentIr } from '../../../content/ir/rows.js';
import { mapGroundTable } from '../../../content/map/ground.js';
import { patchedWorldTerrain, type WorldTerrain } from '../../../entries/map/world.js';
import { buildEditorWorld, type EditorWorld } from './build.js';
import { type LoweredChange, loweredChangeOf, patchedTerrain, type TerrainPost } from './terrain-post.js';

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
 * that as a match does and makes the others anew, again only where a patch reaches. `built` hears the
 * simulation of each world built.
 */
export function createEditorWorldBuilder(
  { ir, content }: EditorWorldContent,
  built?: (sim: Simulation) => void,
): (request: EditorWorldRequest) => EditorWorld {
  const grounds = mapGroundTable(ir);
  const landscapeCounts = createLandscapeCountsCache();
  let terrain: EditorTerrain | null = null;
  /** The lowering of `terrain` as it stands; null once a post changed it until it is lowered again. */
  let map: TerrainMapFile | null = null;
  let kept: WorldTerrain | undefined;
  return ({ terrain: post, script, entities }) => {
    let change: LoweredChange | null = null;
    if (post?.kind === 'whole') terrain = post.terrain;
    else if (post?.kind === 'patch' && terrain !== null) {
      terrain = patchedTerrain(terrain, post);
      change = loweredChangeOf(post);
    }
    if (terrain === null) throw new Error("the editor world's first build carries the whole terrain");
    if (post !== null) {
      const before = { map, kept };
      map = null;
      kept = undefined;
      const relowered =
        before.map === null || change === null
          ? null
          : relowerTerrain(before.map, decodedGroundOf(terrain), grounds, {
              cells: change.cells,
              nodes: change.nodes,
              ...(change.objects ? { objects: decodedObjectsOf(terrain) } : {}),
            });
      if (relowered !== null) {
        map = relowered.map;
        // The sandbox catalog's landscape types follow the map, so only real content takes them over.
        if (before.kept !== undefined && content !== null)
          kept = patchedWorldTerrain(before.kept, map, ir, relowered.nodes, change?.objects ?? false);
      }
    }
    map ??= lowerTerrain(decodedTerrainOf(terrain), grounds);
    const adopted = kept;
    // A build that throws leaves a graph half taken over, so the next one makes its own.
    kept = undefined;
    const made = buildEditorWorld({ map, script, entities, ir, content }, adopted, landscapeCounts);
    kept = made.terrain ?? undefined;
    built?.(made.sim);
    return made.world;
  };
}
