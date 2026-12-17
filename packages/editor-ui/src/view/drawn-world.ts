import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { wallLevelHitpoints, wallStrengthScales } from '@open-northland/content/map/palisade-rows';
import {
  type ContentSet,
  HALF_CELLS_PER_CELL,
  type LoweredMapScript,
  type NodeBox,
  type TerrainEntities,
} from '@open-northland/data';
import { type EditorTerrain, IN_SET, NO_OBJECT } from '@open-northland/editor/model';
import { DEFAULT_DAY_NIGHT_MODE } from '@open-northland/lockstep';
import type { UnitId } from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';
import { tintParam, weatherParam } from '@open-northland/platform/url-params';
import type { CellBox, ElevationField, MapObjectSprite, WorldRenderer } from '@open-northland/render';
import type { WorldSnapshot } from '@open-northland/sim';
import type { SessionHost } from '@open-northland/world/session/index';
import { forEachBareNode } from '@open-northland/world-view/map-objects/footprint-clearing';
import { ambientCreatureSprites } from '@open-northland/world-view/map-objects/landscape';
import type { PresentationPack } from '@open-northland/world-view/presentation-pack';
import { standingLooks } from '@open-northland/world-view/runtime/world/sheet';
import {
  mountScriptTints,
  type ScriptTints,
  scriptLightKey,
  worldCanShowNight,
} from '@open-northland/world-view/script/tints';
import { createWeatherFeed } from '@open-northland/world-view/weather-feed';
import type { DrawnLandscape } from './landscape.js';
import type { EditorWorld } from './world/build.js';
import type { EditorWorldRequest } from './world/rebuild.js';
import { drawRoadEdits, joinRoads, type RoadJoin } from './world/road-edits.js';
import { samePlain } from './world/same-plain.js';
import {
  type DrawnUnits,
  drawUnitEdits,
  joinUnits,
  type PlacedUnits,
  type UnitJoin,
} from './world/unit-edits.js';
import { drawWallEdits, joinWalls, type WallJoin } from './world/wall-edits.js';

/** A world of the map with the script it was built from, as the view's readers take it. */
export interface ShownWorld {
  readonly world: EditorWorld;
  /** What the view draws: the world's snapshot with the units the documents edited since its build
   *  where they now stand ({@link drawUnitEdits}). */
  readonly snapshot: WorldSnapshot;
  /** The units {@link snapshot} draws by those edits rather than as the world placed them. */
  readonly edited: ReadonlySet<UnitId>;
  /** The lowered script, null for a map drawn without one. */
  readonly script: LoweredMapScript | null;
  readonly entities: TerrainEntities | null;
  /** The world's building looks. */
  readonly looks: ContentSet['buildingLooks'];
}

/**
 * The editor world on the renderer. Each world the view is given replaces the one before: the art of the
 * building looks it stands loads, the landscape objects it draws itself or builds over
 * leave the static layer and the ones it frees come back, and the map's weather areas, tints and
 * ambient swarms are laid again from its script. Until the next world is built, the units the documents
 * edit are drawn over the one shown where they now stand, and the road they lay or lift, so an edit
 * shows on the next frame.
 */
export interface DrawnWorld {
  shown(): ShownWorld;
  /** Draw `world`, built from `request` of the documents whose units were `placed`, in place of the one
   *  shown, with the units edited since. */
  show(world: EditorWorld, request: EditorWorldRequest, placed: PlacedUnits): void;
  /** The documents' units changed: the world shown draws them as they now stand. */
  unitsChanged(): void;
  /** The tints of the cells of `box` changed in the map: they light the ground at once. */
  tintsChanged(box: CellBox): void;
  /** The heights of the map changed, which the world never reads: the units and the swarms it draws
   *  stand on them anew. */
  heightsChanged(): void;
  /** The road of the nodes of `box` changed in the map: the world shown draws it as it now stands. */
  roadsChanged(box: NodeBox): void;
  /** The objects of the nodes of `box` changed in the map: the world shown draws its walls and gates
   *  there at the condition their levels now give. */
  wallsChanged(box: NodeBox): void;
  /** Calls `listener` after every later world is shown, `rebuilt` for a world built anew and not for
   *  units drawn anew over the same world; the returned function stops it. */
  listen(listener: (shown: ShownWorld, rebuilt: boolean) => void): () => void;
  /** Whether the scene light of the first world can fall to a night. */
  canShowNight(): Promise<boolean>;
  dispose(): void;
}

