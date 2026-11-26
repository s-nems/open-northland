import { type ContentSet, HALF_CELLS_PER_CELL } from '@open-northland/data';
import {
  type Asset,
  type AssetId,
  assetRefusals,
  groundView,
  type LoweredScript,
  MAP_DOCUMENT_SUFFIXES,
  MAP_DOCUMENTS,
  type MapAssetFile,
  type MapContentNames,
  type MapDocuments,
  type MapFileSuffix,
  type MapFiles,
  placedTextDocument,
  SUB_MAP_DOCUMENTS,
  type SubMapId,
  subMapDocumentSuffix,
  validateMap,
} from '@open-northland/data/map-format';
import { type MapModel, NO_OBJECT } from '@open-northland/editor/model';
import { type GroundRules, groundRules } from '@open-northland/editor/terrain';
import type { ElevationField, TerrainTextureSet, WorldRenderer } from '@open-northland/render';
import type { Application } from 'pixi.js';
import { loadGuiStrings, type UiString, uiStringLookup } from '../../../content/gui/gfx.js';
import { landscapeRecordsByName } from '../../../content/ir/joins.js';
import type { ContentIr } from '../../../content/ir/rows.js';
import { loadGroundWaves } from '../../../content/map/ground-waves.js';
import {
  groundMaterials,
  lowerMapScript,
  MapScriptUnreadable,
  mapGroundTable,
} from '../../../content/map/loader.js';
import { loadRealTerrain, MissingTerrainError } from '../../../content/map/terrain.js';
import { assetFileSuffix } from '../../../content/map-source/files.js';
import { mapFetch, mapFilePath } from '../../../content/map-source/index.js';
import { readBodyCapped } from '../../../content/net.js';
import { walkFootprintReach } from '../../../content/object-gfx/objects.js';
import { diag } from '../../../diag/index.js';
import { playerColour } from '../../../game/map/roster.js';
import { sandboxContent, sandboxGoods } from '../../../game/sandbox/index.js';
import { worldTribes } from '../../../game/world-tribes.js';
import { localeParam } from '../../../i18n/index.js';
import { presentationPack } from '../../../presentation/pack.js';
import { teamSwatch } from '../../../view/accessibility/team-colour.js';
import type { BootProgress } from '../../../view/boot/progress.js';
import { detailModeOf } from '../../../view/graphics/enhancements.js';
import { landscapeObjectLoader } from '../../../view/map-objects/landscape.js';
import {
  CONTENT_HALTED,
  createWorldRenderer,
  haltOnMissingContent,
  loadLocalizedRealContentOrHalt,
} from '../../../view/runtime/world-bootstrap.js';
import { loadWorldSpriteSheet, worldBodySheet } from '../../../view/runtime/world-sheet.js';
import { readStoredSettings } from '../../../view/settings/store.js';
import { createDrawnWorld, type DrawnWorld, type ShownWorld } from './drawn-world.js';
import { createGroundScene, type GroundScene } from './ground.js';
import { type GroundArt, groundArt } from './ground-art.js';
import { type GroundColours, loadGroundColours } from './ground-colours.js';
import { type GroundSwatch, loadGroundSwatches } from './ground-swatches.js';
import type { HexNamesDeps } from './hex-names.js';
import { createDrawnLandscape, type DrawnLandscape } from './landscape.js';
import { createDrawnWaves, type DrawnWaves } from './waves.js';
import { EDITOR_WORLD_SEED, type EditorWorld } from './world/build.js';
import { createEditorWorldHost, type EditorWorldHost } from './world/index.js';
import type { EditorWorldRequest } from './world/rebuild.js';
import { createTerrainOutbox } from './world/terrain-post.js';

