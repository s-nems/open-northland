import type { ContentIr } from '@open-northland/content/ir/rows';
import { mapGroundTable } from '@open-northland/content/map/ground';
import type {
  ContentSet,
  LoweredMapScript,
  NodeBox,
  TerrainEntities,
  TerrainMapFile,
} from '@open-northland/data';
import {
  decodedGroundOf,
  decodedObjectsOf,
  decodedTerrainOf,
  type EditorTerrain,
  type GroundSets,
  type LanePatch,
  lanePatchOf,
  redecodedGroundOf,
  writeLanePatch,
} from '@open-northland/editor/model';
import { lowerTerrain, relowerTerrain } from '@open-northland/map-format';
import { joinedBox } from '@open-northland/render/data';
import {
  createLandscapeCountsCache,
  releaseNodeFactsScratch,
  releaseStepCaches,
  type Simulation,
} from '@open-northland/sim';
import { patchedWorldTerrain, type WorldTerrain } from '@open-northland/world/game/world/map-world';
import { buildEditorWorld, type EditorWorld } from './build.js';
import { createKeptWorlds, type WorldDocuments } from './kept-worlds.js';
import { samePlain } from './same-plain.js';
import { createTerrainKey, type TerrainKey } from './terrain-key.js';
import { type LoweredChange, loweredChangeOf, patchedTerrain, type TerrainPost } from './terrain-post.js';
import { sharedWith } from './world-delta.js';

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

/** The builder of one opened map's worlds: called with a request, the world of its documents. */
export interface EditorWorldBuilder {
  (request: EditorWorldRequest): EditorWorld;
  /** The simulation of the newest world made: the one held while {@link EditorWorldBuilder.hold} asks for
   *  it, or one built now of its documents. */
  simulation(): Simulation;
  /** Hold the newest world's simulation between questions, or let it go, as at first: it takes more memory
   *  than all else the builder keeps, and without it each question builds one. */
  hold(held: boolean): void;
  /** Lets go of the step caches of the terrain graph the next build takes over and of the node facts'
   *  scratch, which its run makes again: for a builder that rests between builds. */
  rest(): void;
}

/**
 * Builds the editor's world again and again for one opened map. A request without a terrain builds on
 * the lowered map, the collision terrain and the terrain graph of the build before, which a unit edit
 * leaves as they are; a request with one writes it into the builder's own copy of the terrain, lowers
 * that as a match does and makes the others anew, again only where a patch reaches. A request of the
 * documents of a world made lately, as an undo or a redo asks, gets that world without a build.
 */
