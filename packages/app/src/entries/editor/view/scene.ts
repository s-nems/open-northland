import { type ContentSet, HALF_CELLS_PER_CELL } from '@open-northland/data';
import {
  groundView,
  type LoweredScript,
  type ScriptDocument,
  type SubMapId,
} from '@open-northland/data/map-format';
import { type MapModel, NO_OBJECT, scopeOf } from '@open-northland/editor/model';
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
import { loadGrowingWorldSpriteSheet, worldBodySheet } from '../../../view/runtime/world-sheet.js';
import { readStoredSettings } from '../../../view/settings/store.js';
import { type GroundPlay, groundPlays } from '../stages/terrain/ground-play.js';
import { createDrawnWorld, type DrawnWorld, type ShownWorld } from './drawn-world.js';
import { createGroundScene, type GroundScene } from './ground.js';
import { type GroundArt, groundArt } from './ground-art.js';
import { type GroundColours, loadGroundColours } from './ground-colours.js';
import { type GroundSwatch, loadGroundSwatches } from './ground-swatches.js';
import type { HexNamesDeps } from './hex-names.js';
import { createDrawnLandscape, type DrawnLandscape } from './landscape.js';
import { createTribeArt, createWorldGate, type WorldGate } from './tribe-art.js';
import { withWallLooks } from './wall-looks.js';
import { createDrawnWaves, type DrawnWaves } from './waves.js';
import { EDITOR_WORLD_SEED, type EditorWorld } from './world/build.js';
import { drawnScript } from './world/drawn-script.js';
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
  /** What the game does with each ground the rules name. */
  readonly groundPlays: ReadonlyMap<string, GroundPlay>;
  /** The pages the ground is drawn from; null under a presentation pack's ground. */
  readonly groundArt: GroundArt | null;
  /** What the hex line names the things of a world and the ground by, but its words. */
  readonly hexNaming: (shown: ShownWorld) => Omit<HexNamesDeps, 'words' | 'graphicLabel'>;
  readonly content: ContentSet;
  readonly uiString: UiString;
  /** An owner's pennant colour: its lobby colour as the team colour setting shows it. */
  readonly ownerColour: (player: number) => number;
  /** Load the art of the people of tribe type `tribe`, before a unit of it is placed. */
  prepareTribe(tribe: number): void;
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

/** The script of the main map or sub-map `subMap` as the world build reads it (`drawnScript`), null for
 *  one the content cannot lower: the loader has warned, and the map draws without its script. */
function loweredScript(model: MapModel, subMap: SubMapId | null, ir: ContentIr): LoweredScript | null {
  const scope = scopeOf(model, subMap);
  try {
    const script = drawnScript(scope.script);
    return lowerMapScript(script, ir, { strings: scope.strings, meta: model.meta });
  } catch (err) {
    if (!(err instanceof MapScriptUnreadable)) throw err;
    return null;
  }
}

/** A world built in the worker, with the request it was built from and the documents' units then. */
interface BuiltWorld {
  readonly world: EditorWorld;
  readonly request: EditorWorldRequest;
  readonly units: readonly ScriptDocument['units'][number][];
}

/** The world of the documents of the main map or sub-map `subMap` as they stand, built off the main
 *  thread; `onLater` takes every world after the first. */
