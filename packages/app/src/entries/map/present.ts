import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import { soundScenery } from '@open-northland/content/audio/scenery';
import { groundMaterials } from '@open-northland/content/map/ground';
import { loadMapGroundColours, NO_GROUND_COLOURS } from '@open-northland/content/map/minimap-ground';
import { loadScriptLandscapeSprites } from '@open-northland/content/map/script-landscape-sprites';
import {
  localizedMapText,
  mapStringLookup,
  mapStringLookupWithLang,
} from '@open-northland/content/map/strings';
import { mapAssetPictures } from '@open-northland/content/map-source/asset-pictures';
import { mapBriefingPictures } from '@open-northland/content/map-source/briefing-pictures';
import { mapBriefingVoices } from '@open-northland/content/map-source/briefing-voices';
import { mapFilmFiles } from '@open-northland/content/map-source/films';
import { mapRecordingLoader } from '@open-northland/content/map-source/recordings';
import { findMapSource, mapFileSource } from '@open-northland/content/map-source/sources';
import { loadFellingClips } from '@open-northland/content/object-gfx/felling-clips';
import { mapFootfallGround } from '@open-northland/content/object-gfx/footfall';
import { loadMapObjects, type MapObjectsData } from '@open-northland/content/object-gfx/objects';
import { deliveredMapFiles } from '@open-northland/content/transfer/index';
import { mapLobbySlots } from '@open-northland/data';
import { currentLocale, messages } from '@open-northland/i18n';
import {
  DEFAULT_DAY_NIGHT_MODE,
  DEFAULT_WEATHER_MODE,
  humanSeatsOf,
  isSpectator,
  localPlayerOf,
  type SessionDriver,
  seatColourOf,
} from '@open-northland/lockstep';
import {
  briefingVoices,
  listedForMultiplayer,
  type PageSources,
  recordingIds,
} from '@open-northland/map-format';
import { formatSearch, tintParam } from '@open-northland/platform/url-params';
import { terrainWorldBounds } from '@open-northland/render';
import type { SaveGame } from '@open-northland/sim';
import { displayViewOf, startWorldZoomFor } from '@open-northland/ui/layout/ui-scale';
import { petNamesOf } from '@open-northland/world/game/character-names/pet-names';
import {
  briefingMatchObjectives,
  briefingPage,
  mapBriefFallback,
} from '@open-northland/world/game/map/mission-brief';
import { playerTribe } from '@open-northland/world/game/map/roster';
import { mapStartFocus } from '@open-northland/world/game/map/start';
import { observerSeats } from '@open-northland/world/game/match/observer-seats';
import { hasEliminationGoal, playersDecidedBeforeEnd } from '@open-northland/world/game/match/participants';
import { seatNameMap } from '@open-northland/world/game/match/seat-names';
import { sessionSearch, withSubMapParam } from '@open-northland/world/game/match/session-url';
import { harvestablePlacementOrdinals } from '@open-northland/world/game/sandbox/index';
import { ambientWeatherFor } from '@open-northland/world-view/ambient-weather';
import { cameraCenteredOnTile, createCameraController } from '@open-northland/world-view/camera/index';
import { mapCenterParam, mapZoomParam } from '@open-northland/world-view/camera/map-params';
import { linkWorldPrograms } from '@open-northland/world-view/graphics/night-shaders';
import { terrainColourOption } from '@open-northland/world-view/runtime/world/bootstrap';
import { bindLookGrowth, rememberedLooks, showLooks } from '@open-northland/world-view/runtime/world/sheet';
import { worldCanShowNight } from '@open-northland/world-view/script/tints';
import { campaignForMap, loadCampaigns } from '../../campaign/catalog.js';
import { rulesReadoutSource } from '../../hud/match-rules/model.js';
import { swapToEntry } from '../../launch.js';
import { bindStaticLayer } from '../../view/map-objects/static-layer.js';
import type { NetReadout } from '../../view/net/readout.js';
import { type GameViewDeps, type GameViewHandle, startGameView } from '../../view/runtime/game-view.js';
import { decodeClientMemory, encodeClientMemory } from '../../view/runtime/save-load/client-memory.js';
import { worldTokenOf } from '../../view/runtime/save-load/world-names.js';
import { bindScriptLandscapes } from '../../view/script/landscapes.js';
import type { AssembledMapWorld } from './boot.js';
import { freshSubMission, mapSubMissionLoader, validateSavedMap } from './sub-missions.js';