/** The map drawn into a renderer from its model, with what the view's input and the bridge read. */
export interface MapScene {
  readonly renderer: WorldRenderer;
  /** The scene lanes the renderer draws, which follow the model. */
  readonly ground: GroundScene;
  /** The renderer's height field, which lifts the objects and reads the cursor's node, and which a
   *  terrain edit raises. */
  readonly elevation: ElevationField;
  readonly landscape: DrawnLandscape;
  /** The shore waves, which follow the heights. */
  readonly waves: DrawnWaves;
  /** The editor world on the renderer, and the worker that builds it again. */
  readonly world: DrawnWorld;
  readonly worldHost: EditorWorldHost;
  /** The ground's colours from the map's own pages; null under a presentation pack's ground. */
  readonly colours: GroundColours | null;
  /** The rules the ground tools bake by, and the colour of each ground they paint, none under a
   *  presentation pack's ground. */
  readonly groundRules: GroundRules;
  readonly groundSwatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  /** The pages the ground is drawn from; null under a presentation pack's ground. */
  readonly groundArt: GroundArt | null;
  /** What the hex line names the things of a world and the ground by, but its words. */
  readonly hexNaming: (shown: ShownWorld) => Omit<HexNamesDeps, 'words' | 'graphicLabel'>;
  readonly content: ContentSet;
  readonly uiString: UiString;
  /** An owner's pennant colour: its lobby colour as the team colour setting shows it. */
  readonly ownerColour: (player: number) => number;
}

/** A map's documents as its store serves them with the files of the assets it lists by id, or null
 *  with the files of its documents the store lacks, by name; none when the map is not there at all or
 *  its documents are there but are not a map's. */
export type MapLoad =
  | { readonly map: MapDocuments; readonly assets: ReadonlyMap<AssetId, MapAssetFile> }
  | { readonly map: null; readonly missing: readonly string[] };

/**
 * Map `mapId` as its store serves it, an installed map's from its own store: the documents of the
 * map and of every sub-map it lists that pass the format's shape stage, so a map the game refuses to
 * play still opens, and the files of the assets its meta document lists. The format's reader bounds
 * every size the documents name, so a hostile file is refused and never allocated by.
 */
export async function loadMapDocuments(mapId: string, content: MapContentNames): Promise<MapLoad> {
  const fetchFile = await mapFetch(mapId);
  const absent: string[] = [];
  const text = async (suffix: MapFileSuffix): Promise<string | undefined> => {
    const response = await fetchFile(mapFilePath(mapId, suffix));
    if (response.ok) return response.text();
    absent.push(`${mapId}${suffix}`);
    return undefined;
  };
  const documents = Object.fromEntries(
    await Promise.all(
      MAP_DOCUMENTS.map(async (kind) => [kind, await text(MAP_DOCUMENT_SUFFIXES[kind])] as const),
    ),
  );
  // The model holds every sub-map the meta lists, which the validator requires of a whole copy.
  const subMaps = new Map(
    await Promise.all(
      listedSubMaps(mapId, documents.meta).map(
        async (subMap) =>
          [
            subMap,
            Object.fromEntries(
              await Promise.all(
                SUB_MAP_DOCUMENTS.map(
                  async (kind) => [kind, await text(subMapDocumentSuffix(subMap, kind))] as const,
                ),
              ),
            ),
          ] as const,
      ),
    ),
  );
  const files: MapFiles = { copy: 'whole', documents, subMaps, assets: null };
  const read = validateMap(files, content);
  if (read.map === null) {
    // Without its meta document the map is not there; its other files are not worth naming then.
    const missing = documents.meta === undefined ? [] : absent.sort();
    diag.warn('content', `map ${mapId} does not open`, { stage: read.ok ? null : read.stage, missing });
    return { map: null, missing };
  }
  const assets = await Promise.all(
    read.map.meta.assets.map(async (asset) => {
      const file = await storedAsset(mapId, asset, fetchFile);
      return file === null ? null : ([asset.id, file] as const);
    }),
  );
  return { map: read.map, assets: new Map(assets.filter((entry) => entry !== null)) };
}

/**
 * The stored file of `asset`, read by its id and never by a path the documents spell, or null when the
 * store lacks it, cannot read it, or holds other bytes than the meta document lists: the map opens and
 * the file shows as missing. Its declared length caps what is read.
 */
