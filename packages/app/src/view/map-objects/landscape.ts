import type { TerrainEntities, TerrainMapFile } from '@open-northland/data';
import type { ElevationField, GroundWave, WorldRenderer } from '@open-northland/render';
import type { Application } from 'pixi.js';
import { loadAmbientCreatures } from '../../content/animal-gfx/index.js';
import type { ContentIr } from '../../content/ir/rows.js';
import { loadGroundWaves } from '../../content/map/ground-waves.js';
import { type LoadedMapObjects, loadMapObjects } from '../../content/object-gfx/objects.js';
import { diag } from '../../diag/index.js';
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
    // `embr` accented by elevation hillshade, shared with the ground so an object cannot disagree with
    // the ground under it.
    const loaded = pack
      ? await pack.mapObjects(app.renderer, map.objects, ir, elevation)
      : await loadMapObjects(map.objects, ir, elevation, renderer.brightnessField());
    renderer.setMapObjects(loaded.sprites);
    // Assigned only after the layer accepted the sprites: static refs against an empty layer would
    // leave every virgin node invisible until first touch.
    staticObjects = loaded;
  } catch (err) {
    diag.warn('content', `map objects unavailable, bare ground fallback: ${String(err)}`);
  }
  try {
    // The ambient swarms are original art, so a presentation pack's world goes without them.
    if (pack === null && entities !== undefined) {
      renderer.addMapObjects(await loadAmbientCreatures(entities.animals, ir, elevation));
    }
  } catch (err) {
    diag.warn('content', `ambient creatures unavailable: ${String(err)}`);
  }
  try {
    // The waves only shift the ground already drawn, so they apply under a presentation pack too.
    const loadedWaves = await loadGroundWaves(map.objects, ir, elevation);
    renderer.setGroundWaves(loadedWaves.waves);
    groundWaves = loadedWaves.byPlacement;
  } catch (err) {
    diag.warn('content', `shore waves unavailable: ${String(err)}`);
  }
  return { staticObjects, groundWaves };
}
