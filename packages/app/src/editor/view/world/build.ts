import type { ContentIr } from '@open-northland/content/ir/rows';
import {
  type ContentSet,
  HALF_CELLS_PER_CELL,
  type LoweredMapScript,
  mapLobbySlots,
  PLACEMENT_STRIDE,
  type TerrainEntities,
  type TerrainMapFile,
} from '@open-northland/data';
import { OBSERVER_SEAT } from '@open-northland/lockstep';
import type { MinimapObjects } from '@open-northland/render/data';
import {
  components,
  type LandscapeCountsCache,
  type LandscapeEditView,
  type MissionScript,
  type NodeFactsAnswer,
  nodeHxOfPosition,
  nodeHyOfPosition,
  type Simulation,
  takeSnapshot,
  type WorldSnapshot,
} from '@open-northland/sim';
import { mapSession } from '@open-northland/world/game/match/session-url';
import type { WorldTerrain } from '@open-northland/world/game/world/map-world';
import { buildMapWorldFromInputs } from '@open-northland/world/game/world/map-world-inputs';
import { MINIMAP_OBJECT_TYPES } from '@open-northland/world-view/minimap/bake';
import { minimapFeatureOfGoodTypes } from '@open-northland/world-view/minimap/live-objects';
import { type EntityValues, NO_ENTITY_VALUE } from './entity-values.js';
import { unitsAtRest, withoutEnemies } from './still.js';
import { animalsOnStoredNodes } from './stored-animals.js';

/** What the editor's world is built from, as a match's world is. */
export interface EditorWorldInputs {
  readonly map: TerrainMapFile;
  readonly script: LoweredMapScript | null;
  /** The map's authored units. */
  readonly entities: TerrainEntities | null;
  readonly ir: ContentIr;
  /** Null builds on the sandbox catalog. */
  readonly content: ContentSet | null;
}

/** The editor's world as the view draws it: plain structured-cloneable data, posted by its worker. */
export interface EditorWorld {
  /** The world's entities but the ones the static layer draws, without the events of its build. */
  readonly snapshot: WorldSnapshot;
  /** The nodes of the landscape objects the world draws as entities from the start: fields, chests,
   *  goods on the ground and walls, row-major over the half-cell lattice. */
  readonly pooledNodes: Uint32Array;
  /** The world's building looks when it built on the sandbox catalog; null on the content the view
   *  sent, whose looks the view holds already. */
  readonly sandboxLooks: ContentSet['buildingLooks'] | null;
  /** The script the world loaded and the map's tints, which light the scene as a match's start does. */
  readonly missions: MissionScript | undefined;
  readonly landscapeEdits: LandscapeEditView;
  /** What every node allows and what takes it, which the hex layers and the hex line read. */
  readonly hexes: NodeFactsAnswer;
  /** Each node's open `HEX_EDGE` bits, row-major over the half-cell lattice: the ground lattice the
   *  world's walks step along. */
  readonly groundEdges: Uint8Array;
  /** The good each resource node the static layer draws yields, by entity id: the snapshot leaves them
   *  out, and {@link hexes} names them. */
  readonly resourceGoods: EntityValues;
  /** The landscape graphic each of those nodes stands as, by entity id, where it names one. */
  readonly resourceGraphics: EntityValues;
  /** The forest and ore of those nodes as the game's minimap draws them on its ground. */
  readonly minimapObjects: MinimapObjects;
}

/** A built editor world with the terrain a later world of the same map and content takes over, and the
 *  simulation that answers the view's questions of it. */
export interface BuiltEditorWorld {
  readonly world: EditorWorld;
  readonly terrain: WorldTerrain | null;
  readonly sim: Simulation;
}

/** The numbers {@link MinimapObjects.placements} holds per placement. */
const MINIMAP_PLACEMENT_STRIDE = 3;

/** Editor design value: the seed of every editor world, so a map's world builds the same each time. */
export const EDITOR_WORLD_SEED = 1;

/**
 * The world a match on the map starts as, seen by an observer with seed `EDITOR_WORLD_SEED` and the
 * script off, built by the match's own builder so ids, positions and looks are the match's. No seat is an
 * enemy of another, units stand as they spawned and animals on their stored nodes; the resource nodes and
 * bushes the static layer draws leave the snapshot. `terrain` is an earlier world's of the same map, IR
 * and content; `landscapeCounts` is shared by the worlds built on one terrain.
 */
