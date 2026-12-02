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
import type {
  LandscapeEditView,
  MissionScript,
  NodeFactsAnswer,
  Simulation,
  WorldSnapshot,
} from '@open-northland/sim';
import type { ContentIr } from '../../../content/ir/rows.js';
import type { WorldTerrain } from '../../../entries/map/world.js';
import { buildMapWorldFromInputs } from '../../../entries/map/world-inputs.js';
import { mapSession } from '../../../game/match/session-url.js';
import { num } from '../../../game/snapshot/index.js';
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
  /** The world's building types when it built on the sandbox catalog; null on the content the view
   *  sent, whose building types the view holds already. */
  readonly sandboxBuildings: ContentSet['buildings'] | null;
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
  readonly resourceGoods: ReadonlyMap<number, number>;
  /** The landscape graphic each of those nodes stands as, by entity id, where it names one. */
  readonly resourceGraphics: ReadonlyMap<number, number>;
}

/** A built editor world with the terrain a later world of the same map and content takes over, and the
 *  simulation that answers the view's questions of it. */
export interface BuiltEditorWorld {
  readonly world: EditorWorld;
  readonly terrain: WorldTerrain | null;
  readonly sim: Simulation;
}

/** Editor design value: the seed of every editor world, so a map's world builds the same each time. */
export const EDITOR_WORLD_SEED = 1;

/**
 * The world a match on the map stands in when it starts, watched by an observer with seed
 * {@link EDITOR_WORLD_SEED} and the script off, built by the match's own builder: every entity has a
 * match's id and position, so the looks the renderer picks by id are the match's. But no seat is an enemy
 * of another ({@link withoutEnemies}), every person and animal stands as it spawned ({@link unitsAtRest})
 * and an animal on its stored node ({@link animalsOnStoredNodes}). The resource nodes and bushes the static
 * layer draws until they are worked leave the snapshot. `terrain` is what an earlier world of the same
 * map, IR and content gave.
 */
export function buildEditorWorld(inputs: EditorWorldInputs, terrain?: WorldTerrain): BuiltEditorWorld {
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
    terrain,
  );
  const { sim, extras } = built;
  const { tick, entities: started } = sim.snapshot();
  const tribes = new Map((content?.tribes ?? []).map((row) => [row.id, row.typeId]));
  const entities = animalsOnStoredNodes(unitsAtRest(started), inputs.entities?.animals ?? [], (species) =>
    tribes.get(species),
  );
  const statics = new Set<number>(extras.harvestablePlacements.map(([entity]) => entity));
  const hexes = sim.nodeFacts();
  if (hexes === null) throw new Error('the editor world is built on a map, so it has nodes');
  const groundEdges = built.terrain?.collision.groundEdges;
  if (groundEdges === undefined)
    throw new Error('the editor world is built on a map, so its ground has edges');
  const resourceGoods = new Map<number, number>();
  const resourceGraphics = new Map<number, number>();
  for (const entity of entities) {
    if (!statics.has(entity.id)) continue;
    const resource = entity.components.Resource as { goodType?: unknown; gfxIndex?: unknown } | undefined;
    const good = num(resource?.goodType);
    const graphic = num(resource?.gfxIndex);
    if (good !== undefined) resourceGoods.set(entity.id, good);
    if (graphic !== undefined) resourceGraphics.set(entity.id, graphic);
  }
  return {
    world: {
      snapshot: { tick, entities: entities.filter((entity) => !statics.has(entity.id)), events: [] },
      pooledNodes: nodesOfPlacements(map, extras.pooledPlacements),
      sandboxBuildings: content === null ? sim.content.buildings : null,
      missions: sim.missions,
      landscapeEdits: sim.landscapeEdits(),
      hexes,
      // The world's own lane, which the post copies.
      groundEdges: groundEdges instanceof Uint8Array ? groundEdges : Uint8Array.from(groundEdges),
      resourceGoods,
      resourceGraphics,
    },
    terrain: built.terrain,
    sim,
  };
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
