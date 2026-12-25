import { teamSwatch } from '@open-northland/client-shell/accessibility/team-colour';
import type { BootProgress } from '@open-northland/client-shell/boot/progress';
import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import { clearLocalAtlasSources } from '@open-northland/content/atlas-sheet/index';
import { clearLocalBobAtlases } from '@open-northland/content/bob-atlases';
import { resolveMapContent } from '@open-northland/content/custom-items/resolve';
import { loadGuiStrings, type UiString, uiStringLookup } from '@open-northland/content/gui/gfx';
import { landscapeRecordsByName } from '@open-northland/content/ir/joins';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { groundMaterials, mapGroundTable } from '@open-northland/content/map/ground';
import { groundWaveRowLoader } from '@open-northland/content/map/ground-waves';
import { loadRealTerrain, MissingTerrainError } from '@open-northland/content/map/terrain';
import { resolveMapBalance } from '@open-northland/content/map-balance/resolve';
import { registerMapGraphics } from '@open-northland/content/map-graphics/register';
import { type MapObjectsData, walkFootprintReach } from '@open-northland/content/object-gfx/objects';
import { type ContentSet, HALF_CELLS_PER_CELL, type SubMapId } from '@open-northland/data';
import { type MapModel, NO_OBJECT, scopeOf } from '@open-northland/editor/model';
import { type GroundRules, groundRules } from '@open-northland/editor/terrain';
import { localeParam } from '@open-northland/i18n';
import { groundView } from '@open-northland/map-format';
import { diag } from '@open-northland/platform/log';
import type { ElevationField, TerrainTextureSet, WorldRenderer } from '@open-northland/render';
import { systems } from '@open-northland/sim';
import { playerColour } from '@open-northland/world/game/map/roster';
import { sandboxContent, sandboxGoods } from '@open-northland/world/game/sandbox/index';
import { worldLooks } from '@open-northland/world/game/world-looks';
import { authoredLooks, worldTribes } from '@open-northland/world/game/world-tribes';
import { detailModeOf } from '@open-northland/world-view/graphics/enhancements';
import { landscapeEntryLoader } from '@open-northland/world-view/map-objects/landscape';
import type { PresentationPackOf } from '@open-northland/world-view/presentation-pack';
import {
  CONTENT_HALTED,
  createWorldRenderer,
  loadLocalizedRealContentOrHalt,
} from '@open-northland/world-view/runtime/world/bootstrap';
import { haltOnMissingContent } from '@open-northland/world-view/runtime/world/halt';
import { loadWorldSpriteSheet } from '@open-northland/world-view/runtime/world/sheet';
import type { Application } from 'pixi.js';
import type { MinimapRoles } from '../shell/minimap/marks.js';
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
import { EDITOR_WORLD_SEED } from './world/build.js';
import type { StampedWorld } from './world/documents.js';
import type { EditorWorldHost } from './world/index.js';
import type { EditorWorldContent } from './world/rebuild.js';
import { type BuiltWorld, startWorld } from './world/start.js';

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
  /** The newest world the worker built, which may wait for its people's art before it is drawn. */
  newestWorld(): StampedWorld;
  /** What every world of the scene is built on. */
  readonly worldContent: EditorWorldContent;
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
  /** The content's IR with the map's custom items and peoples compiled, before its balance. */
  readonly ir: ContentIr;
  readonly uiString: UiString;
  /** An owner's pennant colour: its lobby colour as the team colour setting shows it. */
  readonly ownerColour: (player: number) => number;
  /** What the minimap reads to mark the world as the game's does. */
  readonly minimapRoles: MinimapRoles;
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

/**
 * Draw the main map or sub-map `subMap` of the model as a match's boot draws it, through the same loaders and
 * the presentation pack: the ground with the map's tints, every landscape object a static quad, and the units
 * of the editor's world, which its worker builds while the art loads. Null when missing or stale content
 * halted the boot with the game's notice.
 */