/** How the assembled world runs: the driver the frame loop feeds and the HUD sets the clock on. */
export interface MapRuntime {
  readonly driver: SessionDriver;
  /** Present when the sim runs on another thread. */
  readonly offThreadTickCost?: GameViewDeps['offThreadTickCost'];
  /** Present when the sim runs on another thread. */
  readonly captureSaveFile?: GameViewDeps['captureSaveFile'];
  /** Present when the sim runs on another thread and the session keeps a replay. */
  readonly captureReplayFile?: GameViewDeps['captureReplayFile'];
  /** When the running session began, which keys and names its replay slot. */
  readonly sessionStartedAt?: number;
  /** Present for a relayed session: its people and chat, which its replay keeps. */
  readonly recordedRoom?: GameViewDeps['recordedRoom'];
  /** The session plays a recording back: the HUD treats it as a watch, the store keeps no autosave. */
  readonly replayPlayback?: boolean;
  /** The tick the played-back recording ends on, for the system bar's progress cell. */
  readonly replayUntilTick?: number;
  /** Present for the recording of a ranked match. */
  readonly replayedMatch?: GameViewDeps['replayedMatch'];
  /** The chat of the room the played-back recording was played in. */
  readonly replayChat?: GameViewDeps['replayChat'];
  /** True for a relayed session, whose clock every client shares. */
  readonly sharedClock?: boolean;
  readonly confirmedMatchEnd?: () => number | null;
  readonly networkSave?: GameViewDeps['networkSave'];
  readonly onReturnToMenu?: () => void;
  readonly onWatchAfterResult?: () => void;
  /** Present for a ranked match. */
  readonly ranked?: GameViewDeps['ranked'];
  /** Present for a relayed session and a playback of one: the nick of the person who played a seat. */
  readonly playerNickOf?: GameViewDeps['playerNickOf'];
  /** Present for a relayed session: the nick of the person sitting a seat now; for a playback of one, of
   *  the person who played it. */
  readonly seatedNickOf?: GameViewDeps['seatedNickOf'];
  /** Present for a relayed session: whether a person still holds the seat, not left or turned to watching. */
  readonly seatHeld?: (player: number) => boolean;
  /** Present for a relayed session: the sim events of each frame that stepped. */
  readonly onEvents?: GameViewDeps['onEvents'];
  readonly introAtStart: boolean;
  /** Present for a relayed session: the connection readouts the overlays show. */
  readonly netReadout?: () => NetReadout | null;
  /** Present for a relayed session: the network panel's feed. */
  readonly netPanel?: GameViewDeps['netPanel'];
  /** Present for a relayed session: the ping link to the local seat's allies. */
  readonly netSignals?: GameViewDeps['netSignals'];
  /** Present for a relayed session. Called once this display has shown the world, so the room may count
   *  the client loaded, or with `shown` false once the view ended before its first frame; the card
   *  covers the drawn world until it settles, once the room starts its shared clock or the wait no
   *  longer matters. */
  readonly untilStart?: (shown: boolean) => Promise<void>;
}

/** Settles once `signal` aborts; at once when it already has. */
function ended(signal: AbortSignal): Promise<false> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => signal.addEventListener('abort', () => resolve(false), { once: true }));
}