export function createEditorWorldBuilder({ ir, content }: EditorWorldContent): EditorWorldBuilder {
  const grounds = mapGroundTable(ir);
  const landscapeCounts = createLandscapeCountsCache();
  const worlds = createKeptWorlds();
  let terrain: EditorTerrain | null = null;
  let key: TerrainKey | null = null;
  /** A lowering of `terrain`, null before the first or after a whole one was posted; `since` holds what
   *  the terrain changed in after it, which a build lowers again only when it needs the map. */
  let map: TerrainMapFile | null = null;
  let since: LoweredChange | null = null;
  /** The index sets of `terrain` as `map` was lowered of, which a lowering again reuses where `since`
   *  wrote none of their lanes. */
  let sets: GroundSets | null = null;
  /** The collision terrain and terrain graph of `map`, which a later world takes over. */
  let kept: WorldTerrain | undefined;
  let holding = false;
  /** The newest world made with its documents, and its simulation while it is held. */
  let newest: { readonly documents: WorldDocuments; sim: Simulation | null } | null = null;
  /** The terrain of the newest world made where a refused request changed the one held since, null where
   *  the builder holds it: `base`'s lanes with `undo`, what each later patch of them wrote over, written
   *  back newest first. */
  let back: { readonly base: EditorTerrain; readonly undo: LanePatch[] } | null = null;

  /** The map of the terrain as it stands, lowered again where it changed. */
  const lowered = (held: EditorTerrain): TerrainMapFile => {
    if (map !== null && since !== null) {
      const change = since;
      const before = { map, kept };
      map = null;
      kept = undefined;
      since = null;
      const ground = sets === null ? decodedGroundOf(held) : redecodedGroundOf(sets, held, change.changes);
      sets = null;
      const relowered = relowerTerrain(before.map, ground, grounds, {
        cells: change.cells,
        nodes: change.nodes,
        ...(change.objects ? { objects: decodedObjectsOf(held) } : {}),
      });
      if (relowered !== null) {
        map = relowered.map;
        sets = { shade: ground.shade, roughness: ground.roughness, roads: ground.roads };
        // The sandbox catalog's landscape types follow the map, so only real content takes them over.
        if (before.kept !== undefined && content !== null)
          kept = patchedWorldTerrain(before.kept, map, ir, relowered.nodes, change.objects) ?? undefined;
      }
    }
    if (map === null) {
      const decoded = decodedTerrainOf(held);
      map = lowerTerrain(decoded, grounds);
      sets = { shade: decoded.shade, roughness: decoded.roughness, roads: decoded.roads };
    }
    return map;
  };

  /** Lets the held simulation go, its world too where the sim remembers it from the last question. */
  const letGo = (): void => {
    newest?.sim?.releaseStepCaches();
    if (newest !== null) newest.sim = null;
  };

  const buildOf = (documents: WorldDocuments, held: EditorTerrain) => {
    const lowering = lowered(held);
    const adopted = kept;
    // A build that throws leaves a graph half taken over, so the next one makes its own.
    kept = undefined;
    const { script, entities } = documents;
    const made = buildEditorWorld({ map: lowering, script, entities, ir, content }, adopted, landscapeCounts);
    kept = made.terrain ?? undefined;
    return made;
  };

  const build = ({ terrain: post, script, entities }: EditorWorldRequest): EditorWorld => {
    if (back === null && newest !== null && terrain !== null) back = { base: terrain, undo: [] };
    // A whole terrain equal to the one held, as a view built anew in place posts, keeps every world and
    // lowering made of it.
    if (post?.kind === 'whole' && (terrain === null || !samePlain(terrain, post.terrain))) {
      terrain = post.terrain;
      key = createTerrainKey(terrain);
      map = null;
      since = null;
      sets = null;
      kept = undefined;
      // A key compares only the states of the terrain it began with.
      worlds.clear();
    } else if (post?.kind === 'patch' && terrain !== null && key !== null) {
      const held = terrain.lanes;
      if (back?.base.lanes === held)
        for (const patch of post.lanes) back.undo.push(lanePatchOf(held, patch.lane, patch.stride, patch));
      for (const lane of post.lanes) key.before(lane);
      terrain = patchedTerrain(terrain, post);
      for (const lane of post.lanes) key.after(lane);
      since = joinedChange(since, loweredChangeOf(post));
    }
    if (terrain === null || key === null)
      throw new Error("the editor world's first build carries the whole terrain");
    const documents: WorldDocuments = {
      lanes: key.value(),
      names: terrain.names,
      fish: terrain.fish,
      script,
      entities,
    };
    const last = worlds.newest();
    const held = worlds.find(documents);
    if (held !== null) {
      // The newest world asked for again, as a view built anew in place does, keeps its simulation.
      newest = { documents, sim: held === last && newest !== null ? newest.sim : null };
      back = null;
      return held;
    }
    // Let go before the build, which would otherwise hold two simulations at its peak: a question
    // before the next world builds this one again.
    letGo();
    const made = buildOf(documents, terrain);
    const world = sharedWith(worlds.newest(), made.world);
    worlds.keep(documents, world);
    newest = { documents, sim: holding ? made.sim : null };
    back = null;
    return world;
  };

  /** A simulation of `documents` on the terrain of the newest world made, which the builder no longer
   *  holds, built apart from the lowering and the terrain the builder keeps. */
  const builtBack = (documents: WorldDocuments, { base, undo }: NonNullable<typeof back>): Simulation => {
    const lanes = Object.fromEntries(
      Object.entries(base.lanes).map(([lane, values]) => [lane, values.slice()]),
    ) as unknown as EditorTerrain['lanes'];
    for (let at = undo.length - 1; at >= 0; at--) {
      const patch = undo[at];
      if (patch !== undefined) writeLanePatch(lanes, patch);
    }
    const restored = { ...base, lanes, names: documents.names, fish: documents.fish };
    const { script, entities } = documents;
    const map = lowerTerrain(decodedTerrainOf(restored), grounds);
    return buildEditorWorld({ map, script, entities, ir, content }).sim;
  };

  return Object.assign(build, {
    simulation(): Simulation {
      if (newest === null) throw new Error('the editor world builder made no world yet');
      if (newest.sim !== null) return newest.sim;
      let sim: Simulation;
      if (back !== null && (back.base !== terrain || back.undo.length > 0))
        sim = builtBack(newest.documents, back);
      else if (terrain === null) throw new Error('the editor world builder holds no terrain');
      else sim = buildOf(newest.documents, terrain).sim;
      if (holding) newest.sim = sim;
      return sim;
    },
    hold(held: boolean) {
      holding = held;
      if (!held) letGo();
    },
    rest() {
      if (kept !== undefined) releaseStepCaches(kept.graph);
      releaseNodeFactsScratch();
    },
  });
}

/** Both changes as one: the boxes joined, the objects changed where either changed them, and the lanes
 *  and dictionaries either changed. */
function joinedChange(a: LoweredChange | null, b: LoweredChange): LoweredChange {
  if (a === null) return b;
  return {
    cells: b.cells === null ? a.cells : joinedBox(a.cells, b.cells),
    nodes: joinedNodes(a.nodes, b.nodes),
    objects: a.objects || b.objects,
    changes: {
      lanes: new Set([...a.changes.lanes, ...b.changes.lanes]),
      names: new Set([...a.changes.names, ...b.changes.names]),
    },
  };
}

function joinedNodes(a: NodeBox | null, b: NodeBox | null): NodeBox | null {
  if (a === null || b === null) return a ?? b;
  return {
    minHx: Math.min(a.minHx, b.minHx),
    maxHx: Math.max(a.maxHx, b.maxHx),
    minHy: Math.min(a.minHy, b.minHy),
    maxHy: Math.max(a.maxHy, b.maxHy),
  };
}
