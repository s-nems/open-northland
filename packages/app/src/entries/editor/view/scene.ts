import type { ContentSet, TerrainMapFile } from '@open-northland/data';
import type { DecodedTerrain, LoweredScript, ScriptDocument } from '@open-northland/data/map-format';
import { DEFAULT_DAY_NIGHT_MODE } from '@open-northland/lockstep';
import {
  type ElevationField,
  type SceneTerrain,
  type TerrainTextureSet,
  terrainMapToScene,
  type WorldRenderer,
} from '@open-northland/render';
import type { NodeFactsAnswer, WorldSnapshot } from '@open-northland/sim';
import type { Application } from 'pixi.js';
import { loadGuiStrings, uiStringLookup } from '../../../content/gui/gfx.js';
import { loadIr } from '../../../content/ir/load.js';
import {
  groundMaterials,
  loadScriptDocument,
  loadTerrainMap,
  lowerMapScript,
  lowerMapTerrain,
  MapScriptUnreadable,
} from '../../../content/map/loader.js';
import { loadRealTerrain, MissingTerrainError } from '../../../content/map/terrain.js';
import { mapFetch } from '../../../content/map-source/index.js';
import type { LoadedMapObjects } from '../../../content/object-gfx/objects.js';
import { diag } from '../../../diag/index.js';
import { playerColour } from '../../../game/map/roster.js';
import { sandboxContent, sandboxGoods } from '../../../game/sandbox/index.js';
import { worldTribes } from '../../../game/world-tribes.js';
import { localeParam } from '../../../i18n/index.js';
import { presentationPack } from '../../../presentation/pack.js';
import type { SessionHost } from '../../../session/index.js';
import { teamSwatch } from '../../../view/accessibility/team-colour.js';
import type { BootProgress } from '../../../view/boot/progress.js';
import { detailModeOf } from '../../../view/graphics/enhancements.js';
import { drawMapLandscape } from '../../../view/map-objects/landscape.js';
import { bindStaticLayer } from '../../../view/map-objects/static-layer.js';
import { tintParam, weatherParam } from '../../../view/params.js';
import { nodeBounds } from '../../../view/picking.js';
import {
  CONTENT_HALTED,
  createWorldRenderer,
  haltOnMissingContent,
  loadLocalizedRealContentOrHalt,
} from '../../../view/runtime/world-bootstrap.js';
import { loadWorldSpriteSheet, withAuthoredBuildingBodies } from '../../../view/runtime/world-sheet.js';
import { mountScriptTints, type ScriptTints, worldCanShowNight } from '../../../view/script/tints.js';
import { readStoredSettings } from '../../../view/settings/store.js';
import { createWeatherFeed } from '../../../view/weather-feed.js';
import type { HexNamesDeps } from './hex-names.js';
import { EDITOR_WORLD_SEED, type EditorWorld } from './world/build.js';
import { buildEditorWorldOffThread } from './world/index.js';

/** The documents the view draws: the terrain, and the script for the map's seats, units and weather
 *  areas. */
export interface MapDocuments {
  readonly terrain: DecodedTerrain;
  readonly script: ScriptDocument | null;
}

/** The map drawn into a renderer, with what the view's input reads beside it. */
export interface MapScene {
  readonly renderer: WorldRenderer;
  readonly terrainGrid: SceneTerrain;
  /** The renderer's height field, which lifted the objects and reads the cursor's node, and which a
   *  terrain edit raises. */
  readonly elevation: ElevationField;
  /** The authored units, as the editor's world placed them. */
  readonly world: WorldSnapshot;
  /** The map's tints on the ground and the scene light they give, held until the view ends. */
  readonly tints: ScriptTints;
  /** Whether the scene light can fall to a night, whose programs then link behind the loading card. */
  readonly canShowNight: () => Promise<boolean>;
  /** The ground's pages, which the view's own pictures of the ground read their colours from. */
  readonly textures: TerrainTextureSet;
  /** The editor world's facts of every node. */
  readonly hexes: NodeFactsAnswer;
  /** What the hex line names things and the ground by, but its words. */
  readonly hexNaming: Omit<HexNamesDeps, 'words'>;
  /** An owner's pennant colour: its lobby colour as the team colour setting shows it. */
  readonly ownerColour: (player: number) => number;
}

/** Null for a script that was not read: the loader has warned of one the game cannot read, and a
 *  failed fetch is warned of here. The map then draws without its script. */
function withoutScript(err: unknown): null {
  if (!(err instanceof MapScriptUnreadable))
    diag.warn('content', `the map's script was not loaded (${String(err)})`);
  return null;
}

/** The map's documents as a match loads them, an installed catalogue map's from its own store; null
 *  when the map is not there or does not parse. */
export async function loadMapDocuments(mapId: string): Promise<MapDocuments | null> {
  const files = await mapFetch(mapId);
  const [terrain, script] = await Promise.all([
    loadTerrainMap(mapId, files),
    loadScriptDocument(mapId, files).catch(withoutScript),
  ]);
  return terrain === null ? null : { terrain, script };
}

/**
 * Draw the map as a match's boot does, from the same loaders and through the presentation pack: the
 * ground with the map's tints, every landscape object a static quad, and the units of the editor's
 * world, which its worker builds while the art loads. Null when missing or stale content halted the
 * boot with the game's notice.
 */