/** The camera over the world's start, and the viewport it was framed for. */
function startCamera(
  { app, canvas, params, hosted, terrainGrid }: AssembledMapWorld,
  localPlayer: number,
): Pick<GameViewDeps, 'cameraCtl' | 'initialViewport'> {
  const focus = mapStartFocus(hosted.host.snapshot(), terrainGrid.width, terrainGrid.height, localPlayer);
  const initialViewport = { width: app.screen.width, height: app.screen.height };
  const zoom = mapZoomParam(
    params,
    startWorldZoomFor(displayViewOf(initialViewport.width, initialViewport.height)),
  );
  const initialCamera =
    mapCenterParam(params, initialViewport.width, initialViewport.height, zoom) ??
    cameraCenteredOnTile(focus.x, focus.y, zoom, initialViewport.width, initialViewport.height);
  const settings = readStoredSettings();
  const cameraCtl = createCameraController(
    canvas,
    initialCamera,
    () => app.renderer.resolution,
    settings.keyBindings,
    settings,
    // Pan until a map edge reaches the middle of the screen, clear of the selection panel.
    { mapReach: 'centre' },
  );
  cameraCtl.setMapBounds(terrainWorldBounds(terrainGrid.width, terrainGrid.height));
  return { cameraCtl, initialViewport };
}