export function buildEditorWorld(
  inputs: EditorWorldInputs,
  terrain?: WorldTerrain,
  landscapeCounts?: LandscapeCountsCache,
): BuiltEditorWorld {
  const { map, script, ir, content } = inputs;
  const params = new URLSearchParams({ player: OBSERVER_SEAT, seed: String(EDITOR_WORLD_SEED) });
  const session = mapSession(params, script === null ? [] : mapLobbySlots(script));
  const built = buildMapWorldFromInputs(
    {
      map,
      ir,
      script: script === null ? null : withoutEnemies(script),
      entities: inputs.entities,
      content,
      session,
      missions: false,
      save: null,
    },
    {
      ...(terrain === undefined ? {} : { terrain }),
      ...(landscapeCounts === undefined ? {} : { landscapeCounts }),
    },
    false,
  );
  const { sim, extras } = built;
  // In id order, as a placement spawns after the one before.
  const staticIds = extras.harvestablePlacements.map((placement) => placement[0]).sort((a, b) => a - b);
  const idSpan = (staticIds.at(-1) ?? NO_ENTITY_VALUE) + 1;
  const statics = new Uint8Array(idSpan);
  // Indexed, as every loop of this once-a-build pass: an unoptimized `for...of` allocates per item.
  for (let index = 0; index < staticIds.length; index++) statics[staticIds[index] ?? NO_ENTITY_VALUE] = 1;
  // The statics, most of a map's entities, are read off the world the build holds and never cloned.
  const { tick, entities: started } = takeSnapshot(
    sim.world,
    sim.tick,
    [],
    (entity) => (statics[entity] ?? 0) === 0,
  );
  const tribes = new Map((content?.tribes ?? []).map((row) => [row.id, row.typeId]));
  const entities = animalsOnStoredNodes(
    unitsAtRest(started, tick),
    inputs.entities?.animals ?? [],
    (species) => tribes.get(species),
  );
  const hexes = sim.nodeFacts();
  if (hexes === null) throw new Error('the editor world is built on a map, so it has nodes');
  const groundEdges = built.terrain?.collision.groundEdges;
  if (groundEdges === undefined)
    throw new Error('the editor world is built on a map, so its ground has edges');
  const resourceGoods = new Int32Array(idSpan).fill(NO_ENTITY_VALUE);
  const resourceGraphics = new Int32Array(idSpan).fill(NO_ENTITY_VALUE);
  const featureOfGood = minimapFeatureOfGoodTypes(sim.content.goods);
  // Three numbers per placement: its node and its minimap object type.
  const minimapPlacements = new Int32Array(MINIMAP_PLACEMENT_STRIDE * staticIds.length);
  let placed = 0;
  for (let index = 0; index < staticIds.length; index++) {
    const entity = staticIds[index];
    if (entity === undefined || !sim.world.isAlive(entity)) continue;
    const resource = sim.world.tryGet(entity, components.Resource);
    const good = resource?.goodType;
    const graphic = resource?.gfxIndex;
    if (good !== undefined) resourceGoods[entity] = good;
    if (graphic !== undefined) resourceGraphics[entity] = graphic;
    const feature = good === undefined ? undefined : featureOfGood.get(good);
    const at = sim.world.tryGet(entity, components.Position);
    if (feature === undefined || at === undefined) continue;
    minimapPlacements[placed++] = nodeHxOfPosition(at.x, at.y);
    minimapPlacements[placed++] = nodeHyOfPosition(at.x, at.y);
    minimapPlacements[placed++] = MINIMAP_OBJECT_TYPES.indexOf(feature);
  }
  const world: EditorWorld = {
    snapshot: { tick, entities, events: [] },
    pooledNodes: nodesOfPlacements(map, extras.pooledPlacements),
    sandboxLooks: content === null ? sim.content.buildingLooks : null,
    missions: sim.missions,
    landscapeEdits: sim.landscapeEdits(),
    hexes,
    // The world's own lane, which the post copies.
    groundEdges: groundEdges instanceof Uint8Array ? groundEdges : Uint8Array.from(groundEdges),
    resourceGoods,
    resourceGraphics,
    minimapObjects: { types: MINIMAP_OBJECT_TYPES, placements: minimapPlacements.slice(0, placed) },
  };
  // The world never steps again: what only a step reads is let go, and the questions read none of it.
  sim.releaseStepCaches();
  return { world, terrain: built.terrain, sim };
}

/** The node each placement ordinal of `map`'s object list stands on. */
function nodesOfPlacements(map: TerrainMapFile, ordinals: readonly number[]): Uint32Array {
  const { placements } = map.objects;
  const nodeWidth = map.width * HALF_CELLS_PER_CELL;
  return Uint32Array.from(ordinals, (ordinal) => {
    const hx = placements[ordinal * PLACEMENT_STRIDE] ?? 0;
    const hy = placements[ordinal * PLACEMENT_STRIDE + 1] ?? 0;
    return hy * nodeWidth + hx;
  });
}
