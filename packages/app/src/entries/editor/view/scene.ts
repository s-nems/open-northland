import type { MapScript, TerrainMapFile } from '@open-northland/data';
import {
  type ElevationField,
  makeElevationField,
  type SceneTerrain,
  type TerrainTextureSet,
  terrainMapToScene,
  type WorldRenderer,
} from '@open-northland/render';
import type { Application } from 'pixi.js';
import { loadIr } from '../../../content/ir/load.js';
import { loadMapScript, loadTerrainMap } from '../../../content/map/loader.js';
import { loadRealTerrain, MissingTerrainError } from '../../../content/map/terrain.js';
import { mapFetch } from '../../../content/map-source/index.js';
import { presentationPack } from '../../../presentation/pack.js';
import type { BootProgress } from '../../../view/boot/progress.js';
import { detailModeOf } from '../../../view/graphics/enhancements.js';
import { drawMapLandscape } from '../../../view/map-objects/landscape.js';
import { weatherParam } from '../../../view/params.js';
import { createWorldRenderer, haltOnMissingContent } from '../../../view/runtime/world-bootstrap.js';
import { readStoredSettings } from '../../../view/settings/store.js';
import { createWeatherFeed } from '../../../view/weather-feed.js';

/** The documents the view draws: the terrain, and the script for the weather areas the map starts with. */
export interface MapDocuments {
  readonly map: TerrainMapFile;
  readonly script: MapScript | null;
}

/** The map drawn into a renderer, with what the view's input reads beside it. */
export interface MapScene {
  readonly renderer: WorldRenderer;
  readonly terrainGrid: SceneTerrain;
  /** The height field the objects were lifted with and the cursor's node is read through. */
  readonly elevation: ElevationField;
}

/** The map's documents as a match loads them, an installed catalogue map's from its own store; null
 *  when the map is not there or does not parse. */
export async function loadMapDocuments(mapId: string): Promise<MapDocuments | null> {
  const files = await mapFetch(mapId);
  const [map, script] = await Promise.all([loadTerrainMap(mapId, files), loadMapScript(mapId, files)]);
  return map === null ? null : { map, script };
}

/**
 * Draw the map as a match's boot does, from the same loaders and through the presentation pack, with
 * every landscape object a static quad and no world behind it. Null when missing content halted the
 * boot with the game's notice.
 */
export async function buildMapScene(
  app: Application,
  params: URLSearchParams,
  { map, script }: MapDocuments,
  boot: BootProgress,
): Promise<MapScene | null> {
  const pack = presentationPack(params);
  await boot.begin('content');
  const ir = await loadIr();
  await boot.begin('terrain');
  let terrain: TerrainTextureSet;
  try {
    terrain = pack !== null ? await pack.terrain(app.renderer, ir) : await loadRealTerrain(ir);
  } catch (err) {
    if (!(err instanceof MissingTerrainError)) throw err;
    haltOnMissingContent(err);
    return null;
  }
  const terrainGrid = terrainMapToScene(map);
  const elevation = makeElevationField(map.elevation, map.width, map.height);
  // No sprite sheet: the view draws no settlers, buildings, animals or vehicles.
  const renderer = await createWorldRenderer(app, params, undefined);
  renderer.setTerrain(terrainGrid, terrain);
  const settings = readStoredSettings();
  renderer.setDetailMode(detailModeOf(settings.distantDetail));
  renderer.setWeatherEnabled(settings.weather);
  // The map's own weather areas, as the match lays them at load; no script runs to write more.
  createWeatherFeed(map, (field) => renderer.setWeatherField(field), weatherParam(params)).writeAll(
    script?.weather ?? [],
  );
  await boot.begin('objects');
  await drawMapLandscape(app, renderer, map, ir, elevation, pack);
  return { renderer, terrainGrid, elevation };
}