/** Mount the HUD over the assembled world and start its frame loop. */
export async function presentMapWorld(
  world: AssembledMapWorld,
  runtime: MapRuntime,
): Promise<GameViewHandle> {
  const {
    app,
    canvas,
    params,
    boot,
    session,
    hosted,
    renderer,
    terrainGrid,
    loaded,
    ir,
    script,
    meta,
    subMap,
    pack,
  } = world;
  const { mapId, stagedSave } = world.plan;
  const parentSave = stagedSave?.parent;
  const subMapId = world.plan.subMapId ?? null;
  // The fog memory a save keeps names the world it was seen in, a sub-map apart from its map.
  const worldToken = worldTokenOf({ mapId, subMapId });
  const { host } = hosted;
  const localPlayer = localPlayerOf(session);
  const people = humanSeatsOf(session);
  const playerColourOf = seatColourOf(session);
  const staticObjects = world.staticObjects;

  // The placements the sim holds an entity for or pools, drawn and heard as no scenery: a fresh build's
  // own spawn record, or on a restore the ordinals a fresh build would have spawned.
  const simHeld =
    loaded === null || ir === null
      ? null
      : stagedSave === null
        ? [
            ...hosted.placements.harvestablePlacements.map(([, placement]) => placement),
            ...hosted.placements.pooledPlacements,
          ]
        : harvestablePlacementOrdinals(host.content, loaded.objects, ir);

  // A save's fog memory restores into a client of the saving client's local seat in its own world, each
  // seat's part at that seat's first view, so a played seat draws its own alone; anything else starts blank.
  const clientMemory = decodeClientMemory(stagedSave?.presentation ?? null);
  const savedMemory = clientMemory.fog;
  const givenNames = petNamesOf(clientMemory.names);
  const restoredMemory =
    savedMemory !== null && savedMemory.seat === (localPlayer ?? null) && savedMemory.mapId === worldToken
      ? savedMemory
      : null;
  if (restoredMemory !== null) {
    renderer.restoreFogMemory(restoredMemory);
    showLooks(world.sheet, rememberedLooks(renderer.fogMemory));
  }
  const staticLayer =
    staticObjects !== undefined && loaded !== null && simHeld !== null
      ? bindStaticLayer(
          renderer,
          {
            placements: loaded.objects.placements,
            byPlacement: staticObjects.byPlacement,
            roads: loaded.roads,
          },
          stagedSave === null
            ? {
                kind: 'fresh',
                placementByEntity: hosted.placements.harvestablePlacements,
                pooledPlacements: hosted.placements.pooledPlacements,
              }
            : { kind: 'restored', placements: simHeld, memory: restoredMemory?.layer ?? undefined },
          host.content,
          () => host.snapshot(),
          2 * terrainGrid.width,
          renderer.fogSight,
        )
      : null;

  const loadObjects =
    ir === null
      ? undefined
      : (objects: MapObjectsData) =>
          pack !== null
            ? pack.mapObjects(app.renderer, objects, ir, world.elevation)
            : loadMapObjects(objects, ir, world.elevation, renderer.brightnessField());
  const landscapes =
    host.missions !== undefined && ir !== null
      ? bindScriptLandscapes(
          host,
          renderer,
          staticObjects?.byPlacement ?? new Map(),
          await loadScriptLandscapeSprites(
            host.missions,
            ir,
            world.elevation,
            renderer.brightnessField(),
            loadObjects,
          ),
          world.groundWaves,
        )
      : null;
  const related = { ir, content: { content: host.content }, params };

  // Averaged from the real texture pages the map's ground lanes point at: the shipped `minimap.pcx` is
  // map-selection card art, not an overview raster. Null without lanes or textures.
  await boot.begin('minimap');
  const groundColours =
    pack !== null
      ? NO_GROUND_COLOURS
      : await loadMapGroundColours(terrainGrid, world.terrain, ir === null ? null : groundMaterials(ir));
  const minimapCells = groundColours.cells;
  renderer.setGroundColours(minimapCells, terrainGrid.width, terrainGrid.height);
  if (groundColours.backdrop !== undefined) renderer.setBackdropColour(groundColours.backdrop);
  renderer.setFootfallGround(mapFootfallGround(terrainGrid, ir?.gfxPatterns ?? []));

  // Every program links before the first frame, so a cold Direct3D compile shows as this step, not as
  // a frozen interface.
  await boot.begin('shaders');
  // The night's programs build their variant writing the lit mask at their first draw, a compile of
  // seconds on Direct3D that would freeze the first night instead of showing as this step.
  await linkWorldPrograms(
    app.renderer,
    world.shaders,
    () =>
      worldCanShowNight(host, {
        pinnedTint: tintParam(params),
        dayNight: session.rules.dayNight ?? DEFAULT_DAY_NIGHT_MODE,
        dayNightShown: readStoredSettings().dayNight,
      }),
    () => boot.begin('nightShaders'),
  );
  await boot.begin('hud');
  let markShown: () => void = () => undefined;
  const shown = new Promise<true>((resolve) => {
    markShown = () => resolve(true);
  });
  const campaign =
    runtime.sharedClock === true || mapId === null ? undefined : campaignForMap(await loadCampaigns(), mapId);
  // A presentation pack's trees have no falling clips of their own.
  const fellingClips =
    pack === null && ir !== null ? await loadFellingClips(ir, host.content.goods) : undefined;
  // A copy a room delivered with its files shows them; any other the files of the map's own source.
  const delivered = world.plan.verifiedMap === undefined ? null : deliveredMapFiles(world.plan.verifiedMap);
  const mapFiles = delivered ?? (mapId === null ? null : mapFileSource(await findMapSource(mapId)));
  const pictures = await mapBriefingPictures(world.briefing, meta?.assets ?? [], mapFiles);
  const assetPictures = mapAssetPictures(meta?.assets ?? [], mapFiles);
  const pageSources: PageSources = {
    texts: world.texts,
    assets: meta?.assets ?? [],
    voices: briefingVoices(world.briefing ?? { pages: [] }),
    groups: world.groups,
  };
  const missionVoices = mapBriefingVoices(world.briefing, mapFiles);
  const mapFilms = mapFilmFiles(meta?.assets ?? [], mapFiles);
  // A house raised as a look the boot did not load (a wonder a seat starts) brings its art then.
  const lookGrowth = bindLookGrowth(world.sheet, () => host.snapshot());
  // What the entry holds for the view, each let go of by a listener of its own. A late edit answer never
  // lands on the renderer of a view that is gone.
  const held = new AbortController();
  for (const release of [pictures.dispose, assetPictures.dispose, () => landscapes?.dispose()])
    held.signal.addEventListener('abort', () => release(), { once: true });
  // The view disposes the camera, so nothing between them may wait and fail.
  const { cameraCtl, initialViewport } = startCamera(world, localPlayer);
  const view = await startGameView({
    swapEntry: swapToEntry,
    ...(campaign === undefined ? {} : { campaign }),
    missionPictureUrl: pictures.url,
    assetPictureUrl: assetPictures.url,
    missionVoices,
    mapFilms,
    app,
    canvas,
    params,
    initialViewport,
    renderer,
    sheet: world.sheet.sheet,
    showLook: (look) => showLooks(world.sheet, [look]),
    ...(fellingClips === undefined ? {} : { fellingClips }),
    ...(loadObjects !== undefined ? { loadMarkerObjects: loadObjects } : {}),
    host,
    driver: runtime.driver,
    ...(runtime.offThreadTickCost !== undefined ? { offThreadTickCost: runtime.offThreadTickCost } : {}),
    ...(runtime.captureSaveFile !== undefined ? { captureSaveFile: runtime.captureSaveFile } : {}),
    ...(runtime.captureReplayFile !== undefined ? { captureReplayFile: runtime.captureReplayFile } : {}),
    ...(runtime.sessionStartedAt === undefined ? {} : { sessionStartedAt: runtime.sessionStartedAt }),
    ...(runtime.replayPlayback === true ? { replayPlayback: true } : {}),
    ...(runtime.recordedRoom === undefined ? {} : { recordedRoom: runtime.recordedRoom }),
    ...(runtime.replayUntilTick === undefined ? {} : { replayUntilTick: runtime.replayUntilTick }),
    ...(runtime.replayedMatch === undefined ? {} : { replayedMatch: runtime.replayedMatch }),
    ...(runtime.replayChat === undefined ? {} : { replayChat: runtime.replayChat }),
    ...(runtime.confirmedMatchEnd === undefined ? {} : { confirmedMatchEnd: runtime.confirmedMatchEnd }),
    ...(runtime.networkSave === undefined ? {} : { networkSave: runtime.networkSave }),
    ...(runtime.sharedClock !== undefined ? { sharedClock: runtime.sharedClock } : {}),
    ...(runtime.onWatchAfterResult === undefined ? {} : { onWatchAfterResult: runtime.onWatchAfterResult }),
    ...(runtime.ranked === undefined ? {} : { ranked: runtime.ranked }),
    seatMaySurrender:
      runtime.sharedClock === true &&
      !isSpectator(session) &&
      hosted.matchRules.participants.includes(localPlayer),
    ...(runtime.playerNickOf === undefined ? {} : { playerNickOf: runtime.playerNickOf }),
    ...(runtime.seatedNickOf === undefined ? {} : { seatedNickOf: runtime.seatedNickOf }),
    ...(runtime.sharedClock === true
      ? {
          playersDecided: () =>
            playersDecidedBeforeEnd(
              people,
              hosted.matchRules.participants,
              (seat) => host.matchOutcome(seat),
              runtime.seatHeld ?? (() => true),
            ),
        }
      : {}),
    ...(runtime.onReturnToMenu !== undefined ? { onReturnToMenu: runtime.onReturnToMenu } : {}),
    ...(runtime.netReadout !== undefined ? { netReadout: runtime.netReadout } : {}),
    ...(runtime.netPanel !== undefined ? { netPanel: runtime.netPanel } : {}),
    ...(runtime.netSignals !== undefined ? { netSignals: runtime.netSignals } : {}),
    ...(runtime.untilStart === undefined ? {} : { onFirstFrameShown: () => markShown() }),
    cameraCtl,
    terrainGrid,
    localPlayer,
    observer: isSpectator(session),
    matchParticipants: hosted.matchRules.participants,
    mapName: localizedMapText((subMap ?? meta)?.title, currentLocale()) ?? null,
    ...(isSpectator(session) || runtime.sharedClock === true
      ? { observerSeats: observerSeats(session, script, currentLocale()) }
      : {}),
    playerColourOf,
    seatTribeOf: (player) => playerTribe({ players: world.seatedPlayers }, player),
    seatNameOf: seatNameMap(session, script, currentLocale(), runtime.seatedNickOf),
    rosterPlayers: script?.players.map((p) => p.player) ?? [],
    relationFlags: script?.relationFlags ?? [],
    ...terrainColourOption(world.terrain),
    ...(minimapCells !== null ? { minimapCellColours: minimapCells } : {}),
    mapSize: { width: terrainGrid.width, height: terrainGrid.height },
    ambientWeather: ambientWeatherFor(
      terrainGrid,
      ir?.gfxPatterns ?? [],
      hosted.seed,
      session.rules.weather ?? DEFAULT_WEATHER_MODE,
    ),
    rulesReadout: rulesReadoutSource(
      session.rules,
      campaign !== undefined
        ? { kind: 'campaign' }
        : {
            kind: runtime.sharedClock === true ? 'room' : 'local',
            multiplayerMap: listedForMultiplayer(meta?.listing.types ?? []),
            roomDefaults: meta?.listing.roomDefaults,
          },
    ),
    weatherMode: session.rules.weather ?? DEFAULT_WEATHER_MODE,
    dayNightMode: session.rules.dayNight ?? DEFAULT_DAY_NIGHT_MODE,
    elevation: world.elevation, // a placement/order click on a lifted hill resolves to the tile drawn there
    onEvents: (events) => {
      lookGrowth(events);
      staticLayer?.onEvents(events);
      landscapes?.onEvents(events);
      runtime.onEvents?.(events);
    },
    ...(staticLayer !== null ? { onFogSight: () => staticLayer.onSight() } : {}),
    ...(staticLayer !== null ? { staticHarvestableSprite: staticLayer.harvestableSpriteOf } : {}),
    ...(loaded !== null && ir !== null && simHeld !== null
      ? { soundScenery: soundScenery(loaded.objects, ir, simHeld) }
      : {}),
    mapText: mapStringLookup(world.texts, currentLocale()),
    // The same strings with their language, so the mission book translates the foreign ones.
    missionText: mapStringLookupWithLang(world.texts, currentLocale()),
    ...(parentSave !== undefined ? { parentSave } : {}),
    ...(stagedSave !== null ? { restoredView: stagedSave.header.view } : {}),
    petNames: givenNames,
    presentation: () => {
      const { memories } = renderer.savedFogMemory();
      const fog = {
        mapId: worldToken,
        seat: localPlayer ?? null,
        memories,
        layer: staticLayer?.memory() ?? null,
      };
      return encodeClientMemory({ fog, names: givenNames.records() });
    },
    ...(runtime.sharedClock
      ? {}
      : {
          prepareSubMission: mapSubMissionLoader(related),
          ...(parentSave !== undefined && mapId !== null
            ? {
                restartSubMission: () =>
                  freshSubMission(related, { mapId, subMapId }, hosted.seed, parentSave),
              }
            : {}),
          validateSavedMap: (save: SaveGame) => validateSavedMap(related, save),
        }),
    worldToken: mapId,
    subMapId,
    mapRulesFingerprint: world.mapRulesFingerprint,
    ...(subMap === null ? {} : { subMapTitle: subMap.title }),
    worldSeed: hosted.seed,
    saveEntrySearch: formatSearch(
      withSubMapParam(sessionSearch(session, script === null ? [] : mapLobbySlots(script)), subMapId),
    ),
    introAtStart: runtime.introAtStart && host.missions === undefined,
    // A sub-map plays its own music, and names itself by its title and description, not the map's
    // mode. The mode mark names the rules a map that is a mode of another plays by; the base map of
    // its modes needs none.
    soundtrack: {
      listed: (subMap === null ? meta?.listing.music : subMap.music) ?? null,
      recordings: recordingIds(meta?.assets ?? []),
      load: mapRecordingLoader(mapFiles),
    },
    modeTitle:
      subMap !== null || meta?.listing.mode?.of === undefined
        ? null
        : (localizedMapText(meta.listing.mode.title, currentLocale()) ?? null),
    missionBriefSource: {
      matchObjectives: briefingMatchObjectives(host.missions),
      page: (id) => briefingPage(world.briefing, pageSources, currentLocale(), id),
      fallback: mapBriefFallback(subMap ?? meta, currentLocale()),
      skirmishGoal:
        !isSpectator(session) && hasEliminationGoal(hosted.matchRules, localPlayer)
          ? messages().hud.skirmishGoal
          : null,
    },
  }).catch((error: unknown) => {
    held.abort();
    throw error;
  });
  view.lifetime.addEventListener('abort', () => held.abort(), { once: true });
  if (runtime.untilStart !== undefined) {
    // Under the card the world's first frame may block for long on first-use graphics work; the room
    // counts this client loaded only once that frame has been shown, so its clock cannot run meanwhile.
    const wasShown = await Promise.race([shown, ended(view.lifetime)]);
    await boot.begin('players');
    await runtime.untilStart(wasShown);
  }
  await boot.finish();
  return view;
}