async function storedAsset(
  mapId: string,
  asset: Asset,
  fetchFile: (path: string) => Promise<Response>,
): Promise<MapAssetFile | null> {
  const missing = (why: string): null => {
    diag.warn('content', `map ${mapId} opens without its file ${asset.id} (${why})`);
    return null;
  };
  try {
    const response = await fetchFile(mapFilePath(mapId, assetFileSuffix(asset)));
    if (!response.ok) return missing(`HTTP ${response.status}`);
    const bytes = await readBodyCapped(response, asset.bytes);
    if (bytes === null) return missing(`more than ${asset.bytes} bytes`);
    const file: MapAssetFile = { type: asset.type, bytes };
    const [refused] = assetRefusals([asset], new Map([[asset.id, file]])).listed;
    return refused === undefined ? file : missing(refused.reason);
  } catch (error) {
    return missing(String(error));
  }
}

/** The rules the ground tools bake by, from the content's pattern rows. */
export function groundRulesOf(ir: ContentIr): GroundRules {
  const view = groundView({
    gfxPatterns: ir.gfxPatterns ?? [],
    gfxPatternPointTypes: ir.gfxPatternPointTypes ?? [],
    trianglePatternTypes: ir.trianglePatternTypes ?? [],
  });
  return groundRules(view, ir.gfxPatternTransitions ?? []);
}

/** The sub-maps the meta document `text` of map `mapId` lists; none for one that does not read as
 *  that map's meta, which the validator then refuses. */
function listedSubMaps(mapId: string, text: string | undefined): readonly SubMapId[] {
  if (text === undefined) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return [];
  }
  const read = placedTextDocument('meta', raw, mapId);
  return read.ok ? read.document.subMaps.map((subMap) => subMap.id) : [];
}

/** The script as the world build reads it, null for one the content cannot lower: the loader has
 *  warned, and the map draws without its script. */
function loweredScript(model: MapModel, ir: ContentIr): LoweredScript | null {
  try {
    return lowerMapScript(model.main.script, ir, { strings: model.main.strings, meta: model.meta });
  } catch (err) {
    if (!(err instanceof MapScriptUnreadable)) throw err;
    return null;
  }
}

/** The world of the model's documents as they stand, built off the main thread; `onLater` takes every
 *  world after the first. */
function startWorld(
  model: MapModel,
  ir: ContentIr,
  content: ContentSet | null,
  onLater: (world: EditorWorld, request: EditorWorldRequest) => void,
): {
  readonly host: EditorWorldHost;
  readonly first: Promise<{ world: EditorWorld; request: EditorWorldRequest }>;
} {
  const terrain = createTerrainOutbox(model);
  let settled = false;
  let resolve: (first: { world: EditorWorld; request: EditorWorldRequest }) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const first = new Promise<{ world: EditorWorld; request: EditorWorldRequest }>((onWorld, onError) => {
    resolve = onWorld;
    reject = onError;
  });
  // A boot that halts before it awaits the world must not report the world's failure as unhandled.
  first.catch(() => undefined);
  const host = createEditorWorldHost({
    ir,
    content,
    read() {
      const lowered = loweredScript(model, ir);
      return {
        terrain: terrain.take(),
        script: lowered?.script ?? null,
        entities: lowered?.entities ?? null,
      };
    },
    onWorld(world, request) {
      if (settled) onLater(world, request);
      else resolve({ world, request });
      settled = true;
    },
    onFailure(error) {
      // The documents as they stand build no world: the view keeps the one it draws.
      if (settled) diag.warn('content', `the editor world was not built (${error.message})`);
      else reject(error);
      settled = true;
    },
  });
  host.request();
  return {
    host: {
      ...host,
      dispose() {
        terrain.dispose();
        host.dispose();
      },
    },
    first,
  };
}

/**
 * Draw the model's main map as a match's boot draws it, through the same loaders and the presentation
 * pack: the ground with the map's tints, every landscape object a static quad, and the units of the
 * editor's world, which its worker builds while the art loads. Null when missing or stale content
 * halted the boot with the game's notice.
 */
