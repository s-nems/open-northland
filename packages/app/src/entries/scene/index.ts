import { type BootPhase, mountBootProgress } from '@open-northland/client-shell/boot/progress';
import { bindDisplayMode } from '@open-northland/client-shell/page/fullscreen';
import { replaceEntryUrl } from '@open-northland/client-shell/page/navigation-guard';
import { readStoredSettings, windowBacking } from '@open-northland/client-shell/settings/store';
import { buildingFootprints } from '@open-northland/content/ir/joins';
import { loadIr } from '@open-northland/content/ir/load';
import { groundMaterials } from '@open-northland/content/map/ground';
import { loadMapGroundColours, NO_GROUND_COLOURS } from '@open-northland/content/map/minimap-ground';
import { loadRealTerrain, MissingTerrainError } from '@open-northland/content/map/terrain';
import { loadFellingClips } from '@open-northland/content/object-gfx/felling-clips';
import { loadMapObjects, type MapObjectsData } from '@open-northland/content/object-gfx/objects';
import { messages, sceneCopy, scenePages, sceneStrings } from '@open-northland/i18n';
import { LockstepDriver, LoopbackTransport } from '@open-northland/lockstep';
import { diag } from '@open-northland/platform/log';
import { formatSearch } from '@open-northland/platform/url-params';
import type { TerrainTextureSet } from '@open-northland/render';
import {
  buildSpriteScene,
  createWindowPixiApp,
  terrainMapToScene,
  terrainWorldBounds,
} from '@open-northland/render';
import { adminCommand, components, type Simulation } from '@open-northland/sim';
import { hashTraceFor, setDiagGameSession } from '@open-northland/world/diag/session';
import type { MissionBriefSource } from '@open-northland/world/game/map/mission-brief';
import { matchIsContested } from '@open-northland/world/game/match/participants';
import { applySessionRuleOverrides, customRulesSetup } from '@open-northland/world/game/match/session-rules';
import { sceneSession } from '@open-northland/world/game/match/session-url';
import { ownerPlayerOf } from '@open-northland/world/game/snapshot/index';
import { worldLooks } from '@open-northland/world/game/world-looks';
import { inlineSessionHost } from '@open-northland/world/session/index';
import { cameraFor, createCameraController } from '@open-northland/world-view/camera/index';
import {
  CONTENT_HALTED,
  createWorldRenderer,
  loadLocalizedRealContentOrHalt,
  terrainColourOption,
} from '@open-northland/world-view/runtime/world/bootstrap';
import { haltOnFailedRestore, haltOnMissingContent } from '@open-northland/world-view/runtime/world/halt';
import {
  bindLookGrowth,
  loadWorldSpriteSheet,
  showLooks,
  standingLooks,
} from '@open-northland/world-view/runtime/world/sheet';
import { swapToEntry } from '../../launch.js';
import { presentationPack } from '../../presentation/pack.js';
import { routeFor } from '../../routes.js';
import {
  createSceneWorld,
  enableSceneScript,
  getScene,
  MAP_SCENES,
  mapSceneParams,
  restoreSceneSim,
  SCENES,
} from '../../scenes/index.js';
import type { SceneDefinition } from '../../scenes/types.js';
import {
  createNetPanelPreview,
  NET_PREVIEW_STATE_PARAM,
  stillWhileHeld,
} from '../../view/net/panel-preview.js';
import { mountResyncPlaque } from '../../view/net/resync-plaque.js';
import { startGameView } from '../../view/runtime/game-view.js';
import { type StagedSession, takeStagedSession } from '../../view/runtime/save-load/index.js';
import { SCENE_TOKEN_PREFIX } from '../../view/runtime/save-load/world-names.js';
import { mountUnknownSceneOverlay } from './overlay.js';
import { mountSceneStages } from './stages.js';

/**
 * The `?scene=<id>` entry renders a registered acceptance scene with the standard game HUD, over the
 * exact sim the headless acceptance test runs. Decoded terrain is required: without served content the
 * boot halts on the missing-content notice instead of drawing a flat world.
 */

export const SCENE_BOOT_PHASES = [
  'graphics',
  'content',
  'world',
  'sprites',
  'terrain',
  'hud',
] as const satisfies readonly BootPhase[];