export async function buildMapScene(
  app: Application,
  params: URLSearchParams,
  presentationPack: PresentationPackOf,
  model: MapModel,
  subMap: SubMapId | null,
  baseIr: ContentIr,
  boot: BootProgress,
): Promise<MapScene | null> {
  const pack = presentationPack(params);
  await boot.begin('content');
  const realContent = await loadLocalizedRealContentOrHalt(params);
  if (realContent === CONTENT_HALTED) return null;
  const resolved = resolveMapContent(baseIr, realContent?.content ?? null, model.meta, {
    withBalance: false,
  });
  const ir = resolved.ir;
  const content = resolved.content;
  // The editor's panels keep the standard values; the world plays by the map's own balancing.
  const worldContent = content === null ? null : resolveMapBalance(content, model.meta.balance).content;
  clearLocalBobAtlases();
  clearLocalAtlasSources();
  await registerMapGraphics(
    model.meta.peoples,
    async (id) => model.assetFiles.get(id)?.bytes ?? null,
    model.meta.items,
  );
  const { terrain } = scopeOf(model, subMap);
  let drawn: DrawnWorld | null = null;
  // A world with a people whose art the sheet lacks waits for it, so no unit of it shows in the base
  // people's look; the units it placed show as their marks meanwhile. Before the art, no world draws.
  let gate: WorldGate<BuiltWorld> | null = null;
  /** The peoples and building looks of the lowered script last asked of, which a world of the same
   *  script, as an edit of the terrain builds, fields again. */
  let fielded: {
    readonly script: BuiltWorld['request']['script'];
    readonly entities: BuiltWorld['request']['entities'];
    readonly tribes: readonly number[];
    readonly looks: ReadonlySet<number>;
  } | null = null;
  const started = startWorld(model, subMap, ir, worldContent, (later) => {
    const { script, entities } = later.request;
    if (fielded?.script !== script || fielded.entities !== entities)
      fielded = {
        script,
        entities,
        tribes: worldTribes(script, entities ?? undefined, ir),
        looks: authoredLooks(entities ?? undefined, ir),
      };
    gate?.arrive(later, fielded.tribes, fielded.looks);
  });
  const { first } = started;
  const host: EditorWorldHost = {
    ...started.host,
    dispose() {
      gate?.close();
      started.host.dispose();
    },
    park() {
      gate?.close();
      return started.host.park();
    },
  };
  let built = false;
  try {
    await boot.begin('sprites');
    const opened = started.lowered();
    const goods = content?.goods ?? sandboxGoods();
    const tribes = worldTribes(opened?.script ?? null, opened?.entities, ir);
    // The art indexes the real content's looks; a sandbox-built world draws its houses as the default.
    const looks =
      content === null
        ? undefined
        : { content, load: worldLooks(content, tribes, authoredLooks(opened?.entities, ir)) };
    const growing = await loadWorldSpriteSheet(pack, ir, goods, params, tribes, looks);
    let renderer: WorldRenderer | null = null;
    const art = createTribeArt(
      {
        async grow(tribe) {
          await growing.grow(tribe);
          renderer?.sheetGrew();
        },
        growLooks: (wanted) => growing.growLooks(wanted),
      },
      tribes,
      () => renderer?.sheetGrew(),
    );
    gate = createWorldGate(art, ({ world, request, documents }) =>
      drawn?.show(world, request, documents.script),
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
    const strings = loadGuiStrings(localeParam(params));
    // Awaited with the world; a boot that halts before then must not report it as unhandled.
    strings.catch(() => undefined);
    // The renderer, the ground and the objects are made while the worker builds the first world.
    const scriptNow = () => (drawn === null ? (opened?.script ?? null) : drawn.shown().script);
    renderer = await createWorldRenderer(app, params, growing.sheet, (player) =>
      playerColour(scriptNow(), player),
    );
    const ground = createGroundScene(terrain, mapGroundTable(ir));
    // A large map's blocks are meshed as the view first shows them.
    renderer.setTerrain(ground.drawn, textures, 'whenShown');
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
      withWallLooks(landscapeEntryLoader(app, renderer, ir, elevation, pack), ir),
      walkFootprintReach(ir),
      ground.moved,
    );
    const records = landscapeRecordsByName(ir);
    const waves = createDrawnWaves(
      renderer,
      groundWaveRowLoader(ir, elevation),
      elevation,
      terrain.width * HALF_CELLS_PER_CELL,
      {
        typeAt: (node) => terrain.names.objects[terrain.lanes.objectType[node] ?? NO_OBJECT],
        levelAt: (node) => terrain.lanes.objectLevel[node] ?? 0,
        isWave: (type) => records.get(type)?.userFxMatrix === true,
      },
    );
    try {
      const bands: MapObjectsData[] = [];
      await landscape.load((band) => bands.push(band));
      await waves.load(bands).catch((err: unknown) => {
        diag.warn('content', `shore waves unavailable: ${String(err)}`);
      });
    } catch (err) {
      diag.warn('content', `map objects unavailable, bare ground fallback: ${String(err)}`);
    }
    await boot.begin('world');
    const [{ world, request, documents }, uiStrings] = await Promise.all([first, strings]);
    drawn = createDrawnWorld(
      {
        renderer,
        terrain,
        elevation,
        landscape,
        showLooks: (wanted) => void art.ready([], wanted),
        ir,
        content,
        pack,
        params,
        placed: () => scopeOf(model, subMap).script,
      },
      world,
      request,
      documents.script,
    );
    const materials = groundMaterials(ir);
    const naming = content ?? sandboxContent();
    const uiString = uiStringLookup(uiStrings);
    built = true;
    return {
      renderer,
      ground,
      elevation,
      landscape,
      waves,
      world: drawn,
      worldHost: host,
      newestWorld: () => started.newest() ?? { world, documents },
      worldContent: { ir, content: worldContent },
      colours,
      groundRules: rules,
      groundSwatches,
      groundPlays: groundPlays(rules, {
        gfxPatterns: ir.gfxPatterns ?? [],
        trianglePatternTypes: ir.trianglePatternTypes ?? [],
      }),
      groundArt: pack === null ? groundArt(textures) : null,
      content: naming,
      ir,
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
      minimapRoles: {
        isFighterJob: (jobType) => systems.isFighterJob(naming, jobType),
        isHeroJob: (jobType) => systems.isHeroJob(naming, jobType),
        people: naming,
        playerSlot: (player) => playerColour(scriptNow(), player),
      },
      prepareTribe(tribe) {
        // A people chosen for placing brings its own houses, as a map fielding it would.
        void art.ready([tribe], content === null ? [] : worldLooks(content, [tribe], []));
      },
    };
  } finally {
    if (!built) host.dispose();
  }
}