export async function buildMapScene(
  app: Application,
  params: URLSearchParams,
  model: MapModel,
  ir: ContentIr,
  boot: BootProgress,
): Promise<MapScene | null> {
  const pack = presentationPack(params);
  await boot.begin('content');
  const realContent = await loadLocalizedRealContentOrHalt(params);
  if (realContent === CONTENT_HALTED) return null;
  const content = realContent?.content ?? null;
  const terrain = model.main.terrain;
  let drawn: DrawnWorld | null = null;
  const { host, first } = startWorld(model, ir, content, (world, request) => drawn?.show(world, request));
  let built = false;
  try {
    await boot.begin('sprites');
    const opened = loweredScript(model, ir);
    const goods = content?.goods ?? sandboxGoods();
    const tribes = worldTribes(opened?.script ?? null, opened?.entities, ir);
    const bodies = worldBodySheet(
      await loadWorldSpriteSheet(pack, ir, goods, params, tribes),
      pack,
      terrain,
      ir,
    );
    await boot.begin('terrain');
    let textures: TerrainTextureSet;
    try {
      textures = pack !== null ? await pack.terrain(app.renderer, ir) : await loadRealTerrain(ir);
    } catch (err) {
      if (!(err instanceof MissingTerrainError)) throw err;
      haltOnMissingContent(err);
      return null;
    }
    await boot.begin('world');
    const [{ world, request }, strings] = await Promise.all([first, loadGuiStrings(localeParam(params))]);
    const scriptNow = () => (drawn === null ? request.script : drawn.shown().script);
    const renderer = await createWorldRenderer(app, params, bodies.sheet, (player) =>
      playerColour(scriptNow(), player),
    );
    const ground = createGroundScene(terrain, mapGroundTable(ir));
    renderer.setTerrain(ground.drawn, textures);
    const elevation = renderer.elevationField();
    const settings = readStoredSettings();
    renderer.setDetailMode(detailModeOf(settings.distantDetail));
    renderer.setWeatherEnabled(settings.weather);
    renderer.setWeatherSeed(EDITOR_WORLD_SEED);
    // The feet of buildings and walls take the ground's colours, as in a match.
    const colours =
      pack === null
        ? await loadGroundColours(terrain.width, terrain.height, ground.drawn.ground, textures)
        : null;
    if (colours !== null) renderer.setGroundColours(colours.cells, terrain.width, terrain.height);
    const rules = groundRulesOf(ir);
    const groundSwatches =
      pack === null ? loadGroundSwatches(rules, textures) : Promise.resolve(new Map<string, GroundSwatch>());
    await boot.begin('objects');
    const landscape = createDrawnLandscape(
      terrain,
      renderer,
      landscapeObjectLoader(app, renderer, ir, elevation, pack),
      walkFootprintReach(ir),
    );
    const records = landscapeRecordsByName(ir);
    const waves = createDrawnWaves(
      renderer,
      (objects) => loadGroundWaves(objects, ir, elevation),
      elevation,
      terrain.width * HALF_CELLS_PER_CELL,
      {
        typeAt: (node) => terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT],
        levelAt: (node) => terrain.lanes.objectLevel[node] ?? 0,
        isWave: (type) => records.get(type)?.userFxMatrix === true,
      },
    );
    try {
      const objects = await landscape.load();
      await waves.load(objects).catch((err: unknown) => {
        diag.warn('content', `shore waves unavailable: ${String(err)}`);
      });
    } catch (err) {
      diag.warn('content', `map objects unavailable, bare ground fallback: ${String(err)}`);
    }
    drawn = createDrawnWorld(
      { renderer, terrain, elevation, landscape, bodies, ir, content, pack, params },
      world,
      request,
    );
    const materials = groundMaterials(ir);
    const naming = content ?? sandboxContent();
    const uiString = uiStringLookup(strings);
    built = true;
    return {
      renderer,
      ground,
      elevation,
      landscape,
      waves,
      world: drawn,
      worldHost: host,
      colours,
      groundRules: rules,
      groundSwatches,
      groundArt: pack === null ? groundArt(textures) : null,
      content: naming,
      uiString,
      hexNaming: (shown) => ({
        world: shown.world.snapshot,
        resourceGoods: shown.world.resourceGoods,
        resourceGraphics: shown.world.resourceGraphics,
        content: naming,
        uiString,
        script: shown.script,
        ground:
          materials === null
            ? null
            : {
                patterns: { ...ground.drawn.ground, width: terrain.width, height: terrain.height },
                materials,
              },
      }),
      ownerColour: (player) => teamSwatch(playerColour(scriptNow(), player)),
    };
  } finally {
    if (!built) host.dispose();
  }
}