export async function buildMapScene(
  app: Application,
  params: URLSearchParams,
  { terrain: decoded, script: document }: MapDocuments,
  boot: BootProgress,
): Promise<MapScene | null> {
  const pack = presentationPack(params);
  await boot.begin('content');
  const [ir, realContent] = await Promise.all([loadIr(), loadLocalizedRealContentOrHalt(params)]);
  if (realContent === CONTENT_HALTED) return null;
  if (ir === null) {
    haltOnMissingContent(new Error('the editor world needs content/ir.json'));
    return null;
  }
  const content = realContent?.content ?? null;
  const map = lowerMapTerrain(decoded, ir);
  let lowered: LoweredScript | null = null;
  try {
    lowered = document === null ? null : lowerMapScript(document, ir);
  } catch (err) {
    if (!(err instanceof MapScriptUnreadable)) throw err;
  }
  const script = lowered?.script ?? null;
  const entities = lowered?.entities;
  const build = buildEditorWorldOffThread({ map, script, entities: entities ?? null, ir, content });
  try {
    await boot.begin('sprites');
    const goods = content?.goods ?? sandboxGoods();
    const tribes = worldTribes(script === null ? null : { players: script.players }, entities, ir);
    const sheet = await loadWorldSpriteSheet(pack, ir, goods, params, tribes);
    await boot.begin('terrain');
    let terrain: TerrainTextureSet;
    try {
      terrain = pack !== null ? await pack.terrain(app.renderer, ir) : await loadRealTerrain(ir);
    } catch (err) {
      if (!(err instanceof MissingTerrainError)) throw err;
      haltOnMissingContent(err);
      return null;
    }
    await boot.begin('world');
    const [world, strings] = await Promise.all([build.world, loadGuiStrings(localeParam(params))]);
    const renderer = await createWorldRenderer(
      app,
      params,
      withAuthoredBuildingBodies(sheet, pack, map, entities, ir, world.snapshot),
      (player) => playerColour(script, player),
    );
    const terrainGrid = terrainMapToScene(map);
    renderer.setTerrain(terrainGrid, terrain);
    const elevation = renderer.elevationField();
    const settings = readStoredSettings();
    renderer.setDetailMode(detailModeOf(settings.distantDetail));
    renderer.setWeatherEnabled(settings.weather);
    renderer.setWeatherSeed(EDITOR_WORLD_SEED);
    // The map's own weather areas, as the match lays them at load; no script runs to write more.
    createWeatherFeed(map, (field) => renderer.setWeatherField(field), weatherParam(params)).writeAll(
      script?.weather ?? [],
    );
    const light = startLight(world);
    const lightOptions = {
      pinnedIndex: tintParam(params),
      dayNight: DEFAULT_DAY_NIGHT_MODE,
      dayNightShown: settings.dayNight,
    };
    const tints = await mountScriptTints(light, renderer, {
      ...lightOptions,
      weatherShown: settings.weather,
      tick: world.snapshot.tick,
    });
    await boot.begin('objects');
    const { staticObjects } = await drawMapLandscape(app, renderer, map, entities, ir, elevation, pack);
    if (staticObjects !== undefined) {
      const buildings = world.sandboxBuildings ?? content?.buildings ?? [];
      bindWorldToStaticLayer(renderer, staticObjects, world, buildings, map);
    }
    const materials = groundMaterials(ir);
    return {
      renderer,
      terrainGrid,
      elevation,
      world: world.snapshot,
      tints,
      textures: terrain,
      hexes: world.hexes,
      hexNaming: {
        world: world.snapshot,
        resourceGoods: world.resourceGoods,
        content: content ?? sandboxContent(),
        uiString: uiStringLookup(strings),
        script,
        ground:
          materials === null
            ? null
            : { patterns: { ...map.ground, width: map.width, height: map.height }, materials },
      },
      ownerColour: (player) => teamSwatch(playerColour(script, player)),
      // The world never runs its script, so only the tint it starts with can bring a night.
      canShowNight: () => worldCanShowNight({ ...light, missions: undefined }, lightOptions),
    };
  } finally {
    // The worker has ended already once it posted the world.
    build.dispose();
  }
}

/** The world's light as a match's host answers it at the start: the map's tints and the script's
 *  whole-map tint writes, with no siege to bring an attack night. */
function startLight(world: EditorWorld): Pick<SessionHost, 'missions' | 'landscapeEdits' | 'mapEscalation'> {
  return {
    missions: world.missions,
    landscapeEdits: async () => world.landscapeEdits,
    mapEscalation: () => null,
  };
}

/**
 * The static layer as a match binds it at the start: the resource nodes and bushes stay its quads until
 * worked, the world's fields, chests, goods and walls draw as its entities, and the scenery under its
 * buildings and walls leaves. The world never steps, so the
 * binding has no later change to hear.
 */
function bindWorldToStaticLayer(
  renderer: WorldRenderer,
  staticObjects: LoadedMapObjects,
  world: EditorWorld,
  buildings: ContentSet['buildings'],
  map: TerrainMapFile,
): void {
  bindStaticLayer(
    renderer,
    { placements: map.objects.placements, byPlacement: staticObjects.byPlacement, roads: map.roads },
    {
      kind: 'fresh',
      placementByEntity: world.harvestablePlacements,
      pooledPlacements: world.pooledPlacements,
    },
    { buildings },
    () => world.snapshot,
    nodeBounds(map).width,
    renderer.fogSight,
  );
}
