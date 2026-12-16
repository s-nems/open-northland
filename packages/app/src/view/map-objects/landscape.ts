import { loadAmbientCreatures } from '@open-northland/content/animal-gfx/index';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { loadGroundWaves } from '@open-northland/content/map/ground-waves';
import {
  type LandscapeLoader,
  type LoadedMapObjects,
  landscapeOf,
  type MapObjectLoader,
  type MapObjectsData,
  mapObjectLoader,
  mapObjectLoaders,
} from '@open-northland/content/object-gfx/objects';
import type { TerrainEntities, TerrainMapFile } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import type { ElevationField, GroundWave, MapObjectSprite, WorldRenderer } from '@open-northland/render';
import type { Application } from 'pixi.js';
import type { PresentationPack } from '../../presentation/pack.js';

/** The map's landscape as the renderer took it. */
export interface DrawnLandscape {
  /** Undefined when the objects did not load. */
  readonly staticObjects: LoadedMapObjects | undefined;
  /** The shore waves by placement ordinal, the key a script's landscape removal names them by. */
  readonly groundWaves: ReadonlyMap<number, GroundWave>;
}

const NO_LANDSCAPE: DrawnLandscape = { staticObjects: undefined, groundWaves: new Map() };

/**
 * The loader of a map's landscape objects: the presentation pack's, else the original art graded by
 * `embr` accented by elevation hillshade, shared with the ground so an object cannot disagree with the
 * ground under it. The original art's loader keeps each object type it resolved for the lists after.
 */
export function landscapeObjectLoader(
  app: Application,
  renderer: WorldRenderer,
  ir: ContentIr,
  elevation: ElevationField,
  pack: PresentationPack | null,
): MapObjectLoader {
  if (pack !== null) return (objects) => pack.mapObjects(app.renderer, objects, ir, elevation);
  return mapObjectLoader(ir, elevation, renderer.brightnessField());
}

/** {@link landscapeObjectLoader} into entries: the original art's plain decor as rows the renderer keeps
 *  as numbers, a presentation pack's objects as its sprites. */
export function landscapeEntryLoader(
  app: Application,
  renderer: WorldRenderer,
  ir: ContentIr,
  elevation: ElevationField,
  pack: PresentationPack | null,
): LandscapeLoader {
  if (pack === null) return mapObjectLoaders(ir, elevation, renderer.brightnessField()).landscape;
  return async (objects) =>
    landscapeOf(await pack.mapObjects(app.renderer, objects, ir, elevation), objects.placements.length / 3);
}

/** The ambient swarms of a map's authored `entities`. They are original art, so a presentation pack's
 *  world goes without them. */
export async function ambientCreatureSprites(
  entities: TerrainEntities | undefined,
  ir: ContentIr,
  elevation: ElevationField,
  pack: PresentationPack | null,
): Promise<readonly MapObjectSprite[]> {
  if (pack !== null || entities === undefined) return [];
  return loadAmbientCreatures(entities.animals, ir, elevation);
}

/** Hand the renderer the map's shore waves, which only shift the ground already drawn, so they apply
 *  under a presentation pack too; they come back by placement ordinal. */
async function drawGroundWaves(
  renderer: WorldRenderer,
  objects: MapObjectsData,
  ir: ContentIr,
  elevation: ElevationField,
): Promise<ReadonlyMap<number, GroundWave>> {
  const loaded = await loadGroundWaves(objects, ir, elevation);
  renderer.setGroundWaves(loaded.waves);
  return loaded.byPlacement;
}

/**
 * Hand the renderer the map's landscape objects, the ambient swarms of its authored `entities` and its
 * shore waves, after its terrain. A partial `content/`, such as a missing atlas PNG, degrades to bare
 * ground, and each of the three degrades on its own: losing the swarms or the waves must not cost the
 * map its objects.
 */
export async function drawMapLandscape(
  app: Application,
  renderer: WorldRenderer,
  map: Pick<TerrainMapFile, 'objects'> | null,
  entities: TerrainEntities | undefined,
  ir: ContentIr | null,
  elevation: ElevationField,
  pack: PresentationPack | null,
): Promise<DrawnLandscape> {
  if (map === null || ir === null) return NO_LANDSCAPE;
  let staticObjects: LoadedMapObjects | undefined;
  let groundWaves: ReadonlyMap<number, GroundWave> = new Map();
  try {
    const loaded = await landscapeObjectLoader(app, renderer, ir, elevation, pack)(map.objects);
    renderer.setMapObjects(loaded.sprites);
    // Assigned only after the layer accepted the sprites: static refs against an empty layer would
    // leave every virgin node invisible until first touch.
    staticObjects = loaded;
  } catch (err) {
    diag.warn('content', `map objects unavailable, bare ground fallback: ${String(err)}`);
  }
  try {
    renderer.addMapObjects(await ambientCreatureSprites(entities, ir, elevation, pack));
  } catch (err) {
    diag.warn('content', `ambient creatures unavailable: ${String(err)}`);
  }
  try {
    groundWaves = await drawGroundWaves(renderer, map.objects, ir, elevation);
  } catch (err) {
    diag.warn('content', `shore waves unavailable: ${String(err)}`);
  }
  return { staticObjects, groundWaves };
}