function startWorld(
  model: MapModel,
  subMap: SubMapId | null,
  ir: ContentIr,
  content: ContentSet | null,
  onLater: (built: BuiltWorld) => void,
): {
  readonly host: EditorWorldHost;
  readonly first: Promise<BuiltWorld>;
} {
  const terrain = createTerrainOutbox(model, subMap);
  /** The units of the documents each request was read from. */
  const unitsOf = new WeakMap<EditorWorldRequest, BuiltWorld['units']>();
  let settled = false;
  let resolve: (first: BuiltWorld) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const first = new Promise<BuiltWorld>((onWorld, onError) => {
    resolve = onWorld;
    reject = onError;
  });
  // A boot that halts before it awaits the world must not report the world's failure as unhandled.
  first.catch(() => undefined);
  const host = createEditorWorldHost({
    ir,
    content,
    read() {
      const lowered = loweredScript(model, subMap, ir);
      const request = {
        terrain: terrain.take(),
        script: lowered?.script ?? null,
        entities: lowered?.entities ?? null,
      };
      unitsOf.set(request, scopeOf(model, subMap).script.units);
      return request;
    },
    onWorld(world, request) {
      const built = { world, request, units: unitsOf.get(request) ?? [] };
      if (settled) onLater(built);
      else resolve(built);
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
 * Draw the main map or sub-map `subMap` of the model as a match's boot draws it, through the same loaders and the presentation
 * pack: the ground with the map's tints, every landscape object a static quad, and the units of the
 * editor's world, which its worker builds while the art loads. Null when missing or stale content
 * halted the boot with the game's notice.
 */
export async function buildMapScene(
  app: Application,
  params: URLSearchParams,
  model: MapModel,
  subMap: SubMapId | null,
  ir: ContentIr,
  boot: BootProgress,
): Promise<MapScene | null> {
  const pack = presentationPack(params);
  await boot.begin('content');
  const realContent = await loadLocalizedRealContentOrHalt(params);
  if (realContent === CONTENT_HALTED) return null;
  const content = realContent?.content ?? null;
  const { terrain } = scopeOf(model, subMap);
  let drawn: DrawnWorld | null = null;
  // A world with a people whose art the sheet lacks waits for it, so no unit of it shows in the base
  // people's look; the units it placed show as their marks meanwhile. Before the art, no world draws.
  let gate: WorldGate<BuiltWorld> | null = null;
  const started = startWorld(model, subMap, ir, content, (later) =>
    gate?.arrive(later, worldTribes(later.request.script, later.request.entities ?? undefined, ir)),
  );
  const { first } = started;
  const host: EditorWorldHost = {
    ...started.host,
    dispose() {
      gate?.close();
      started.host.dispose();
    },
  };
  let built = false;
  try {
    await boot.begin('sprites');
    const opened = loweredScript(model, subMap, ir);
    const goods = content?.goods ?? sandboxGoods();
    const tribes = worldTribes(opened?.script ?? null, opened?.entities, ir);
    const growing = await loadGrowingWorldSpriteSheet(pack, ir, goods, params, tribes);
    let renderer: WorldRenderer | null = null;
    const art = createTribeArt(
      {
        async grow(tribe) {
          await growing.grow(tribe);
          renderer?.sheetGrew();
        },
      },
      tribes,
    );
    gate = createWorldGate(art, ({ world, request, units }) => drawn?.show(world, request, units));
    const bodies = worldBodySheet(growing.sheet, pack, terrain, ir);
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
    const [{ world, request, units }, strings] = await Promise.all([
      first,
      loadGuiStrings(localeParam(params)),
    ]);
    const scriptNow = () => (drawn === null ? request.script : drawn.shown().script);
    renderer = await createWorldRenderer(app, params, bodies.sheet, (player) =>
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
      withWallLooks(landscapeObjectLoader(app, renderer, ir, elevation, pack), ir),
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
      {
        renderer,
        terrain,
        elevation,
        landscape,
        bodies,
        ir,
        content,
        pack,
        params,
        units: () => scopeOf(model, subMap).script.units,
        lowered: () => loweredScript(model, subMap, ir)?.entities ?? null,
      },
      world,
      request,
      units,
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
      groundPlays: groundPlays(rules, {
        gfxPatterns: ir.gfxPatterns ?? [],
        trianglePatternTypes: ir.trianglePatternTypes ?? [],
      }),
      groundArt: pack === null ? groundArt(textures) : null,
      content: naming,
      uiString,
      hexNaming: (shown) => ({
        world: shown.snapshot,
        resourceGoods: shown.world.resourceGoods,
        resourceGraphics: shown.world.resourceGraphics,
        content: naming,
        uiString,
        script: shown.script,
        ground:
          materials === null
            ? null
            : {
                patterns: {
                  names: ground.drawn.ground.patterns,
                  a: ground.drawn.ground.a,
                  b: ground.drawn.ground.b,
                  width: terrain.width,
                  height: terrain.height,
                },
                materials,
              },
      }),
      ownerColour: (player) => teamSwatch(playerColour(scriptNow(), player)),
      prepareTribe(tribe) {
        void art.ready([tribe]);
      },
    };
  } finally {
    if (!built) host.dispose();
  }
}
