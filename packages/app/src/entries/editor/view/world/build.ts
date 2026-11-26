import {
  type ContentSet,
  type MapScript,
  mapLobbySlots,
  type TerrainEntities,
  type TerrainMapFile,
} from '@open-northland/data';
import { OBSERVER_SEAT } from '@open-northland/lockstep';
import type { LandscapeEditView, MissionScript, NodeFactsAnswer, WorldSnapshot } from '@open-northland/sim';
import type { ContentIr } from '../../../../content/ir/rows.js';
import { mapSession } from '../../../../game/match/session-url.js';
import { num } from '../../../../game/snapshot/index.js';
import { buildMapWorldFromInputs, type MapWorldPlacements } from '../../../map/world-inputs.js';

/** What the editor's world is built from: plain structured-cloneable data, posted to its worker. */
export interface EditorWorldInputs {
  readonly map: TerrainMapFile;
  readonly script: MapScript | null;
  /** The map's authored units. */
  readonly entities: TerrainEntities | null;
  readonly ir: ContentIr;
  /** Null builds on the sandbox catalog. */
  readonly content: ContentSet | null;
}

/** The editor's world as the view draws it. */
export interface EditorWorld extends MapWorldPlacements {
  /** The world's entities but the ones the static layer draws, without the events of its build. */
  readonly snapshot: WorldSnapshot;
  /** The world's building types when it built on the sandbox catalog; null on the content the view
   *  sent, whose building types the view holds already. */
  readonly sandboxBuildings: ContentSet['buildings'] | null;
  /** The script the world loaded and the map's tints, which light the scene as a match's start does. */
  readonly missions: MissionScript | undefined;
  readonly landscapeEdits: LandscapeEditView;
  /** What every node allows and what takes it, which the hex layers and the hex line read. */
  readonly hexes: NodeFactsAnswer;
  /** The good each resource node the static layer draws yields, by entity id: the snapshot leaves them
   *  out, and {@link hexes} names them. */
  readonly resourceGoods: ReadonlyMap<number, number>;
}

/** Editor design value: the seed of every editor world, so a map's world builds the same each time. */
export const EDITOR_WORLD_SEED = 1;

/**
 * The world a match on the map stands in when it starts, watched by an observer with seed
 * {@link EDITOR_WORLD_SEED} and the script off, built by the match's own builder: every entity has a
 * match's id and position, so the looks the renderer picks by id are the match's. The resource nodes
 * and bushes the static layer draws until they are worked leave the snapshot.
 */
export function buildEditorWorld(inputs: EditorWorldInputs): EditorWorld {
  const { map, script, ir, content } = inputs;
  const params = new URLSearchParams({ player: OBSERVER_SEAT, seed: String(EDITOR_WORLD_SEED) });
  const session = mapSession(params, script === null ? [] : mapLobbySlots(script));
  const { sim, extras } = buildMapWorldFromInputs({
    map,
    ir,
    script,
    entities: inputs.entities,
    content,
    session,
    missions: false,
    save: null,
  });
  const { tick, entities } = sim.snapshot();
  const statics = new Set<number>(extras.harvestablePlacements.map(([entity]) => entity));
  const hexes = sim.nodeFacts();
  if (hexes === null) throw new Error('the editor world is built on a map, so it has nodes');
  const resourceGoods = new Map<number, number>();
  for (const entity of entities) {
    const good = statics.has(entity.id)
      ? num((entity.components.Resource as { goodType?: unknown })?.goodType)
      : undefined;
    if (good !== undefined) resourceGoods.set(entity.id, good);
  }
  return {
    snapshot: { tick, entities: entities.filter((entity) => !statics.has(entity.id)), events: [] },
    ...extras,
    sandboxBuildings: content === null ? sim.content.buildings : null,
    missions: sim.missions,
    landscapeEdits: sim.landscapeEdits(),
    hexes,
    resourceGoods,
  };
}