export async function renderSceneMode(canvas: HTMLCanvasElement, params: URLSearchParams): Promise<void> {
  const sceneId = params.get('scene') ?? '';
  const mapScene = MAP_SCENES.find((scene) => scene.id === sceneId);
  if (mapScene !== undefined) {
    const mapParams = mapSceneParams(mapScene, params);
    const renderMap = await routeFor(new URLSearchParams({ map: mapScene.mapId })).load();
    replaceEntryUrl(`?${mapParams.toString()}`);
    await renderMap(canvas, mapParams);
    return;
  }
  const worldToken = `${SCENE_TOKEN_PREFIX}${sceneId}`;
  // Claimed before the scene lookup, and so before any world assembly: the staged bytes are one-shot,
  // and an entry that returns without claiming them leaves them for an unrelated boot to restore. A
  // staged save that fails from here on halts the boot rather than silently starting a fresh world.
  let staged: StagedSession;
  try {
    staged = await takeStagedSession(worldToken, null);
  } catch (err) {
    haltOnFailedRestore(err);
    return;
  }
  const stagedSave = staged.save;
  const scene = getScene(sceneId);
  if (scene === undefined) {
    mountUnknownSceneOverlay(
      sceneId,
      [...SCENES, ...MAP_SCENES].map((s) => s.id),
    );
    return;
  }

  const session = sceneSession(params, sceneId, scene.seed);
  diag.info('boot', 'game start', { entry: 'scene', session });
  // Quitting to the menu swaps this document's entry, so the binding ends with the world.
  const displayScope = new AbortController();
  bindDisplayMode(params, undefined, displayScope.signal);
  const boot = mountBootProgress(SCENE_BOOT_PHASES);
  await boot.begin('graphics');
  // Window-tracking backing store at the stored render scale times the device oversample: resizing
  // changes the visible field, never the scale.
  const app = await createWindowPixiApp(canvas, windowBacking(readStoredSettings(), window.devicePixelRatio));
  const terrainGrid = terrainMapToScene(scene.terrain);
  await boot.begin('content');
  // Served real content makes the browser scene collide and place exactly like the live map view. The
  // headless twin never loads it, so copyrighted content stays out of tests.
  const realContent = await loadLocalizedRealContentOrHalt(params);
  if (realContent === CONTENT_HALTED) return;
  const ir = await loadIr();
  // Empty on a bare checkout.
  const footprints = buildingFootprints(ir);
  await boot.begin('world');
  const worldOptions = {
    ...(footprints.size > 0 ? { footprints } : {}),
    ...(realContent !== null ? { content: realContent.content } : {}),
  };
  let sim: Simulation;
  if (stagedSave !== null) {
    try {
      sim = restoreSceneSim(scene, stagedSave, worldOptions);
    } catch (err) {
      displayScope.abort();
      haltOnFailedRestore(err);
      return;
    }
  } else {
    sim = createSceneWorld(scene, worldOptions);
  }
  const host = inlineSessionHost(sim);
  setDiagGameSession({
    entry: 'scene',
    worldId: sceneId,
    seed: sim.seed,
    restoredAtTick: stagedSave !== null ? sim.tick : null,
    host,
    hashTrace: hashTraceFor(params),
  });
  // The session rule flags override the scene's own rules: a named divergence from the headless twin,
  // requested by the human watching it. A restored world keeps the saved rules instead.
  if (stagedSave === null) {
    applySessionRuleOverrides(sim, session.rules);
    // A scene has placed its units already; the custom rules reach only what comes after.
    const machineSeats = sceneMachineSeats(sim);
    const custom = customRulesSetup(session.rules, machineSeats);
    if (custom !== null) sim.enqueueSetup(custom);
  }
  await boot.begin('sprites');
  // Goods are global sandbox content, not scene-local data.
  const pack = presentationPack(params);
  const looks = {
    content: sim.content,
    load: worldLooks(sim.content, scene.graphicTribes ?? [], standingLooks(sim.snapshot())),
  };
  const art = await loadWorldSpriteSheet(pack, ir, sim.content.goods, params, scene.graphicTribes, looks);
  const { sheet } = art;
  await boot.begin('terrain');
  let terrain: TerrainTextureSet;
  try {
    terrain =
      pack !== null ? pack.sceneTerrain(await pack.terrain(app.renderer, ir)) : await loadRealTerrain(ir);
  } catch (err) {
    if (!(err instanceof MissingTerrainError)) throw err;
    haltOnMissingContent(err);
    return;
  }

  const { playerColours } = scene;
  const playerColourOf =
    playerColours === undefined ? undefined : (player: number) => playerColours[player] ?? player;
  const renderer = await createWorldRenderer(app, params, sheet, playerColourOf);
  const lookGrowth = bindLookGrowth(
    art,
    () => host.snapshot(),
    () => renderer.sheetGrew(),
  );
  renderer.setTerrain(terrainGrid, terrain);
  // A presentation pack's own ground has no per-cell colours for a building's foot to take on.
  const groundColours =
    pack !== null
      ? NO_GROUND_COLOURS
      : await loadMapGroundColours(terrainGrid, terrain, ir === null ? null : groundMaterials(ir));
  renderer.setGroundColours(groundColours.cells, terrainGrid.width, terrainGrid.height);
  if (groundColours.backdrop !== undefined) renderer.setBackdropColour(groundColours.backdrop);

  const driver = new LockstepDriver({
    sim,
    transport: new LoopbackTransport(),
    speed: session.speed,
    paused: stagedSave !== null && !staged.resume,
  });

  // Framed on the first tick's snapshot: a scene's settler spawns run as tick-1 commands, so the tick-0
  // centroid is empty and `cameraFor` would fall back to the tile origin. The browser view therefore
  // runs one tick more than the headless twin, and enables the script after it, so the load pass fires
  // on a tick the frame loop collects. Through the driver, so the session takes every tick's frame in
  // order. A restored world stands at its saved tick already, its script on.
  if (stagedSave === null) {
    driver.runTick();
    enableSceneScript(sim, scene);
  }
  const snapshot = sim.snapshot();
  // The network panel's design preview: its held room stops this world as a relay's would.
  const netPanel =
    scene.netPanelPreview === true
      ? createNetPanelPreview({ pinned: params.get(NET_PREVIEW_STATE_PARAM) })
      : null;
  // Pinned on the held state, the preview also shows the plaque a diverged client reads over its game.
  const heldNotice = netPanel?.model()?.notice;
  if (heldNotice !== undefined && heldNotice !== null) mountResyncPlaque(heldNotice.text);
  const initialViewport = { width: app.screen.width, height: app.screen.height };
  const cameraSettings = readStoredSettings();
  const cameraCtl = createCameraController(
    canvas,
    cameraFor(
      buildSpriteScene(snapshot),
      scene.initialZoom ?? 1,
      initialViewport.width,
      initialViewport.height,
    ),
    () => app.renderer.resolution,
    cameraSettings.keyBindings,
    cameraSettings,
    // Pan until a map edge reaches the middle of the screen, clear of the selection panel.
    { mapReach: 'centre' },
  );
  cameraCtl.setMapBounds(terrainWorldBounds(terrainGrid.width, terrainGrid.height));

  // Scenes have no authored map roster, so the diplomacy window's roster is read off the first tick's
  // owned spawns instead.
  const rosterPlayers = [...new Set(snapshot.entities.flatMap((e) => ownerPlayerOf(e) ?? []))].sort(
    (a, b) => a - b,
  );

  await boot.begin('hud');
  const view = await startGameView({
    swapEntry: swapToEntry,
    app,
    canvas,
    params,
    initialViewport,
    renderer,
    sheet,
    showLook: (look) => showLooks(art, [look], () => renderer.sheetGrew()),
    onEvents: lookGrowth,
    // A presentation pack's trees have no falling clips of their own.
    ...(pack === null && ir !== null ? { fellingClips: await loadFellingClips(ir, sim.content.goods) } : {}),
    // A presentation pack loads map objects onto a map's elevation, which a scene does not build.
    ...(pack === null && ir !== null
      ? { loadMarkerObjects: (objects: MapObjectsData) => loadMapObjects(objects, ir) }
      : {}),
    ...(scene.graphicTribes !== undefined ? { tribes: scene.graphicTribes } : {}),
    ...(playerColourOf !== undefined ? { playerColourOf } : {}),
    host,
    driver: netPanel === null ? driver : stillWhileHeld(driver, netPanel),
    cameraCtl,
    terrainGrid,
    rosterPlayers,
    mapText: (stringId) => sceneStrings(scene.id)?.[String(stringId)],
    ...terrainColourOption(terrain),
    mapSize: { width: scene.terrain.width, height: scene.terrain.height },
    worldToken,
    worldSeed: sim.seed,
    saveEntrySearch: formatSearch(new URLSearchParams({ scene: sceneId })),
    missionBriefSource: sceneBriefSource(scene),
    ...(netPanel === null ? {} : { netPanel }),
    ...(stagedSave !== null ? { restoredView: stagedSave.header.view } : {}),
  });
  view.lifetime.addEventListener('abort', () => displayScope.abort(), { once: true });
  if (scene.stages !== undefined) {
    mountSceneStages({
      sceneId: scene.id,
      stages: scene.stages,
      host,
      cameraCtl,
      viewport: () => app.screen,
      issue: view.issue,
      submitAdmin: (command) => driver.submit(adminCommand(command)),
      soundStats: view.soundStats,
      signal: view.lifetime,
    });
  }
  await boot.finish();
}

/** The mission book for a scene: its menu title and summary, the briefing pages its catalog entry
 *  authors as the stand-in for a map's briefing files, and the skirmish goal when it runs a match. */
function sceneBriefSource(scene: SceneDefinition): MissionBriefSource {
  const entry = sceneCopy(scene.id);
  const pages = scenePages(scene.id);
  return {
    page: (id) => {
      const text = pages?.[String(id)];
      return text === undefined ? null : { blocks: [{ kind: 'text', style: 'body', text }], lang: null };
    },
    fallback: {
      title: entry?.title ?? scene.id,
      ...(entry !== undefined ? { description: entry.summary } : {}),
    },
    skirmishGoal: matchIsContested(scene.participants ?? []) ? messages().hud.skirmishGoal : null,
  };
}

/** The seats a scene stood up as machine players, whose units the custom AI rules cover. */
function sceneMachineSeats(sim: Simulation): number[] {
  const seats: number[] = [];
  for (let player = 0; player < components.MAX_PLAYERS; player++) {
    if (components.isMachinePlayer(sim.world, player)) seats.push(player);
  }
  return seats;
}