export interface DrawnWorldDeps {
  readonly renderer: WorldRenderer;
  readonly terrain: EditorTerrain;
  readonly elevation: ElevationField;
  readonly landscape: DrawnLandscape;
  /** Load the art of the building looks a world shows, which the sheet may not draw yet. */
  readonly showLooks: (looks: Iterable<number>) => void;
  readonly ir: ContentIr;
  readonly content: ContentSet | null;
  readonly pack: PresentationPack | null;
  readonly params: URLSearchParams;
  /** The documents' units of the scope the view draws with its seats, as they stand. */
  readonly placed: () => PlacedUnits;
}

type Light = Pick<SessionHost, 'missions' | 'landscapeEdits'>;

/** The world's light as a match's host answers it at the start: the map's tints and the script's
 *  whole-map tint writes. The tints are the map's as they stand, which the world built next starts
 *  with, so a stroke lights the ground before it is built. */
function startLight(world: EditorWorld, terrain: EditorTerrain): Light {
  return {
    missions: world.missions,
    landscapeEdits: async () => ({
      ...world.landscapeEdits,
      tints: terrain.lanes.tints,
      tintColumns: terrain.width,
    }),
  };
}

export function createDrawnWorld(
  deps: DrawnWorldDeps,
  firstWorld: EditorWorld,
  firstRequest: EditorWorldRequest,
  firstPlaced: PlacedUnits,
): DrawnWorld {
  const { renderer, terrain, elevation, landscape, ir, pack, params } = deps;
  const nodeWidth = terrain.width * HALF_CELLS_PER_CELL;
  const nodeHeight = terrain.height * HALF_CELLS_PER_CELL;
  const paintedRoads = { has: (node: number): boolean => terrain.lanes.roads[node] === IN_SET };
  const settings = readStoredSettings();
  const lightOptions = {
    pinnedTint: tintParam(params),
    dayNight: DEFAULT_DAY_NIGHT_MODE,
    dayNightShown: settings.dayNight,
  };
  const listeners = new Set<(shown: ShownWorld, rebuilt: boolean) => void>();
  let tints: ScriptTints | null = null;
  let ambient: readonly MapObjectSprite[] = [];
  /** Counts the times the swarms were laid, so what an earlier lay still loads is dropped. */
  let ambientLays = 0;
  /** The script's weather areas and the animals of its swarms as last laid, which a world of the same
   *  keeps; null before the first. */
  let laid: {
    readonly weather: NonNullable<LoweredMapScript['weather']>;
    readonly animals: TerrainEntities['animals'] | undefined;
  } | null = null;
  let disposed = false;
  /** The world shown, and its entities joined to the units it was built from. */
  let built: {
    readonly world: EditorWorld;
    readonly request: EditorWorldRequest;
    readonly join: UnitJoin;
    readonly roads: RoadJoin;
    readonly walls: WallJoin;
  };
  let current: ShownWorld;
  /** The nodes whose road the documents changed since the world shown was built. */
  const roadsTouched = new Set<number>();
  /** Counts the road edits drawn below zero, where no counter of a built world lies. */
  let roadRevision = 0;
  /** The nodes of the world's walls whose objects the documents changed since it was built. */
  const wallsTouched = new Set<number>();
  const wallScales = wallStrengthScales(ir);
  const wallNames = new Map((ir.landscapeGfx ?? []).map((gfx) => [gfx.index, gfx.editName]));
  /** The hit points the level on `node` gives the wall of `gfxIndex` standing there, as the game's map
   *  load reads it; null where the node holds another object now. */
  const wallHitpointsAt = (node: number, gfxIndex: number): number | null => {
    const { lanes, names } = terrain;
    const name = names.objects[lanes.objectType[node] ?? NO_OBJECT];
    if (name === undefined || name !== wallNames.get(gfxIndex)) return null;
    return Math.max(1, wallLevelHitpoints(lanes.objectLevel[node] ?? 0, wallScales.get(gfxIndex) ?? 1));
  };

  /** The nodes whose landscape objects the world draws itself or stands on. */
  const bareNodes = ({ world, snapshot, looks }: ShownWorld): Set<number> => {
    const bare = new Set<number>(world.pooledNodes);
    forEachBareNode(snapshot, looks, paintedRoads, nodeWidth, (hx, hy) => {
      if (hx >= 0 && hy >= 0 && hx < nodeWidth && hy < nodeHeight) bare.add(hy * nodeWidth + hx);
    });
    return bare;
  };

  /** What the script of the tints laid or being laid lights the scene by; null before any. */
  let tintsLitBy: string | null = null;
  let tintsLaid = 0;
  /** The tints follow the map's cells as they change, so a world whose script lights the scene as the
   *  one before keeps them instead of reading the whole map again. */
  const layTints = async (world: EditorWorld): Promise<void> => {
    const light = startLight(world, terrain);
    const litBy = scriptLightKey(light);
    if (litBy === tintsLitBy) return;
    tintsLitBy = litBy;
    const at = ++tintsLaid;
    // The tints laid take the new script's light, drawing again only what it changed.
    const laid = tints;
    if (laid !== null) {
      laid.relight(light);
      return;
    }
    try {
      const mounted = await mountScriptTints(light, renderer, {
        ...lightOptions,
        weatherShown: settings.weather,
        tick: world.snapshot.tick,
      });
      if (disposed || at !== tintsLaid) {
        mounted.dispose();
        return;
      }
      tints?.dispose();
      tints = mounted;
    } catch (error) {
      // The next world lays them again.
      if (at === tintsLaid) tintsLitBy = null;
      throw error;
    }
  };

  const layAmbient = async (entities: TerrainEntities | null): Promise<void> => {
    const at = ++ambientLays;
    const sprites = await ambientCreatureSprites(entities ?? undefined, ir, elevation, pack);
    if (disposed || at !== ambientLays) return;
    for (const sprite of ambient) renderer.removeMapObject(sprite);
    ambient = sprites;
    renderer.addMapObjects(sprites);
  };

  /** `snapshot` with the roads and the walls the documents changed since the build. */
  const withMapEdits = (snapshot: WorldSnapshot): WorldSnapshot => {
    const paved =
      roadsTouched.size === 0
        ? snapshot
        : drawRoadEdits(snapshot, built.roads, terrain.lanes.roads, roadsTouched, --roadRevision);
    return wallsTouched.size === 0 ? paved : drawWallEdits(paved, built.walls, wallsTouched, wallHitpointsAt);
  };

  /** The units drawn over the built world for the documents' units it was last asked of, which a road
   *  or wall stamp asks again of the same units. */
  let unitsDrawn: {
    readonly join: UnitJoin;
    readonly placed: PlacedUnits;
    readonly drawn: DrawnUnits;
  } | null = null;
  const drawnUnits = (): DrawnUnits => {
    const placed = deps.placed();
    if (unitsDrawn?.join !== built.join || unitsDrawn.placed !== placed)
      unitsDrawn = { join: built.join, placed, drawn: drawUnitEdits(built.join, placed) };
    return unitsDrawn.drawn;
  };

  /** The world built and the documents' units as they stand. */
  const withUnits = (): ShownWorld => {
    const { world, request } = built;
    const { snapshot, edited } = drawnUnits();
    return {
      world,
      snapshot: withMapEdits(snapshot),
      edited,
      script: request.script,
      entities: request.entities,
      looks: world.sandboxLooks ?? deps.content?.buildingLooks ?? [],
    };
  };

  /** Load the art of the looks the buildings of `shown` stand as: a walk per edit or world, never per
   *  frame. */
  const showLooks = (shown: ShownWorld): void => deps.showLooks(standingLooks(shown.snapshot));

  const showUnits = (): void => {
    const next = withUnits();
    if (next.snapshot === current.snapshot) return;
    current = next;
    showLooks(current);
    landscape.setBare(bareNodes(current));
    for (const listener of listeners) listener(current, false);
  };

  /** Lay the swarms of `entities` anew, which stand on the heights as they are. */
  const relayAmbient = (entities: TerrainEntities | null): void => {
    layAmbient(entities).catch((error: unknown) => {
      diag.warn('content', `ambient creatures unavailable: ${String(error)}`);
    });
  };

  const show = (world: EditorWorld, request: EditorWorldRequest, placed: PlacedUnits): void => {
    const { script, entities } = request;
    // A world drawn without its script placed none of its units.
    built = {
      world,
      request,
      join: joinUnits(world.snapshot, script === null ? { ...placed, units: [] } : placed),
      roads: joinRoads(world.snapshot, world.hexes),
      walls: joinWalls(world.snapshot, nodeWidth),
    };
    // The world is built from the documents as they stand, roads and walls and all.
    roadsTouched.clear();
    wallsTouched.clear();
    current = withUnits();
    // Each world is built anew, so its road counters and entity ids say nothing of the world drawn before.
    renderer.worldReplaced();
    showLooks(current);
    landscape.setBare(bareNodes(current));
    const weather = script?.weather ?? [];
    const animals = entities?.animals;
    // The map's own weather areas, as the match lays them at load; no script runs to write more. A
    // script that lost its last area lays none, so the areas of the world before go first.
    if (laid === null || !samePlain(laid.weather, weather)) {
      renderer.setWeatherField(null);
      createWeatherFeed(terrain, (field) => renderer.setWeatherField(field), weatherParam(params)).writeAll(
        weather,
      );
    }
    layTints(world).catch((error: unknown) => {
      diag.warn('content', `the map's tints were not laid (${String(error)})`);
    });
    if (laid === null || !samePlain(laid.animals, animals)) relayAmbient(entities);
    laid = { weather, animals };
  };

  show(firstWorld, firstRequest, firstPlaced);
  return {
    shown: () => current,
    show(world, request, placed) {
      show(world, request, placed);
      for (const listener of listeners) listener(current, true);
    },
    unitsChanged: showUnits,
    tintsChanged: (box) => tints?.cellsChanged(terrain.lanes.tints, box),
    heightsChanged() {
      // The scene of the units is kept while their snapshot is the same, its lifts with it.
      current = { ...current, snapshot: { ...current.snapshot } };
      relayAmbient(built.request.entities);
    },
    // Only the picture changes: what reads the world's units has nothing new to read.
    roadsChanged(box) {
      for (let hy = box.minHy; hy <= box.maxHy; hy++)
        for (let hx = box.minHx; hx <= box.maxHx; hx++) roadsTouched.add(hy * nodeWidth + hx);
      current = { ...current, snapshot: withMapEdits(drawnUnits().snapshot) };
    },
    // By the world's walls rather than the box's nodes, which an edit of the whole map makes millions.
    wallsChanged(box) {
      let walled = false;
      for (const node of built.walls.keys()) {
        const hx = node % nodeWidth;
        const hy = Math.floor(node / nodeWidth);
        if (hx < box.minHx || hx > box.maxHx || hy < box.minHy || hy > box.maxHy) continue;
        wallsTouched.add(node);
        walled = true;
      }
      if (walled) current = { ...current, snapshot: withMapEdits(drawnUnits().snapshot) };
    },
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
