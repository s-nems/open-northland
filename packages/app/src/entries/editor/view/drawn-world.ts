import {
  type ContentSet,
  firstByTypeId,
  HALF_CELLS_PER_CELL,
  type MapScript,
  type TerrainEntities,
} from '@open-northland/data';
import { type EditorTerrain, IN_SET } from '@open-northland/editor/model';
import { DEFAULT_DAY_NIGHT_MODE } from '@open-northland/lockstep';
import type { CellBox, ElevationField, MapObjectSprite, WorldRenderer } from '@open-northland/render';
import type { ContentIr } from '../../../content/ir/rows.js';
import { diag } from '../../../diag/index.js';
import type { PresentationPack } from '../../../presentation/pack.js';
import type { SessionHost } from '../../../session/index.js';
import { forEachBareNode } from '../../../view/map-objects/footprint-clearing.js';
import { ambientCreatureSprites } from '../../../view/map-objects/landscape.js';
import { tintParam, weatherParam } from '../../../view/params.js';
import type { WorldBodySheet } from '../../../view/runtime/world-sheet.js';
import { mountScriptTints, type ScriptTints, worldCanShowNight } from '../../../view/script/tints.js';
import { readStoredSettings } from '../../../view/settings/store.js';
import { createWeatherFeed } from '../../../view/weather-feed.js';
import type { DrawnLandscape } from './landscape.js';
import type { EditorWorld } from './world/build.js';
import type { EditorWorldRequest } from './world/rebuild.js';

/** A world of the map with the script it was built from, as the view's readers take it. */
export interface ShownWorld {
  readonly world: EditorWorld;
  /** The lowered script, null for a map drawn without one. */
  readonly script: MapScript | null;
  readonly entities: TerrainEntities | null;
  /** The world's building types. */
  readonly buildings: ContentSet['buildings'];
}

/**
 * The editor world on the renderer. Each world the view is given replaces the one before: the authored
 * building bodies are joined to its entity ids, the landscape objects it draws itself or builds over
 * leave the static layer and the ones it frees come back, and the map's weather areas, tints and
 * ambient swarms are laid again from its script.
 */
export interface DrawnWorld {
  shown(): ShownWorld;
  /** Draw `world`, built from `request`, in place of the one shown. */
  show(world: EditorWorld, request: EditorWorldRequest): void;
  /** The tints of the cells of `box` changed in the map: they light the ground at once. */
  tintsChanged(box: CellBox): void;
  /** Calls `listener` after every later world is shown; the returned function stops it. */
  listen(listener: (shown: ShownWorld) => void): () => void;
  /** Whether the scene light of the first world can fall to a night. */
  canShowNight(): Promise<boolean>;
  dispose(): void;
}

export interface DrawnWorldDeps {
  readonly renderer: WorldRenderer;
  readonly terrain: EditorTerrain;
  readonly elevation: ElevationField;
  readonly landscape: DrawnLandscape;
  readonly bodies: WorldBodySheet;
  readonly ir: ContentIr;
  readonly content: ContentSet | null;
  readonly pack: PresentationPack | null;
  readonly params: URLSearchParams;
}

type Light = Pick<SessionHost, 'missions' | 'landscapeEdits' | 'mapEscalation'>;

/** The world's light as a match's host answers it at the start: the map's tints and the script's
 *  whole-map tint writes, with no siege to bring an attack night. The tints are the map's as they
 *  stand, which the world built next starts with, so a stroke lights the ground before it is built. */
function startLight(world: EditorWorld, terrain: EditorTerrain): Light {
  return {
    missions: world.missions,
    landscapeEdits: async () => ({
      ...world.landscapeEdits,
      tints: terrain.lanes.tints,
      tintColumns: terrain.width,
    }),
    mapEscalation: () => null,
  };
}

export function createDrawnWorld(
  deps: DrawnWorldDeps,
  firstWorld: EditorWorld,
  firstRequest: EditorWorldRequest,
): DrawnWorld {
  const { renderer, terrain, elevation, landscape, ir, pack, params } = deps;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  const paintedRoads = { has: (node: number): boolean => terrain.lanes.roads[node] === IN_SET };
  const settings = readStoredSettings();
  const lightOptions = {
    pinnedIndex: tintParam(params),
    dayNight: DEFAULT_DAY_NIGHT_MODE,
    dayNightShown: settings.dayNight,
  };
  const listeners = new Set<(shown: ShownWorld) => void>();
  let tints: ScriptTints | null = null;
  let ambient: readonly MapObjectSprite[] = [];
  /** Counts the worlds shown, so what an earlier one still loads is dropped. */
  let generation = 0;
  let disposed = false;
  let current: ShownWorld;

  /** The nodes whose landscape objects the world draws itself or stands on. */
  const bareNodes = ({ world, buildings }: ShownWorld): Set<number> => {
    const bare = new Set<number>(world.pooledNodes);
    forEachBareNode(world.snapshot, firstByTypeId(buildings), paintedRoads, nodeWidth, (hx, hy) => {
      if (hx >= 0 && hy >= 0 && hx < nodeWidth && hy < nodeHeight) bare.add(hy * nodeWidth + hx);
    });
    return bare;
  };

  const layTints = async (world: EditorWorld, at: number): Promise<void> => {
    const mounted = await mountScriptTints(startLight(world, terrain), renderer, {
      ...lightOptions,
      weatherShown: settings.weather,
      tick: world.snapshot.tick,
    });
    if (disposed || at !== generation) {
      mounted.dispose();
      return;
    }
    tints?.dispose();
    tints = mounted;
  };

  const layAmbient = async (entities: TerrainEntities | null, at: number): Promise<void> => {
    const sprites = await ambientCreatureSprites(entities ?? undefined, ir, elevation, pack);
    if (disposed || at !== generation) return;
    for (const sprite of ambient) renderer.removeMapObject(sprite);
    ambient = sprites;
    renderer.addMapObjects(sprites);
  };

  const show = (world: EditorWorld, { script, entities }: EditorWorldRequest): void => {
    generation++;
    const at = generation;
    current = {
      world,
      script,
      entities,
      buildings: world.sandboxBuildings ?? deps.content?.buildings ?? [],
    };
    // Each world is built anew, so its road counters say nothing of the world drawn before.
    renderer.worldReplaced();
    deps.bodies.bind(entities ?? undefined, world.snapshot);
    landscape.setBare(bareNodes(current));
    // The map's own weather areas, as the match lays them at load; no script runs to write more. A
    // script that lost its last area lays none, so the areas of the world before go first.
    renderer.setWeatherField(null);
    createWeatherFeed(terrain, (field) => renderer.setWeatherField(field), weatherParam(params)).writeAll(
      script?.weather ?? [],
    );
    layTints(world, at).catch((error: unknown) => {
      diag.warn('content', `the map's tints were not laid (${String(error)})`);
    });
    layAmbient(entities, at).catch((error: unknown) => {
      diag.warn('content', `ambient creatures unavailable: ${String(error)}`);
    });
  };

  current = { world: firstWorld, script: null, entities: null, buildings: [] };
  show(firstWorld, firstRequest);
  return {
    shown: () => current,
    show(world, request) {
      show(world, request);
      for (const listener of listeners) listener(current);
    },
    tintsChanged: (box) => tints?.cellsChanged(terrain.lanes.tints, box),
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // The world never runs its script, so only the tint it starts with can bring a night.
    canShowNight: () =>
      worldCanShowNight({ ...startLight(firstWorld, terrain), missions: undefined }, lightOptions),
    dispose() {
      disposed = true;
      tints?.dispose();
    },
  };
}
