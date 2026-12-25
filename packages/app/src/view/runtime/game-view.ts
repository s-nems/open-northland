import type { SceneryObject, SoundStatsView, UiCue, VoiceCall } from '@open-northland/audio';
import { teamSwatch } from '@open-northland/client-shell/accessibility/team-colour';
import { editorReturnEntry, editorReturnOf } from '@open-northland/client-shell/address/editor-address';
import { clearCanvasCursors } from '@open-northland/client-shell/cursors/element';
import { FrameStats } from '@open-northland/client-shell/diag/frame-stats';
import { setReportGameView } from '@open-northland/client-shell/diag/report/view';
import { playFilm } from '@open-northland/client-shell/film/player';
import { filmSoundSource } from '@open-northland/client-shell/page/sound-background';
import {
  createEntryExit,
  createExitLatch,
  type SwapEntry,
} from '@open-northland/client-shell/runtime/entry-exit';
import type { RafLoop } from '@open-northland/client-shell/runtime/raf-loop';
import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { targetSearch } from '@open-northland/client-shell/target-search';
import { setUpdateContinuation } from '@open-northland/client-shell/update/watcher';
import { emblemBuildingType } from '@open-northland/content/building-gfx/emblems';
import type { WorldTribes } from '@open-northland/content/catalog/civilizations';
import { pickerEntries } from '@open-northland/content/catalog/professions';
import { loadGuiArt } from '@open-northland/content/gui/art';
import { loadPlayerPaletteLut } from '@open-northland/content/gui/player-palettes';
import { buildingLabelsFromContent, goodLabelsFromContent } from '@open-northland/content/labels';
import { closedChestGraphics } from '@open-northland/content/map/resources';
import type { LocalizedMapString } from '@open-northland/content/map/strings';
import {
  type BriefingVoiceLoader,
  briefingVoicePlayer,
} from '@open-northland/content/map-source/briefing-voices';
import type { MapFilmFiles } from '@open-northland/content/map-source/films';
import type { FellingClips } from '@open-northland/content/object-gfx/felling-clips';
import type { Campaign, MapText, ScriptMusic } from '@open-northland/data';
import { BUILDING_KIND, FULL_DARKNESS_PCT, jobCanPray, type MapRelationFlag } from '@open-northland/data';
import { currentLocale, formatMessage, mapTextLanguage, messages } from '@open-northland/i18n';
import {
  type DayNightMode,
  DEFAULT_DAY_NIGHT_MODE,
  type SessionDriver,
  type WeatherMode,
} from '@open-northland/lockstep';
import { hasDebugFlag } from '@open-northland/platform/debug-flags';
import {
  floatParam,
  introParam,
  menuSearch,
  tintParam,
  weatherParam,
} from '@open-northland/platform/url-params';
import type {
  DoorBadge,
  ElevationField,
  EntityBounds,
  MapObjectSprite,
  SceneTerrain,
  SpriteSheet,
  WorldEnhancements,
  WorldRenderer,
} from '@open-northland/render';
import {
  fogTileVisible,
  gpuAdapterName,
  hudPeopleOf,
  mapObjectBounds,
  mapObjectPixelHit,
  projectNode,
} from '@open-northland/render';
import {
  adminCommand,
  type Command,
  type Entity,
  entityById,
  type Paper,
  type PlayerCommand,
  playerCommand,
  type SaveGame,
  type ScriptMusicChoice,
  type SimEvent,
  systems,
  type WorldSnapshot,
} from '@open-northland/sim';
import { keyDisplayLabel } from '@open-northland/ui/keybindings';
import { displayViewOf, uiScaleFor } from '@open-northland/ui/layout/ui-scale';
import { createTooltip, TOOLTIP_Z_INDEX } from '@open-northland/ui/parts/tooltip';
import { mountHudDomRoot } from '@open-northland/ui/root';
import { currentDiagGameSession, setDiagGameSession } from '@open-northland/world/diag/session';
import { assistantShortagesOf } from '@open-northland/world/game/assistant-shortages';
import { recordedName, settlerName } from '@open-northland/world/game/character-names/index';
import {
  installPetNames,
  type PetNames,
  petNamesOf,
} from '@open-northland/world/game/character-names/pet-names';
import type { MissionBriefSource } from '@open-northland/world/game/map/mission-brief';
import type { ObserverSeatEntry } from '@open-northland/world/game/match/observer-seats';
import { buildingTitle } from '@open-northland/world/game/names';
import { HUMAN_PLAYER, PRIMARY_TRIBE } from '@open-northland/world/game/rules';
import {
  buildingTypeOf,
  customRulesIn,
  papersRuleEnabled,
  personJobResolver,
  seatPeaceEndTickOf,
} from '@open-northland/world/game/snapshot/index';
import { technologyName, vehicleLabel } from '@open-northland/world/game/technology';
import {
  fixedViewerSeat,
  PLAYERS_SIGHT,
  pickableSeat,
  switchableViewerSeat,
  type ViewerSeat,
} from '@open-northland/world/game/viewer-seat';
import type { OffThreadTickCost, SessionHost } from '@open-northland/world/session/index';
import type { AmbientWeather } from '@open-northland/world-view/ambient-weather';
import { createGoodIconPainter } from '@open-northland/world-view/art/good-art';
import { DRAG_SCROLL_CLASS } from '@open-northland/world-view/camera/drag-capture';
import type { CameraController } from '@open-northland/world-view/camera/index';
import {
  cameraCenteredOnWorld,
  cameraWithWorldAt,
  clientToScreen as clientToScreenPx,
} from '@open-northland/world-view/camera/index';
import { holdWorldOnContextLoss } from '@open-northland/world-view/graphics/context-restore';
import {
  detailModeOf,
  drawnEnhancementsOf,
  enhancementsOf,
} from '@open-northland/world-view/graphics/enhancements';
import { applyWhenWarmed } from '@open-northland/world-view/graphics/shader-warmup';
import { createSignpostMapOverlay } from '@open-northland/world-view/map-overlays/signposts';
import type { MapOverlayControls } from '@open-northland/world-view/map-overlays/toolbar';
import { minimapFeatureOfGoodTypes } from '@open-northland/world-view/minimap/live-objects';
import { minimapPlayerColour } from '@open-northland/world-view/minimap/palette';
import { nodeBounds } from '@open-northland/world-view/picking';
import { makeGhostPlotAt } from '@open-northland/world-view/placement/ghost-plot';
import type { LaidPiece } from '@open-northland/world-view/placement/wall-pieces';
import { mountScriptTints } from '@open-northland/world-view/script/tints';
import { createWeatherFeed } from '@open-northland/world-view/weather-feed';
import { type Application, Container } from 'pixi.js';
import { campaignFailureDialog } from '../../campaign/failure-dialog.js';
import { campaignFilm } from '../../campaign/film.js';
import { campaignLanguage, localizedText } from '../../campaign/locale.js';
import { createCampaignRuntime } from '../../campaign/runtime.js';
import { installSessionInstruments } from '../../diag/instruments.js';
import { createProductSelectionCache } from '../../hud/details-panel/model/settler-work.js';
import { createDiplomacyMap, type DiplomacyMap } from '../../hud/diplomacy-map/index.js';
import type { DiplomacyPanelRow } from '../../hud/dom/diplomacy-window/model.js';
import { createHoverCard } from '../../hud/dom/hover-card.js';
import {
  createMatchResultOverlay,
  keepsPlayingAfterResult,
  type MatchResultOverlay,
  type ReplayOffer,
} from '../../hud/dom/match-result.js';
import { createLinkLostScreen, type LinkLostScreen } from '../../hud/dom/network/link-lost-screen.js';
import { createSystemMenu } from '../../hud/dom/system/menu.js';
import { createHighlightOverlay } from '../../hud/highlights.js';
import { type BuildingHoverContext, buildingHoverModel } from '../../hud/hover-card/building.js';
import type { HoverOwnerContext } from '../../hud/hover-card/owner.js';
import { palisadeHoverModel, wallHovers } from '../../hud/hover-card/palisade.js';
import { type SettlerHoverContext, settlerHoverModel } from '../../hud/hover-card/settler.js';
import { vehicleHoverModel } from '../../hud/hover-card/vehicle.js';
import { type RulesReadoutSource, rulesReadout } from '../../hud/match-rules/model.js';
import { type MinimapHandle, mountMinimap } from '../../hud/minimap/index.js';
import type { NetPanelSource } from '../../hud/network/model.js';
import { snapshotBuildings } from '../../hud/statistics/buildings.js';
import { createDefeatLog } from '../../hud/statistics/result/defeats.js';
import { resultSummarySource } from '../../hud/statistics/result/summary.js';
import { snapshotPeople } from '../../hud/statistics/seat-people.js';
import type { ScreenPoint } from '../../hud/statistics/window.js';
import { seatArmy, seatStandings } from '../../hud/summary/standings.js';
import { type MetSeat, NOTICE_GALLERY_DEBUG_FLAG } from '../../hud/tool-panel/messages/index.js';
import { soundShownNote } from '../../hud/tool-panel/messages/sounds.js';
import { storageLayoutOf } from '../../hud/tool-panel/messages/storage-full.js';
import {
  MEAD_GOOD_ID,
  type ResidentsProjectionContext,
  residentRows,
} from '../../hud/tool-panel/residents/projection.js';
import type { ResidentRow } from '../../hud/tool-panel/residents/rows.js';
import { inGroup } from '../../hud/tool-panel/residents/rows.js';
import { presentationPack } from '../../presentation/pack.js';
import { seatBookingsOf } from '../assistant/bookings.js';
import { assistantCountersSeam } from '../assistant/counters.js';
import { assistantArmorSeam, assistantWeaponSeam } from '../assistant/gear-lines.js';
import { assistantGrantsSeam } from '../assistant/grants.js';
import { createDiplomacyActions } from '../diplomacy-actions.js';
import {
  applyGameSpeed,
  houseLooksFromContent,
  menuEntriesFromContent,
  mountGameToolPanel,
  palisadeToolsOf,
  wallJointsOf,
} from '../game-tool-panel.js';
import { type NetSignalSource, pingColour } from '../map-ping/pings.js';
import { createMapPingSession } from '../map-ping/session.js';
import { mountNetOverlays } from '../net/overlays.js';
import type { NetReadout } from '../net/readout.js';
import { createSeatSurrender } from '../net/surrender.js';
import { createPlacementGates } from '../placement/gates.js';
import {
  amuletArcColours,
  createFogGates,
  diplomacyMapNations,
  diplomacyMetSeats,
  diplomacyPanelRows,
  draughtGlowColours,
  entityAnchor,
  memoBySnapshot,
  messageTargetAnchor,
  storeSharingPartners,
  templeAuraRadius,
  windTrailGoods,
} from '../projections/index.js';
import { mountScriptButtons } from '../script/buttons.js';
import { createScriptEffects } from '../script/effects.js';
import { createScriptFilms, type ScriptFilms } from '../script/films.js';
import { createGroundMarkers, type LoadMarkerObjects } from '../script/ground-markers.js';
import { createScriptMarkers } from '../script/markers.js';
import { heardMusic, type MapSoundtrack, onceMusic } from '../script/music.js';
import { mountScriptNotices } from '../script/notices.js';
import { createScriptPresentation } from '../script/presentation.js';
import { mountScriptQuestions } from '../script/questions.js';
import { createScriptSounds } from '../script/sounds.js';
import { installSpectatorKeys } from '../spectator-keys.js';
import { createShortfallLook } from '../speed-shortfall.js';
import { type ControlGroupMembers, isControlGroupMember } from '../unit-controls/control-groups.js';
import { createUnitControls, type UnitControls } from '../unit-controls/index.js';
import { createWorldHover } from '../world-hover.js';
import { installDebugHandle } from './debug-handle.js';
import { mountDebugOverlays } from './debug-mounts.js';
import { startFrameLoop } from './frame-loop.js';
import { createLiveGameSettings } from './game-live-settings.js';
import { mountGamePresentation } from './game-presentation.js';
import type { GameSettingsRuntime } from './game-settings.js';
import { createHostAnswers } from './host-answers.js';
import { createKnowledgeSource } from './knowledge-source.js';
import { createMissionTexts } from './mission-texts.js';
import { orderAnswerOf } from './order-answer.js';
import { ownRoadSiteAt } from './own-road-sites.js';
import { ownWallPieces } from './own-wall-pieces.js';
import { createPauseHolds } from './pause-holds.js';
import { mountPerfReadout } from './perf-readout.js';
import { createPlaytest } from './playtest.js';
import { trackCanvasPointer } from './pointer-tracker.js';
import { createViewReadModels } from './read-models.js';
import { roadBuiltAt } from './road-nodes.js';
import { createAutosave } from './save-load/autosave.js';
import {
  createSaveLoadSession,
  restoredControlGroups,
  type SavedView,
  type SaveLoadSessionOptions,
  savedView,
} from './save-load/index.js';
import { otherWorldLoader } from './save-load/other-world.js';
import { mountQuickSave } from './save-load/quick-save.js';
import { worldScreenshot, worldThumbnail } from './save-load/thumbnail.js';
import { noteRestartOnLeave } from './settings-restart.js';
import {
  createSubMissions,
  type PrepareSubMission,
  type RestartSubMission,
  replayPlan,
  startReplay,
} from './sub-missions.js';
import { rememberedFog, viewerFog } from './viewer-fog.js';
import { createWorldEventHandler } from './world/events.js';
import { createWorldTeardown } from './world/teardown.js';

/** The assembled world and per-session flags a playable entry (`?map=` or `?scene=`) hands the shared runtime. */
export interface GameViewDeps {
  /** Hands the document to another entry: the menu, a save's world or a sub-mission's map. */
  readonly swapEntry: SwapEntry;
  readonly campaign?: Campaign;
  readonly app: Application;
  readonly canvas: HTMLCanvasElement;
  readonly params: URLSearchParams;
  /** The viewport used to frame the initial camera, before asynchronous HUD mounts can observe a resize. */
  readonly initialViewport: { readonly width: number; readonly height: number };
  /** World renderer with its terrain already set. */
  readonly renderer: WorldRenderer;
  /** Absent in a checkout without decoded content, which leaves the animated worker field empty. */
  readonly sheet?: SpriteSheet;
  /** The falling clips felled trees play; absent, a felled tree gives way to its trunk at once. */
  readonly fellingClips?: FellingClips;
  /** Loads the landscape art of the script's ground markers; absent without decoded content and in a
   *  scene a presentation pack draws, which then shows no ground markers. */
  readonly loadMarkerObjects?: LoadMarkerObjects;
  /** The world as the runtime reads it; the entry owns the simulation behind it. */
  readonly host: SessionHost;
  /** The session this client runs: it decides which ticks run, owns tempo and pause, and is where every
   *  HUD command goes. */
  readonly driver: SessionDriver;
  /** Present when the sim runs on another thread: what the ticks the driver delivered cost. */
  readonly offThreadTickCost?: () => OffThreadTickCost;
  /** Present when the sim runs on another thread: the driver's save capture as file bytes made there. */
  readonly captureSaveFile?: SaveLoadSessionOptions['captureSaveFile'];
  /** Present when the sim runs on another thread: the session's replay capture as file bytes made
   *  there. A session playing a recording back keeps none. */
  readonly captureReplayFile?: SaveLoadSessionOptions['captureReplayFile'];
  /** When the running session began, which keys and names its replay slot; absent, the first capture
   *  stamps it. */
  readonly sessionStartedAt?: number;
  /** A playback's recording end: the watch shows the played ticks against it. */
  readonly replayUntilTick?: number;
  /** The session plays a recording back: no autosave writes a watched state into the save list. */
  readonly replayPlayback?: boolean;
  /** True when the clock is shared with other clients: the menus and sheets that hold a local game
   *  paused hold nothing, and a file cannot be loaded over the shared world. */
  readonly sharedClock?: boolean;
  readonly confirmedMatchEnd?: () => number | null;
  readonly onReturnToMenu?: () => void;
  /** A relayed session's connection figures for the overlays; omitted in a local session. */
  readonly netReadout?: () => NetReadout | null;
  /** A relayed session's network panel feed: mounts the network window, its hotkey and menu button,
   *  the status line and the chat log, and drives the speed segments from the room's clock. Omitted
   *  in a local session. */
  readonly netPanel?: NetPanelSource;
  /** A relayed session's ping link to the local seat's allies; omitted in a local session, which has
   *  nobody to ping. */
  readonly netSignals?: NetSignalSource;
  readonly parentSave?: SaveGame;
  /** The loaded save's `view` header, whose control groups return when the same seat loads it. */
  readonly restoredView?: unknown;
  /** The presentation memory a save keeps (the viewer's fog memory and given names); the entry
   *  restores it. */
  readonly presentation?: () => string | null;
  /** The names the player gives in this world, starting from what its save kept; absent, it starts
   *  with none. */
  readonly petNames?: PetNames;
  readonly prepareSubMission?: PrepareSubMission;
  readonly restartSubMission?: RestartSubMission;
  readonly validateSavedMap?: (save: SaveGame) => Promise<void>;
  readonly cameraCtl: CameraController;
  readonly terrainGrid: SceneTerrain;
  /** typeId to minimap ground colour; without it the minimap keeps its flat-tint default. */
  readonly terrainColour?: (typeId: number) => number | undefined;
  /** Per-cell minimap ground colours from a decoded map's baked ground lanes, preferred over the typeId palette. */
  readonly minimapCellColours?: Uint32Array;
  /** Map bounds in cells; half-cell consumers derive the 2x node bounds from it. */
  readonly mapSize: { readonly width: number; readonly height: number };
  /** Ambient weather for a map that authors none; absent, the sky stays as the map wrote it. */
  readonly ambientWeather?: AmbientWeather | null;
  /** The match's weather rule; `off` draws no weather whatever the player's setting. */
  readonly weatherMode?: WeatherMode;
  /** The match's day and night rule. */
  readonly dayNightMode?: DayNightMode;
  /** The rules the match plays by, which the game menu shows; absent for a world no lobby set up. */
  readonly rulesReadout?: RulesReadoutSource;
  /** Terrain-height field, so clicks on lifted hills resolve to the tile drawn there. */
  readonly elevation?: ElevationField;
  /** The static quad still drawing a harvestable the sprite pool skips, so a click on a virgin tree or
   *  deposit hit-tests its real sprite. Absent (a scene world), every node is pool-drawn. */
  readonly staticHarvestableSprite?: (entity: number) => MapObjectSprite | undefined;
  /** The map's placed objects the sim holds no entity for, which the object ambience sounds; absent (a
   *  scene world), only the sim's resource nodes do. Read once. */
  readonly soundScenery?: Iterable<SceneryObject>;
  /** The controlled seat (`?player=N`): fog perspective, selection and orders, placement ownership, HUD economy. */
  readonly localPlayer?: number;
  /** Owner slot to its roster tribe, stamping the buildings a seat places and the admin panel's spawns.
   *  Default {@link PRIMARY_TRIBE} for every seat. */
  readonly seatTribeOf?: (player: number) => number;
  /** The civilizations this world fields - the tribes whose art the sheet loaded. */
  readonly tribes?: WorldTribes;
  /** Spectator session: no fog view, every player's entities pickable, and the HUD's command seam a
   *  no-op, so a selection can inspect but never re-task. */
  readonly observer?: boolean;
  /** Hands a shared session's seat back to the room once its player watches instead. */
  readonly onWatchAfterResult?: () => void;
  /** Whether a shared session's seat is one its match can defeat, which the system menu then offers to
   *  surrender. */
  readonly seatMaySurrender?: boolean;
  /** The seats a spectator may watch one at a time, which mounts the seat picker and starts
   *  the view on the whole map with nobody's figures; absent, a spectator keeps `localPlayer`'s. */
  readonly observerSeats?: readonly ObserverSeatEntry[];
  /** Owner slot to team-colour slot for player-coloured HUD bits. Default identity. */
  readonly playerColourOf?: (player: number) => number;
  /** Owner slot to the seat's name in play (`seatNameMap`), which the HUD prefers over the slot id.
   *  Names stay as authored: machine-translated names read badly, so the diplomacy window, the stats
   *  panel and the HUD all show the map's own. */
  readonly seatNameOf?: (player: number) => string | undefined;
  /** A relayed session's nick of the person who played a seat, which the result's ranking prefers. */
  readonly playerNickOf?: (player: number) => string | undefined;
  /** The seats that play the match, which the result's summary lists; absent, the ranked seats and
   *  the local one. */
  readonly matchParticipants?: readonly number[];
  /** The map's name in the player's language, which the result's summary heads with. */
  readonly mapName?: string | null;
  /** A relayed session's nick of the person sitting a seat now, which the spectator's seat names lead with. */
  readonly seatedNickOf?: (player: number) => string | undefined;
  /** A shared session's word that the match is over for its people while the others play on; the
   *  result opens then for everyone, a winner and a watcher too, rather than at the match's end. */
  readonly playersDecided?: () => boolean;
  /** The map roster's player slots; the diplomacy window lists the discovered ones. Default empty. */
  readonly rosterPlayers?: readonly number[];
  /** The map's `[playermisc]` relation rows, which hide players from the diplomacy window or its
   *  stance buttons. */
  readonly relationFlags?: readonly MapRelationFlag[];
  /** The map's own string by id: the tribute descriptions, the goal texts, the info lines and the
   *  names a map gives its settlers. */
  readonly mapText?: (stringId: number) => string | undefined;
  /** The same strings with the language each read in, so the mission book translates the ones the
   *  reader's language does not carry. Absent for a scene, whose strings are the app's own. */
  readonly missionText?: (stringId: number) => LocalizedMapString | undefined;
  /** Extra per-frame hook after the standard updates. */
  readonly onFrame?: (snapshot: WorldSnapshot) => void;
  /** Called each frame right after the renderer takes the viewer's fog, before anything draws. */
  readonly onFogSight?: () => void;
  /** Once, when the frame after this view's first drawn one begins: the display shows the world. */
  readonly onFirstFrameShown?: () => void;
  /** Sim events from the frame's step(s), delivered before the renderer draws. Skipped on frames that did not step. */
  readonly onEvents?: (events: readonly SimEvent[]) => void;
  /** Load the art of a building look the placement tool holds, which the sheet may not draw yet. */
  readonly showLook?: (look: number) => void;
  /** The entry's world identity for save headers: the decoded map id, or `scene:<id>`. Omitted, saves
   *  carry no world token and only load back into another tokenless world. */
  readonly worldToken?: string | null;
  /** The sub-map of the `worldToken` map the world plays, for save headers; absent or null for its
   *  main map. */
  readonly subMapId?: string | null;
  /** The rules fingerprint of the map the world was built from, for save headers; absent or null for
   *  a world with none. */
  readonly mapRulesFingerprint?: string | null;
  /** That sub-map's title, which names its saves in the list. */
  readonly subMapTitle?: MapText;
  /** The world seed, which with `worldToken` names the playthrough a save belongs to. */
  readonly worldSeed?: number;
  readonly saveEntrySearch?: string;
  readonly networkSave?: Pick<SaveLoadSessionOptions, 'sessionMetadata'>;
  /** Where the mission book's pages and goals come from; omitted, the book shows nothing. */
  readonly missionBriefSource?: MissionBriefSource;
  readonly missionPictureUrl?: (file: string) => string | null;
  /** Where a picture asset of the map shows from, by asset id; absent, a question shows no picture. */
  readonly assetPictureUrl?: (asset: string) => string | null;
  /** The map's spoken briefing lines; omitted, the book speaks none. */
  readonly missionVoices?: BriefingVoiceLoader;
  /** The map's films its rules and book play; omitted, the world plays none. */
  readonly mapFilms?: MapFilmFiles;
  /** Open the mission book as the session starts, the original's mission briefing; the entry decides
   *  (a fresh world, and no `?intro=off`). */
  readonly introAtStart?: boolean;
  /** The map's music and recordings; omitted, the world plays no music. */
  readonly soundtrack?: MapSoundtrack;
  /** The localized name of the mode the played map is; omitted or null for a map that is no mode. */
  readonly modeTitle?: string | null;
}

export interface GameViewHandle {
  /** Stop the frame loop and remove this session's HUD overlays. Idempotent. */
  destroy(): void;
  /** Aborted by {@link destroy}, including the teardown a sub-mission swap runs, so a document-level
   *  binding made for this world can end with it. */
  readonly lifetime: AbortSignal;
  /** Order through the HUD's own path, the ordered settlers' answer included: a scene stage's orders. */
  issue(command: PlayerCommand): void;
  /** The sound driver's running one-shot counts, or null when this session plays no sound. */
  soundStats(): SoundStatsView | null;
  /** The view a save would record (the control groups), for a rebuilt world of the same game to restore. */
  viewState(): SavedView | null;
  /** The presentation memory a save would record, for the same. */
  presentation(): string | null;
}

const PAUSE_HOLDER_MENU = 'menu';
const PAUSE_HOLDER_QUICKLOAD = 'quickload';
const PAUSE_HOLDER_MISSION = 'mission';
const PAUSE_HOLDER_QUESTION = 'question';
const PAUSE_HOLDER_VERDICT = 'verdict';
const PAUSE_HOLDER_DIPLOMACY = 'diplomacy';
const PAUSE_HOLDER_DIPLOMACY_MAP = 'diplomacyMap';
const NO_PAPERS: readonly Paper[] = [];
const NO_RESIDENTS: readonly ResidentRow[] = [];
/** Above the world layers, below the HUD plane the tool panel and the minimap share. */
const SCRIPT_OVERLAY_Z = 900;
/** The ship-water warning chip stacks over the other cursor chips, so a hover tip never hides it. */
const SHIP_WATER_TIP_Z_INDEX = TOOLTIP_Z_INDEX + 1;

/** Mount the standard in-game HUD over the assembled world and start the session's frame loop. */
export async function startGameView(deps: GameViewDeps): Promise<GameViewHandle> {
  // Before anything can read or save a name: no name outlives the world it was given in.
  installPetNames(deps.petNames ?? petNamesOf());
  const { app, canvas, params, renderer, host, driver, cameraCtl } = deps;
  const localPlayer = deps.localPlayer ?? HUMAN_PLAYER;
  // Shared players start on their own seat and may switch to observation after a result.
  let watching = deps.observer === true;
  const switchableSeat =
    deps.observerSeats === undefined ? null : switchableViewerSeat(watching ? PLAYERS_SIGHT : localPlayer);
  const viewer: ViewerSeat = switchableSeat ?? fixedViewerSeat(localPlayer);
  /** The seat a read needing one answers for; watching the whole map reads as the fallback seat. */
  const viewerPlayer = (): number => viewer.seat() ?? localPlayer;
  const sightSeats = (deps.observerSeats ?? []).map((entry) => entry.player);
  const fogViewOf = viewerFog(host, viewer, sightSeats, deps.mapSize);
  const rememberedFogOf = rememberedFog(host, sightSeats, () => watching);
  const seatTribeOf = deps.seatTribeOf ?? ((): number => PRIMARY_TRIBE);
  const sharedClock = deps.sharedClock === true;
  // A relay refuses a tempo past its cap, so a shared clock keeps the original's three.
  const devSpeeds = import.meta.env.DEV && !sharedClock;
  const netReadout = deps.netReadout ?? ((): null => null);

  // Installed before the HUD mounts so the system menu sees an active recording.
  const profile = installSessionInstruments(host, params);

  let loop: RafLoop | null = null;
  let systemMenu: ReturnType<typeof createSystemMenu> | null = null;
  let linkLost: LinkLostScreen | null = null;
  const cleanup: (() => void)[] = [];
  cleanup.push(() => clearCanvasCursors(canvas));
  let verdict: MatchResultOverlay | null = null;
  let destroyed = false;
  const lifetime = new AbortController();
  const worldHeld = holdWorldOnContextLoss(canvas, app, () => host.tick, lifetime.signal);
  const teardownWorld = createWorldTeardown({
    app,
    canvas,
    renderer,
    cameraCtl,
    disposeSession: () => destroy(),
  });
  // Bound once the unit controls exist; a save taken before then records no view.
  let controlGroupMembers: (() => ControlGroupMembers) | null = null;
  const viewState = (): SavedView | null => {
    if (controlGroupMembers === null) return null;
    const seat = pickableSeat(viewer);
    const snapshot = host.snapshot();
    return savedView(seat, controlGroupMembers(), (id) => isControlGroupMember(snapshot, id, seat));
  };
  const presentationMemory = (): string | null => deps.presentation?.() ?? null;
  const exit = createExitLatch();
  // Bound once the HUD plane mounts; until then no film holds anything back.
  let scriptFilms: ScriptFilms | null = null;
  const saveLoad = createSaveLoadSession({
    exit,
    holdsBack: () => scriptFilms?.holding() === true,
    ...deps.networkSave,
    viewState,
    presentation: presentationMemory,
    captureSave: (options) => driver.captureSave(options),
    ...(deps.captureSaveFile !== undefined ? { captureSaveFile: deps.captureSaveFile } : {}),
    ...(deps.captureReplayFile !== undefined ? { captureReplayFile: deps.captureReplayFile } : {}),
    host,
    worldToken: deps.worldToken ?? null,
    subMapId: deps.subMapId ?? null,
    mapRulesFingerprint: deps.mapRulesFingerprint ?? null,
    ...(deps.subMapTitle === undefined ? {} : { worldTitle: deps.subMapTitle }),
    worldSeed: deps.worldSeed ?? null,
    ...(deps.sessionStartedAt === undefined ? {} : { sessionStartedAt: deps.sessionStartedAt }),
    captureThumbnail: () => worldThumbnail(renderer, app.screen.width),
    ...(deps.saveEntrySearch !== undefined ? { entrySearch: deps.saveEntrySearch } : {}),
    loadOtherWorld: otherWorldLoader(teardownWorld, deps.swapEntry, deps.validateSavedMap),
    ...(deps.parentSave !== undefined ? { parent: deps.parentSave } : {}),
    // A shared clock is nobody's to hold: the save dialog and the overlays above pause nothing.
    setPaused: (paused) => {
      if (!sharedClock) driver.setPaused(paused);
    },
    isPaused: () => driver.paused,
  });
  // A local world carries over a reload into a new release; a relayed one lives on the relay.
  if (!sharedClock && deps.worldToken !== undefined && deps.worldToken !== null) {
    // A rule's film holds events no save keeps, so the reload waits for its end.
    setUpdateContinuation(() =>
      (scriptFilms?.opened() ?? Promise.resolve()).then(() => saveLoad.stageForReload()),
    );
    cleanup.push(() => setUpdateContinuation(null));
  }
  // Each overlay that holds the sim paused holds under its own key, so none can release another's.
  const pauseHolds = createPauseHolds(saveLoad, !sharedClock);
  const holdPause =
    (owner: string) =>
    (held: boolean): void => {
      if (held) pauseHolds.hold(owner);
      else pauseHolds.release(owner);
    };
  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    lifetime.abort();
    const errors: unknown[] = [];
    for (const dispose of [
      () => loop?.stop(),
      () => systemMenu?.dispose(),
      ...cleanup.splice(0).reverse(),
      () => verdict?.dispose(),
      () => cameraCtl.dispose(),
    ]) {
      try {
        dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    // Leaving the debug seams set would pin this world, renderer and stats for the document's lifetime.
    if (window.__opennorthland?.host === host) delete window.__opennorthland;
    if (currentDiagGameSession()?.host === host) setDiagGameSession(null);
    if (errors.length > 0) throw new AggregateError(errors, 'Game view cleanup failed');
  };
  const leaveWorld = createEntryExit({
    teardown: teardownWorld,
    swap: deps.swapEntry,
    before: () => {
      if (!sharedClock) driver.setPaused(true);
      return saveLoad.recordOnLeave();
    },
  });
  const onReturnToMenu = deps.onReturnToMenu;
  const quitToMenu = (): void => {
    if (!exit.claim()) return;
    if (onReturnToMenu !== undefined) {
      void saveLoad.recordOnLeave().then(() => {
        destroy();
        onReturnToMenu();
      });
      return;
    }
    const search = new URLSearchParams(menuSearch());
    if (deps.campaign !== undefined) {
      search.set('menu', 'campaign');
      search.set('campaign', deps.campaign.id);
    }
    leaveWorld(`?${search}`);
  };
  // A local match started from the editor leads back to it; no shared one ever does. It records like
  // any local match, and the way back writes the recording as the way to the menu does.
  const editorReturn = sharedClock ? null : editorReturnOf(params);
  const replayStart = sharedClock ? null : replayPlan(params, deps.parentSave, deps.restartSubMission);
  const replay: ReplayOffer | undefined =
    replayStart === null
      ? undefined
      : { scope: replayStart.scope, start: () => startReplay(replayStart, exit, leaveWorld) };

  try {
    const storedSettings = readStoredSettings();
    renderer.setSelectionStyle(storedSettings.selectionStyle);
    renderer.setHoverOutline(storedSettings.hoverOutline);
    renderer.setGroupNumbersShown(storedSettings.groupNumbers);
    renderer.setDetailMode(detailModeOf(storedSettings.distantDetail));
    // `?uiscale` pins an absolute HUD scale for reproducible diagnostics; only a positive value pins.
    const uiScaleParam = floatParam(params, 'uiscale', 0);
    const pinnedUiScale = uiScaleParam > 0 ? uiScaleParam : null;
    const uiscale =
      pinnedUiScale ??
      uiScaleFor(
        displayViewOf(deps.initialViewport.width, deps.initialViewport.height),
        storedSettings.uiScaleFactor,
      );

    const lang = currentLocale();
    const pack = presentationPack(params);
    // Input owners share this stable object, updated in place by the in-game settings page.
    const keyBindings = { ...storedSettings.keyBindings };
    const frameStats = new FrameStats();
    cleanup.push(
      setReportGameView({
        screenshot: (maxWidth, quality) => worldScreenshot(renderer, app.screen.width, maxWidth, quality),
        frames: () => frameStats.report(),
        worldToken: saveLoad.worldToken,
        seed: saveLoad.worldSeed,
      }),
    );

    renderer.setDraughtGlowColours(draughtGlowColours(host.content.goods));
    renderer.setAmuletArcColours(amuletArcColours(host.content.goods));
    renderer.setWindTrailGoods(windTrailGoods(host.content.goods));

    // A checkout without a decoded sound bank degrades to silence.
    const weatherAllowed = deps.weatherMode !== 'off';
    const soundDriver = await mountGamePresentation(
      params,
      renderer,
      host.content.jobs,
      deps.soundtrack,
      lifetime.signal,
      weatherAllowed,
    );
    cleanup.push(() => soundDriver?.close());
    if (deps.soundScenery !== undefined) soundDriver?.setLandscapeScenery(deps.soundScenery);
    // The HUD's click feedback, played straight from the input event rather than through the sim.
    const uiCue = (cue: UiCue): void => soundDriver?.cue(cue);

    // Long-lived consumers close over these predicates; the frame loop refreshes them via `setFrame`.
    const fogGates = createFogGates();

    const placementGates = createPlacementGates(host, fogGates, localPlayer);
    cleanup.push(() => placementGates.dispose());
    const wallJoints = wallJointsOf(host);
    // Read once per wall layout and seat: the stone wall tool asks on every frame it is held.
    let wallPieces: { layout: string; owner: number; pieces: readonly LaidPiece[] } | null = null;
    const wallPiecesFor = (snapshot: WorldSnapshot, owner: number): readonly LaidPiece[] => {
      const layout = host.palisadeLayoutVersion();
      if (wallPieces?.layout !== layout || wallPieces.owner !== owner) {
        wallPieces = { layout, owner, pieces: ownWallPieces(snapshot, owner, wallJoints) };
      }
      return wallPieces.pieces;
    };
    const {
      canPlaceAt,
      canPlaceSignpostAt,
      canPlacePalisadeAt,
      palisadeBuiltAt,
      palisadeAnswersKey,
      palisadeGateProbe,
      palisadeGateSites,
      canPlaceRoadAt,
      roadAnswersKey,
    } = placementGates;
    const roadNodeWidth = nodeBounds(deps.mapSize).width;
    const roadBuiltHere = (col: number, row: number): boolean =>
      roadBuiltAt(host.snapshot(), roadNodeWidth, col, row);

    // Assigned right after the tool panel mounts: stage order is draw order, and the minimap window
    // draws over the strip's lower buttons on a short screen.
    let minimap: MinimapHandle | undefined;
    // Stands on the minimap, so it mounts after it; the panel and the minimap's button reach it here.
    let diplomacyMap: DiplomacyMap | undefined;
    let toggleMapPing: (() => void) | undefined;
    const mapPing =
      deps.netSignals === undefined
        ? undefined
        : createMapPingSession({
            source: deps.netSignals,
            bindings: keyBindings,
            canvas,
            seat: () => (watching ? null : localPlayer),
            roster: deps.rosterPlayers ?? [],
            stance: (from, to) => host.diplomacyStance(from, to),
            nodes: nodeBounds(deps.mapSize),
            colourSlot: (seat) => deps.playerColourOf?.(seat) ?? seat,
            minimap: () => minimap,
            toolHeld: () => toolPanel.claimPointer(),
            callOffTools: () => toolPanel.controller.cancelAllHeld(),
            rang: () => soundDriver?.notify('signal'),
            refused: () => uiCue('fail'),
            now: () => performance.now(),
          });
    if (mapPing !== undefined) cleanup.push(mapPing.dispose);

    // Client coords, null off-canvas. Tracked persistently so the frame loop reads it instead of probing
    // the sim on every mousemove.
    const pointerAt = trackCanvasPointer(canvas, lifetime.signal);

    // A spectator, and a seat the sim refuses as a defeated one, drop every HUD command here. Setup
    // commands enqueue on the world's builder.
    const readOnly = (): boolean => watching || host.seatOrdersRefused(localPlayer);
    /** Why the HUD issues no orders, which its standing line says; null while it does. */
    const ordersRefusal = (): string | null => {
      const copy = messages().hud;
      if (deps.observer !== true && host.seatOrdersRefused(localPlayer)) return copy.ordersRefusedDefeated;
      return watching ? copy.ordersRefusedWatching : null;
    };
    // A watcher keeps the seat it follows.
    const startWatching = (): void => {
      watching = true;
      switchableSeat?.watch(PLAYERS_SIGHT);
    };
    // A trusted command has no wire: a shared session drops it rather than hand it to the relay, and
    // a playback refuses it whole: its recording alone decides what applies, and a submitted one
    // would crash the session's clock.
    const issueTrusted = (command: Command): void => {
      if (!sharedClock && deps.replayPlayback !== true) driver.submit(adminCommand(command));
    };
    const playtest = createPlaytest({
      params,
      sharedClock,
      readOnly: () => readOnly() || lifetime.signal.aborted,
      tick: () => host.tick,
      submit: issueTrusted,
      saveLoad,
    });
    const issueCommand = (command: PlayerCommand): void => {
      if (readOnly()) {
        uiCue('fail');
        return;
      }
      driver.submit(playerCommand(localPlayer, command));
      // The ordered settlers answer at once, as in the original, whatever the sim then makes of the order.
      const answer = orderAnswerOf(command);
      if (answer !== null) soundDriver?.respond(answer);
    };

    const goodLabelByType = goodLabelsFromContent(host.content);
    const answers = createHostAnswers(host, seatTribeOf, viewer.seat);
    cleanup.push(() => answers.dispose());
    // A delivered page must follow restored chapters even before the first cached answer lands.
    await answers.askMissionBriefing();
    const { diplomacyView, buildAvailability } = answers;
    const nationEmblemType = emblemBuildingType(host.content.buildings);
    const goodIdByType = new Map(host.content.goods.map((good) => [good.typeId, good.id]));
    const mapText = deps.mapText ?? ((): undefined => undefined);
    const missionTexts = createMissionTexts({
      source: deps.missionBriefSource,
      world: {
        tick: () => host.tick,
        status: () => host.missionStatus(),
        outcome: () => host.matchOutcome(viewerPlayer()),
        viewer: viewer.seat,
      },
      mapText,
      missionText: deps.missionText,
      language: lang,
    });
    cleanup.push(missionTexts.dispose);
    const mission = missionTexts.mission;
    const diplomacyRows = (): readonly DiplomacyPanelRow[] =>
      diplomacyPanelRows(diplomacyView, {
        localPlayer: viewerPlayer(),
        rosterPlayers: deps.rosterPlayers ?? [],
        observer: viewer.wholeMap(),
        goodLabelOf: (goodType) => goodLabelByType.get(goodType),
        goodIdOf: (goodType) => goodIdByType.get(goodType),
        houseLabelOf: (house) => {
          const e = entityById(host.snapshot(), house);
          const type = e === undefined ? undefined : buildingTypeOf(e);
          return type === undefined ? undefined : buildingTitle(host.content, type);
        },
        ...(deps.mapText !== undefined ? { mapText: deps.mapText } : {}),
        tribeOf: seatTribeOf,
        canPay: !readOnly(),
        canDeclare: !readOnly(),
        ...(deps.relationFlags !== undefined ? { relationFlags: deps.relationFlags } : {}),
        ...(deps.seatNameOf !== undefined ? { seatNameOf: deps.seatNameOf } : {}),
        ...(deps.playerColourOf !== undefined ? { playerColourOf: deps.playerColourOf } : {}),
      });
    const metSeats = (): readonly MetSeat[] =>
      diplomacyMetSeats(diplomacyView, {
        localPlayer: viewerPlayer(),
        rosterPlayers: deps.rosterPlayers ?? [],
        observer: viewer.wholeMap(),
        ...(deps.relationFlags !== undefined ? { relationFlags: deps.relationFlags } : {}),
      });
    const sharingPartners = memoBySnapshot(
      () =>
        storeSharingPartners(diplomacyView, {
          localPlayer: viewerPlayer(),
          rosterPlayers: deps.rosterPlayers ?? [],
          observer: viewer.wholeMap(),
          ...(deps.relationFlags !== undefined ? { relationFlags: deps.relationFlags } : {}),
          ...(deps.seatNameOf !== undefined ? { seatNameOf: deps.seatNameOf } : {}),
          ...(deps.playerColourOf !== undefined ? { playerColourOf: deps.playerColourOf } : {}),
        }),
      () => viewer.version(),
    );
    // The unit controls mount after the panel and the minimap, so a note's Select and a minimap order
    // reach them through these slots.
    let selectEntity: ((id: number) => void) | null = null;
    let unitSelection: Pick<
      UnitControls,
      'select' | 'selectedIds' | 'selectionVersion' | 'ownWallsAt' | 'panelModelContext'
    > | null = null;
    const NO_SELECTION: ReadonlySet<number> = new Set();
    const NO_SEATS: readonly number[] = [];
    const meadGood = host.content.goods.find((good) => good.id === MEAD_GOOD_ID)?.typeId;
    // What each worker is set to make, read through the unit controls' panel context once they mount.
    let residentsProducts: ResidentsProjectionContext['products'];
    const residentsFor = memoBySnapshot(
      (snapshot: WorldSnapshot) => {
        const seat = viewer.seat();
        return seat === null
          ? NO_RESIDENTS
          : residentRows(snapshot, {
              localPlayer: seat,
              content: host.content,
              mapText,
              meadGood,
              products: residentsProducts,
            });
      },
      // A worker's products wait on the technology answers and the controls' mount, which a paused
      // snapshot would otherwise never relist for.
      () => viewer.version() + answers.versions.technology() + Number(residentsProducts !== undefined),
    );
    const personJobOf = personJobResolver(host.content);
    const standingsFor = memoBySnapshot((snapshot: WorldSnapshot) =>
      seatStandings(snapshot, sightSeats, (seat) => host.matchOutcome(seat), personJobOf),
    );
    const assistantBookingsFor = memoBySnapshot(
      (snapshot: WorldSnapshot) => seatBookingsOf(snapshot, viewer.seat()),
      () => viewer.version(),
    );
    const assistantTip = createTooltip();
    const goodIcons = createGoodIconPainter(pack, host.content);
    cleanup.push(() => assistantTip.destroy());
    // The held ship workshop's "no ship water here" chip, raised at the cursor by the frame loop while
    // the ghost sits on a spot whose coast builds no ships.
    const shipWaterTip = createTooltip({ zIndex: SHIP_WATER_TIP_Z_INDEX });
    cleanup.push(() => shipWaterTip.destroy());
    let escapeClaimed: (() => boolean) | null = null;
    let overviewPress: UnitControls['overviewPress'] | null = null;
    // Assigned once every HUD part it hides has mounted.
    let toggleHud: (() => void) | null = null;
    let revealOn = false;
    let hudHidden = false;
    // The DOM plane the redesigned HUD regions mount on; it scales with the Pixi parts.
    const hudDom = mountHudDomRoot(uiscale);
    cleanup.push(() => hudDom.dispose());
    const quickSave = mountQuickSave(hudDom.element, {
      ...saveLoad,
      forcePause: () => pauseHolds.hold(PAUSE_HOLDER_QUICKLOAD),
      releaseForcedPause: () => pauseHolds.release(PAUSE_HOLDER_QUICKLOAD),
    });
    cleanup.push(() => quickSave.dispose());
    // The script's highlights: the HUD parts mark their controls here, the script presentation shows them.
    const dragScrolling = (): boolean => document.body.classList.contains(DRAG_SCROLL_CLASS);
    const highlights = createHighlightOverlay({ scale: () => hudDom.currentScale(), dragScrolling });
    cleanup.push(() => highlights.dispose());
    // The system bar's debug corner: the frame-rate counter and the debug tools' toggle stand here.
    const barLead = document.createElement('div');
    const vehicleSiteTypes = new Set(
      host.content.buildings.filter((b) => b.kind === BUILDING_KIND.vehicle).map((b) => b.typeId),
    );
    const modalOpen = (): boolean =>
      systemMenu?.isOpen() === true || linkLost?.isOpen() === true || verdict?.isOpen() === true;
    // A restored save can ask for its pending campaign film while the view still mounts; a film's
    // sound follows the live settings, which mount later in this body.
    let settingsMounted: (settings: GameSettingsRuntime) => void = () => undefined;
    const mountedSettings = new Promise<GameSettingsRuntime>((resolve) => {
      settingsMounted = resolve;
    });
    const missionVoice =
      soundDriver === null || deps.missionVoices === undefined
        ? undefined
        : briefingVoicePlayer(
            deps.missionVoices,
            soundDriver,
            storedSettings.narrationRate,
            (narrationRate) => patchStoredSettings({ narrationRate }),
          );
    const films = createScriptFilms({
      files: deps.mapFilms,
      plane: hudDom.element,
      clock: sharedClock ? 'shared' : deps.replayPlayback === true ? 'replay' : 'single',
      showBriefings: introParam(params),
      seat: viewer.seat,
      language: () => mapTextLanguage(currentLocale()),
      sound: mountedSettings.then((settings) => filmSoundSource(settings)),
      ...(soundDriver === null ? {} : { silenceMusic: () => soundDriver.silenceMusic() }),
      stopNarration: () => missionVoice?.stop(),
      pauses: pauseHolds,
      suspendVerdict: (suspended) => verdict?.setSuspended('film', suspended),
      signal: lifetime.signal,
    });
    scriptFilms = films;
    const summarySeats = (): readonly number[] =>
      deps.matchParticipants ??
      [...new Set([...host.matchRanking().map((rank) => rank.player), localPlayer])].sort((a, b) => a - b);
    /** Whether every seat's statistics may show: no person still plays the match on whom another seat's
     *  figures could help. A game on one machine has only its own player; a shared one waits for every
     *  seat's verdict or every person's. Once over, it stays over. */
    let statisticsOpen = !sharedClock;
    const matchOver = (): boolean => {
      if (statisticsOpen) return true;
      const seats = summarySeats();
      statisticsOpen =
        deps.playersDecided?.() === true ||
        (seats.length > 0 && seats.every((seat) => host.matchOutcome(seat) !== 'undecided'));
      return statisticsOpen;
    };
    const seatName = (seat: number): string =>
      deps.playerNickOf?.(seat) ??
      deps.seatNameOf?.(seat) ??
      formatMessage(messages().hud.matchRankSeat, { n: seat + 1 });
    const seatColour = (player: number): number =>
      minimapPlayerColour(teamSwatch(deps.playerColourOf?.(player) ?? player));
    const toolPanel = await mountGameToolPanel({
      highlights,
      settlerName: (entity) => settlerName({ jobs: host.content.jobs, mapText }, entity),
      app,
      canvas,
      plane: hudDom.element,
      barLead,
      camera: () => cameraCtl.camera(),
      cameraGestures: cameraCtl.gestures,
      enqueue: issueCommand,
      ...(sharedClock ? {} : { enqueueTrusted: issueTrusted }),
      assistant: {
        counters: assistantCountersSeam(host, viewer.seat, issueCommand, !readOnly()),
        switches: assistantGrantsSeam(host, host.content, viewer.seat, issueCommand, !readOnly()),
        weapons: assistantWeaponSeam(host, viewer.seat, issueCommand, !readOnly()),
        armor: assistantArmorSeam(host, viewer.seat, issueCommand, !readOnly()),
        bookings: () => assistantBookingsFor(host.snapshot()),
        shortages: () => assistantShortagesOf(host.snapshot(), host.content, viewer.seat()),
        access: () => (viewer.seat() === null ? 'noSeat' : readOnly() ? 'watching' : 'control'),
        tooltip: assistantTip,
        paintGood: goodIcons,
      },
      papers: {
        read: () => {
          const seat = viewer.seat();
          return seat === null ? NO_PAPERS : answers.papers(seat);
        },
        banned: () => !papersRuleEnabled(host.snapshot()),
      },
      residents: {
        rows: () => residentsFor(host.snapshot()),
        tick: () => host.snapshot().tick,
        canBecome: (id, pick) =>
          answers.canChooseJob(id, pick.jobType) &&
          (pick.goodType === null || answers.hasEarnedGood(id, pick.goodType)),
        answersVersion: answers.versions.jobChoices,
        paintGood: goodIcons,
        selection: {
          ids: () => unitSelection?.selectedIds() ?? NO_SELECTION,
          version: () => unitSelection?.selectionVersion() ?? 0,
        },
        onSelect: (ids, show) => {
          unitSelection?.select(ids);
          const [only] = ids;
          if (!show || ids.length !== 1 || only === undefined) return;
          const at = entityAnchor(host.snapshot(), only, deps.elevation);
          if (at !== null) jumpToWorld(at.x, at.y);
        },
      },
      statistics: {
        host,
        viewer: () => ({ seat: viewer.seat(), matchOver: matchOver() }),
        tick: () => host.snapshot().tick,
        watchedName: () => {
          const seat = viewer.seat();
          if (seat === null || (!watching && deps.replayPlayback !== true)) return null;
          return seatName(seat);
        },
        idle: () =>
          residentsFor(host.snapshot())
            .filter((row) => inGroup(row, 'civilians'))
            .map((row) => row.id),
        selection: () => unitSelection?.selectedIds() ?? NO_SELECTION,
        onSelect: (ids, show, on) => {
          unitSelection?.select(ids);
          const [only] = ids;
          if (!show || ids.length !== 1 || only === undefined) return;
          const at = entityAnchor(host.snapshot(), only, deps.elevation);
          if (at !== null) jumpToWorldAt(at.x, at.y, on);
        },
        buildings: snapshotBuildings(
          () => host.snapshot(),
          () => unitSelection?.panelModelContext,
          answers.versions.unitPanel,
        ),
        people: snapshotPeople(() => host.snapshot(), host.content),
        seatName,
        seatColour,
        peaceEnd: (seat) => seatPeaceEndTickOf(host.snapshot(), seat),
        centreOn: (at, on) => {
          const point = projectNode(deps.elevation, at.hx, at.hy);
          jumpToWorldAt(point.x, point.y, on);
        },
        deadName: (entry) => recordedName({ jobs: host.content.jobs, mapText }, entry),
        result: {
          shown: () => verdict?.hasShown() === true,
          open: () => verdict?.reopen(),
        },
        ...(switchableSeat === null
          ? {}
          : {
              watchable: {
                seats: () => (watching ? sightSeats : NO_SEATS),
                watch: (seat: number) => {
                  if (watching) switchableSeat.watch(seat);
                },
              },
            }),
      },
      diplomacy: {
        rows: diplomacyRows,
        tick: () => host.tick,
        viewer: viewer.seat,
        ...createDiplomacyActions({
          host,
          viewer: viewer.seat,
          canCommand: () => !readOnly() && !lifetime.signal.aborted,
          wholeMap: viewer.wholeMap,
          roster: deps.rosterPlayers ?? [],
          flags: deps.relationFlags ?? [],
          submit: issueCommand,
        }),
      },
      diplomacyMap: {
        isOpen: () => diplomacyMap?.isOpen() === true,
        open: () => diplomacyMap?.open() === true,
        close: () => diplomacyMap?.close(),
        toggle: () => diplomacyMap?.toggle(),
      },
      onDiplomacyHold: holdPause(PAUSE_HOLDER_DIPLOMACY),
      metSeats,
      fogView: fogViewOf,
      canPlaceAt,
      canPlacePalisadeAt,
      palisadeBuiltAt,
      palisadeAnswersKey,
      palisadeGateProbe,
      palisadeGateSites,
      canPlaceRoadAt,
      roadBuiltAt: roadBuiltHere,
      roadAnswersKey,
      ownRoadSiteAt: (col, row) => ownRoadSiteAt(host.snapshot(), localPlayer, col, row),
      ownWallsAt: (points) => unitSelection?.ownWallsAt(points) ?? [],
      placementClickAsks: placementGates,
      palisadeTools: palisadeToolsOf(host),
      wallPiecesOf: (owner) => wallPiecesFor(host.snapshot(), owner),
      mapSize: deps.mapSize,
      ...(deps.elevation !== undefined ? { elevation: deps.elevation } : {}),
      buildings: menuEntriesFromContent(
        host.content,
        customRulesIn(host.snapshot()).buildingCostFactor,
        lang,
      ).map((entry) => ({
        ...entry,
        availability: (tribe) => buildAvailability(viewerPlayer(), entry.typeId, tribe),
      })),
      knowledge: createKnowledgeSource({
        content: host.content,
        tribe: seatTribeOf(localPlayer),
        seat: () => viewer.seat(),
        tribeOf: seatTribeOf,
        unlockStatus: (kind, typeId, tribe, player) => host.unlockStatus(kind, typeId, tribe, player),
        snapshot: () => host.snapshot(),
        goodIcon: goodIcons,
      }),
      buildingLabels: buildingLabelsFromContent(host.content, lang),
      technologyName: (kind, typeId) => technologyName(host.content, kind, typeId),
      goodLabel: (typeId) => goodLabelByType.get(typeId),
      goods: host.content.goods,
      pack,
      vehicleLabel: (typeId) => vehicleLabel(host.content, typeId),
      lang,
      bindings: keyBindings,
      tribe: seatTribeOf(localPlayer),
      buildTribes: () => answers.buildTribes(viewerPlayer()),
      houseLooks: houseLooksFromContent(host.content),
      constructionAnswersVersion: answers.versions.construction,
      constructionView: storedSettings.constructionView,
      onConstructionViewChange: (constructionView) => patchStoredSettings({ constructionView }),
      ...(nationEmblemType !== undefined ? { nationEmblemType } : {}),
      owner: localPlayer,
      viewer,
      ...(switchableSeat !== null && deps.observerSeats !== undefined
        ? {
            observer: {
              seats: deps.observerSeats,
              ...(deps.seatedNickOf === undefined ? {} : { nickOf: deps.seatedNickOf }),
              enabled: () => watching,
              onWatch: (seat) => {
                if (watching) switchableSeat.watch(seat);
              },
              standings: () => standingsFor(host.snapshot()),
              army: (seat) => seatArmy(host.snapshot(), seat, host.content),
              ...(deps.observer === true && !sharedClock ? { matchSummary: () => verdict?.peek() } : {}),
            },
          }
        : {}),
      onSpeed: (spec, cause) => {
        if (!sharedClock || !watching) applyGameSpeed(driver, spec, cause);
      },
      ...(deps.replayUntilTick !== undefined ? { replay: { untilTick: deps.replayUntilTick } } : {}),
      devSpeeds,
      clockPaused: () => driver.paused,
      pauseHeld: pauseHolds.isHeld,
      deferToOverlay: (clientX, clientY) => minimap?.claimsPointer(clientX, clientY) ?? false,
      onSystemMenu: () => systemMenu?.toggle(),
      onSaveGame: () => systemMenu?.openPage('save'),
      ...(sharedClock ? {} : { onLoadGame: () => systemMenu?.openPage('load') }),
      onQuickSave: () => void quickSave.save(),
      ...(sharedClock ? {} : { onQuickLoad: () => void quickSave.load() }),
      onToggleHud: () => toggleHud?.(),
      onToggleReveal: () => {
        revealOn = !revealOn;
      },
      modalOpen,
      escapeClaimed: () => escapeClaimed?.() === true,
      ...(deps.seatNameOf !== undefined ? { seatNameOf: deps.seatNameOf } : {}),
      ...(mission !== undefined ? { mission } : {}),
      ...(deps.missionPictureUrl === undefined ? {} : { missionPictureUrl: deps.missionPictureUrl }),
      ...(missionVoice === undefined ? {} : { missionVoice }),
      missionFilms: films.book,
      missionBriefingHistory: answers.missionBriefingHistory,
      askMissionBriefing: answers.askMissionBriefing,
      missionHuman: answers.missionHuman,
      // A landed translation rebuilds the book the way a delivered page does.
      missionAnswersVersion: () => answers.versions.mission() + missionTexts.version() + films.version(),
      ...(missionTexts.book !== undefined ? { missionTranslation: missionTexts.book } : {}),
      onMissionHold: (held) => {
        if (held) pauseHolds.hold(PAUSE_HOLDER_MISSION);
        else pauseHolds.release(PAUSE_HOLDER_MISSION);
        verdict?.setSuspended('missionBook', held);
      },
      pauseStopsClock: !sharedClock,
      onShowOnMap: (target) => {
        const at =
          target.kind === 'node'
            ? projectNode(deps.elevation, target.hx, target.hy)
            : entityAnchor(host.snapshot(), target.ref, deps.elevation);
        if (at !== null) jumpToWorld(at.x, at.y);
      },
      onCentreView: (target) => {
        // A briefing moves the view the way its script does: a glide, never a cut.
        const centreOn = (hx: number, hy: number): void => {
          const at = projectNode(deps.elevation, hx, hy);
          if (presentation === null) jumpToWorld(at.x, at.y);
          else presentation.glideTo(at.x, at.y);
        };
        if (target.kind === 'node') centreOn(target.hx, target.hy);
        else
          void host.missionCentre(target.group, target.id).then((node) => {
            if (node !== null) centreOn(node.hx, node.hy);
          });
      },
      ...(deps.sheet !== undefined ? { sheet: deps.sheet } : {}),
      ...(deps.playerColourOf !== undefined ? { playerColourOf: deps.playerColourOf } : {}),
      onSelectMessageTarget: (target) => {
        const at = messageTargetAnchor(host.snapshot(), target, deps.elevation);
        if (at !== null) jumpToWorld(at.x, at.y);
        if (target.entity !== null) selectEntity?.(target.entity);
      },
      onAttackShown: (at) => minimap?.ping(at),
      // Each shown note's sound: the attack alert, a settler's own voice, or the card cue.
      ...(soundDriver !== null ? { onNoteShown: (note) => soundShownNote(note, soundDriver) } : {}),
      // The notice filters read the live settings as each event lands, so a gameplay-tab toggle takes
      // hold at once; `liveSettings` mounts later in this body, before any frame presents.
      noticeFilter: (kind) => {
        const settings = liveSettings.settings.current();
        return kind === 'newSoldier'
          ? settings.noticeNewSoldier
          : kind === 'adultMan'
            ? settings.noticeAdultMan
            : settings.noticeAdultWoman;
      },
      ...(hasDebugFlag(params, NOTICE_GALLERY_DEBUG_FLAG)
        ? { noticeGallery: { goodType: goodLabelByType.keys().next().value ?? null } }
        : {}),
      prayerNeeds: new Set(
        host.content.jobs
          .filter(
            (job) =>
              systems.jobNeedsReligion(host.content, job.typeId) && jobCanPray(host.content.jobs, job.typeId),
          )
          .map((job) => job.typeId),
      ),
      workshops: {
        types: host.content.buildings.filter((b) => b.recipes.length > 0).map((b) => b.typeId),
        workStatus: answers.noticeWorkStatus,
        storage: storageLayoutOf(host.content),
      },
      sites: { supply: answers.noticeConstructionSupply },
      isVehicleSite: (typeId) => vehicleSiteTypes.has(typeId),
      onUiCue: uiCue,
      ...(deps.netPanel !== undefined ? { network: deps.netPanel } : {}),
    });

    cleanup.push(() => toolPanel.dispose());
    const gpuAdapter = gpuAdapterName(app);
    const perfReadout = mountPerfReadout({
      app,
      adapter: gpuAdapter,
      context: {
        capFps: storedSettings.fpsLimit,
        simOnMainThread: deps.offThreadTickCost === undefined,
        sharedClock,
      },
      initiallyShown: storedSettings.fpsCounter,
      lead: barLead,
    });
    cleanup.push(() => perfReadout.dispose());

    // A campaign win waits for the script handover: its closing page and delayed unlocks must
    // finish before the result window pauses the world or offers a return to the menu.
    const scriptEndsVictory = deps.campaign !== undefined && !sharedClock;
    // The verdict panel rides the same event stream the entry's own hook does; a spectator seat has no
    // verdict to hear, and a local one sees the result when every seat has its verdict or the
    // recording it watches ends.
    const defeats = createDefeatLog();
    const localWatcher = deps.observer === true && !sharedClock;
    const summary = resultSummarySource({
      host,
      seats: summarySeats,
      matchOver,
      observer: localWatcher,
      viewerSeat: () => (watching ? viewer.seat() : localPlayer),
      watching: () => watching,
      livePopulation: (seat) => hudPeopleOf(host.snapshot(), seat).population,
      tick: () => host.tick,
      outcome: (seat) => host.matchOutcome(seat),
      ranking: () => host.matchRanking(),
      defeats,
      seatName,
      seatColour,
      peaceEnd: () => {
        const ends = summarySeats()
          .map((seat) => seatPeaceEndTickOf(host.snapshot(), seat))
          .filter((tick): tick is number => tick !== null);
        return ends.length === 0 ? null : Math.min(...ends);
      },
      mapName: deps.mapName ?? null,
    });
    /** A local spectator's result: every seat has its verdict, or the watched recording reached its end.
     *  Asked once a tick until it fires, then never again. */
    let localWatchFinished = !localWatcher;
    let localWatchAskedAt = -1;
    const localWatchEnded = (tick: number): boolean => {
      if (localWatchFinished || tick === localWatchAskedAt) return false;
      localWatchAskedAt = tick;
      const seats = summarySeats();
      localWatchFinished =
        (deps.replayUntilTick !== undefined && tick >= deps.replayUntilTick) ||
        (seats.length > 0 && seats.every((seat) => host.matchOutcome(seat) !== 'undecided'));
      return localWatchFinished;
    };
    verdict = createMatchResultOverlay({
      localPlayer: deps.observer === true ? null : localPlayer,
      sharedClock,
      scriptedEnding: scriptEndsVictory,
      ranking: () => host.matchRanking(),
      ...(deps.seatNameOf !== undefined ? { seatNameOf: deps.seatNameOf } : {}),
      playerNickOf: deps.playerNickOf,
      hud: hudDom,
      onOpen: () => systemMenu?.close(),
      setCameraSuspended: cameraCtl.setSuspended,
      pause: () => pauseHolds.hold(PAUSE_HOLDER_VERDICT),
      resume: () => pauseHolds.release(PAUSE_HOLDER_VERDICT),
      onQuit: quitToMenu,
      ...(sharedClock ? {} : { onLoad: (back) => systemMenu?.openPage('load', back) }),
      ...(replay !== undefined ? { playAgain: replay } : {}),
      ...(saveLoad.canSaveReplay
        ? { recordReplay: () => saveLoad.saveReplay().then((outcome) => outcome.kind) }
        : {}),
      ...(sharedClock ? { holdsSeat: () => !watching } : {}),
      summary,
      onContinue: () => {
        if (localWatcher) return;
        if (!sharedClock) issueTrusted({ kind: 'continueMatch', player: localPlayer });
        else if (!watching) {
          startWatching();
          deps.onWatchAfterResult?.();
        }
      },
    });
    const surrender =
      sharedClock && deps.seatMaySurrender === true
        ? createSeatSurrender({
            player: localPlayer,
            outcome: () => host.matchOutcome(localPlayer),
            watching: () => watching,
            submit: issueCommand,
            watch: startWatching,
            release: () => deps.onWatchAfterResult?.(),
          })
        : null;
    // Assembled below, once the controls and the camera it steers exist.
    const scriptTints = await mountScriptTints(host, renderer, {
      pinnedTint: tintParam(params),
      dayNight: deps.dayNightMode ?? DEFAULT_DAY_NIGHT_MODE,
      dayNightShown: storedSettings.dayNight,
      weatherShown: storedSettings.weather && weatherAllowed,
      tick: host.tick,
    });
    cleanup.push(() => scriptTints.dispose());
    const notices = mountScriptNotices({
      plane: hudDom.element,
      mapText,
      now: () => performance.now(),
      seat: () => (viewer.wholeMap() ? null : viewerPlayer()),
    });
    cleanup.push(() => notices.dispose());
    const scriptButtons = mountScriptButtons({
      plane: hudDom.element,
      host,
      seat: () => (viewer.wholeMap() ? null : viewer.seat()),
      canCommand: () => !readOnly() && !lifetime.signal.aborted,
      modalOpen,
      mapText,
      goodLabel: (goodType) => goodLabelByType.get(goodType),
      submit: issueCommand,
      bindings: keyBindings,
      cue: uiCue,
    });
    cleanup.push(() => scriptButtons.dispose());
    const scriptQuestions = mountScriptQuestions({
      plane: hudDom.element,
      host,
      seat: () => (viewer.wholeMap() ? null : viewer.seat()),
      canCommand: () => !readOnly() && !lifetime.signal.aborted,
      mapText,
      pictureUrl: deps.assetPictureUrl ?? (() => null),
      submit: issueCommand,
      hold: holdPause(PAUSE_HOLDER_QUESTION),
      cue: uiCue,
    });
    cleanup.push(() => scriptQuestions.dispose());
    const modeTitle = deps.modeTitle ?? null;
    if (modeTitle !== null)
      toolPanel.controller.setModeMark(formatMessage(messages().hud.modeMark, { mode: modeTitle }));
    const scriptSounds = createScriptSounds();
    let presentation: ReturnType<typeof createScriptPresentation> | null = null;
    const subMissions = createSubMissions({
      host,
      hudScale: hudDom.currentScale,
      captureSave: (options) => driver.captureSave(options),
      viewState,
      presentation: presentationMemory,
      recordOnLeave: saveLoad.recordOnLeave,
      params,
      worldToken: deps.worldToken ?? null,
      subMapId: deps.subMapId ?? null,
      mapRulesFingerprint: deps.mapRulesFingerprint ?? null,
      ...(deps.parentSave !== undefined ? { parent: deps.parentSave } : {}),
      ...(deps.prepareSubMission !== undefined ? { prepare: deps.prepareSubMission } : {}),
      pause: () => {
        if (!sharedClock) driver.setPaused(true);
      },
      resume: () => {
        if (!sharedClock) driver.setPaused(false);
      },
      teardown: teardownWorld,
      swap: deps.swapEntry,
      finish: () => finishScript(),
    });
    const forwardEvents = createWorldEventHandler({
      forward: (events) => deps.onEvents?.(events),
      scriptTints: scriptTints.onEvents,
      subMissions: (events) => !sharedClock && deps.replayPlayback !== true && subMissions.onEvents(events),
      verdict: (events) => {
        defeats.onEvents(events, host.tick);
        surrender?.onEvents(events);
        if (deps.observer !== true && !watching) verdict?.onEvents(events);
      },
      presentation: (events) => {
        presentation?.onEvents(events);
        notices.onEvents(events);
        scriptButtons.onEvents(events);
        scriptQuestions.onEvents(events);
        scriptSounds.onEvents(events);
      },
    });

    const finishScript = (): void => {
      if (scriptEndsVictory && host.matchOutcome(localPlayer) === 'victory' && verdict !== null) {
        verdict.finish('victory');
      } else queueMicrotask(quitToMenu);
    };

    // A watched recording replays its mission events; none of them may write campaign progress.
    const campaign =
      !sharedClock && deps.replayPlayback !== true
        ? createCampaignRuntime({
            ...(deps.campaign === undefined ? {} : { campaign: deps.campaign }),
            language:
              deps.campaign === undefined
                ? mapTextLanguage(currentLocale())
                : campaignLanguage(deps.campaign, currentLocale()),
            // The world, a sub-map apart from its map: no sub-map is a campaign stage.
            ...(saveLoad.worldToken === null ? {} : { worldToken: saveLoad.worldToken }),
            localPlayer,
            storage: {
              getItem: (key) => localStorage.getItem(key),
              setItem: (key, value) => localStorage.setItem(key, value),
            },
            pause: () => pauseHolds.hold('campaign'),
            resume: () => pauseHolds.release('campaign'),
            play: async (movie) => {
              if (movie === undefined) return;
              const language = mapTextLanguage(currentLocale());
              const settings = await mountedSettings;
              // In its turn among the map's films, so no two play at once.
              await films.campaign((signal) =>
                playFilm({
                  ...campaignFilm(movie, language),
                  host: { kind: 'hud', plane: hudDom.element },
                  size: 'full',
                  ...(deps.campaign === undefined
                    ? {}
                    : { title: localizedText(deps.campaign.title, language) }),
                  sound: filmSoundSource(settings),
                  ...(soundDriver === null ? {} : { silenceMusic: () => soundDriver.silenceMusic() }),
                  signal,
                }),
              );
            },
            exit: finishScript,
            failed: (recovery) => campaignFailureDialog(hudDom.element, recovery, lifetime.signal),
            signal: lifetime.signal,
          })
        : null;
    campaign?.restore(host.snapshot());
    const onEvents = (events: readonly SimEvent[]): void => {
      playtest?.onEvents(events);
      // A map's film holds its whole batch and the batches behind it, the campaign's handover included.
      films.events(events, (passed) => {
        if (campaign === null) forwardEvents(passed);
        else campaign.events(passed, forwardEvents);
      });
    };

    // Injected rather than imported: `hud/` never imports `view/`.
    const clientToScreen = (clientX: number, clientY: number): { x: number; y: number } =>
      clientToScreenPx(canvas, app.renderer.resolution, clientX, clientY);
    const jumpToWorld = (wx: number, wy: number, zoom = cameraCtl.camera().scale ?? 1): void => {
      cameraCtl.jumpTo(cameraCenteredOnWorld(wx, wy, zoom, app.screen.width, app.screen.height));
    };
    /** Bring a world point under `on` (client px), or to the screen's centre without one. */
    const jumpToWorldAt = (wx: number, wy: number, on: ScreenPoint | null): void => {
      if (on === null) {
        jumpToWorld(wx, wy);
        return;
      }
      const at = clientToScreen(on.x, on.y);
      cameraCtl.jumpTo(cameraWithWorldAt(wx, wy, cameraCtl.camera().scale ?? 1, at.x, at.y));
    };
    // Mounted after the tool panel (draw order) and before the unit controls, so that a minimap click
    // never falls through to unit selection or a world order.
    const mapOverlayState: MapOverlayControls = { active: null };
    const mapOverlay = createSignpostMapOverlay(
      app.stage,
      mapOverlayState,
      deps.mapSize,
      deps.elevation,
      answers.signpostReach,
      () => [...(unitSelection?.selectedIds() ?? [])],
    );
    cleanup.push(() => mapOverlay.dispose());
    const closedChests = closedChestGraphics(host.content);
    minimap = await mountMinimap({
      overlays: mapOverlayState,
      plane: hudDom.element,
      app,
      canvas,
      terrain: deps.terrainGrid,
      cellColours: deps.minimapCellColours,
      colourOf: deps.terrainColour,
      featureOfGoodType: minimapFeatureOfGoodTypes(host.content.goods),
      ...(deps.playerColourOf !== undefined ? { playerColourOf: deps.playerColourOf } : {}),
      filters: storedSettings.minimapFilters,
      onFiltersChange: (minimapFilters) => patchStoredSettings({ minimapFilters }),
      size: storedSettings.minimapSize,
      onSizeChange: (minimapSize) => patchStoredSettings({ minimapSize }),
      isFighterJob: (jobType) => systems.isFighterJob(host.content, jobType),
      isHeroJob: (jobType) => systems.isHeroJob(host.content, jobType),
      people: host.content,
      isClosedChestGraphic: (gfxIndex) => closedChests.has(gfxIndex),
      fogMemory: deps.renderer.fogMemory,
      roads: deps.renderer.seenRoadNetwork,
      viewer: () => viewer.seat(),
      stanceToward: (owner) => host.diplomacyStance(viewerPlayer(), owner),
      uiscale,
      frame: storedSettings.minimapFrame,
      camera: () => cameraCtl.camera(),
      onJump: jumpToWorld,
      // The overview has its own canvas, so a held mode's right press does not stop on the game canvas.
      onOrder: (worldX, worldY, event) =>
        toolPanel.controller.callOffHeld(event) || (overviewPress?.(worldX, worldY, event) ?? false),
      toScreenPx: clientToScreen,
      onOverviewButton: toolPanel.controller.toggleDiplomacyMap,
      ...(mapPing === undefined ? {} : { onSignalButton: () => toggleMapPing?.() }),
    });

    // The minimap and the DOM regions, open windows among them, keep the wheel from zooming under them
    // and narrow the edge-scroll band over them.
    const mountedMinimap = minimap;
    cleanup.push(() => mountedMinimap.dispose());
    const showDiplomacyMapKey = (): void => {
      const binding = keyBindings.diplomacyMap;
      mountedMinimap.setOverviewKey(binding === null ? null : keyDisplayLabel(binding));
    };
    showDiplomacyMapKey();
    const mountedDiplomacyMap = createDiplomacyMap({
      minimap: mountedMinimap,
      nations: () =>
        diplomacyMapNations(diplomacyView, {
          localPlayer: viewerPlayer(),
          rosterPlayers: deps.rosterPlayers ?? [],
          observer: viewer.wholeMap(),
          tribeOf: seatTribeOf,
          ...(deps.relationFlags !== undefined ? { relationFlags: deps.relationFlags } : {}),
          ...(deps.seatNameOf !== undefined ? { seatNameOf: deps.seatNameOf } : {}),
          ...(deps.playerColourOf !== undefined ? { playerColourOf: deps.playerColourOf } : {}),
        }),
      snapshot: () => host.snapshot(),
      fog: fogViewOf,
      memory: deps.renderer.fogMemory,
      paintEmblem: toolPanel.controller.paintNationEmblem,
      uiScale: hudDom.currentScale,
      unavailable: () => hudHidden,
      onNation: toolPanel.controller.showNation,
      onOpenDiplomacy: toolPanel.controller.openDiplomacy,
      onHold: holdPause(PAUSE_HOLDER_DIPLOMACY_MAP),
      cue: uiCue,
      now: () => performance.now(),
    });
    diplomacyMap = mountedDiplomacyMap;
    cleanup.push(() => mountedDiplomacyMap.dispose());
    const hudClaims = (clientX: number, clientY: number): boolean =>
      mountedMinimap.claimsPointer(clientX, clientY) || hudDom.claims(clientX, clientY);
    cameraCtl.setPointerGuard(hudClaims);
    // A minimap drag jumps the camera on every move, which an edge pan in between would fight.
    cameraCtl.setEdgeHold(() => mountedMinimap.dragging());

    // Late-bound: the badge projection below needs the fog gates and the building index.
    let pickableDoorBadges: (() => readonly DoorBadge[]) | undefined;

    const restoredGroups = restoredControlGroups(deps.restoredView, pickableSeat(viewer));
    const boundsOf = (ref: number): EntityBounds | undefined => {
      const sprite = deps.staticHarvestableSprite?.(ref);
      return sprite === undefined ? renderer.entityBounds(ref) : mapObjectBounds(sprite, host.tick);
    };
    const pixelHitOf = (ref: number, wx: number, wy: number): boolean | undefined => {
      const sprite = deps.staticHarvestableSprite?.(ref);
      return sprite === undefined
        ? renderer.entityPixelHit(ref, wx, wy)
        : mapObjectPixelHit(sprite, host.tick, wx, wy);
    };
    const controls = await createUnitControls({
      requestFormationSlots: (...args) => host.formationSlots(...args),
      technologyStatus: answers.technologyStatus,
      technologyVersion: answers.versions.technology,
      panelAnswersVersion: answers.versions.unitPanel,
      attachPicksVersion: answers.versions.attachPicks,
      canChooseJob: answers.canChooseJob,
      jobChoiceAnswer: answers.jobChoiceAnswer,
      askCanChooseJob: answers.askCanChooseJob,
      jobChoicesVersion: answers.versions.jobChoices,
      app,
      canvas,
      uiscale,
      camera: () => cameraCtl.camera(),
      cameraGestures: cameraCtl.gestures,
      snapshot: () => host.snapshot(),
      mapSize: deps.mapSize,
      ...(deps.elevation !== undefined ? { elevation: deps.elevation } : {}),
      viewer,
      hostileToward: (owner) => host.diplomacyStance(viewerPlayer(), owner) === 'enemy',
      lang,
      bindings: keyBindings,
      ...(mapPing === undefined ? {} : { mapPing: mapPing.controller }),
      ...(restoredGroups !== undefined ? { controlGroups: restoredGroups } : {}),
      professions: pickerEntries(),
      content: host.content,
      mapText,
      ...(deps.playerColourOf !== undefined ? { playerColourOf: deps.playerColourOf } : {}),
      enqueue: issueCommand,
      readOnly,
      ...(host.missions !== undefined ? { missions: host.missions } : {}),
      centerOn: jumpToWorld,
      drawnItems: () => renderer.drawnItems(),
      resourceVisible: (tileX, tileY) => {
        const fog = fogViewOf();
        return fog === null || fogTileVisible(fog, tileX, tileY);
      },
      doorBadges: () => pickableDoorBadges?.() ?? [],
      requestEquipPicks: (entity, group) => host.equipPickList(entity as Entity, group),
      requestSelectionEquipPicks: (entities) => host.equipPicksForSelection(entities as readonly Entity[]),
      standsTo: answers.standsTo,
      traderView: answers.traderView,
      signpostReach: answers.signpostReach,
      tradeOffersAt: answers.tradeOffersAt,
      canAttachTradeHouse: answers.canAttachTradeHouse,
      askAttachTradeHouse: answers.askAttachTradeHouse,
      canPinTradeShip: answers.canPinTradeShip,
      askPinTradeShip: answers.askPinTradeShip,
      tradeStances: (owner) => ({
        yours: host.diplomacyStance(viewerPlayer(), owner),
        theirs: host.diplomacyStance(owner, viewerPlayer()),
      }),
      offersTrade: (house) => host.tradeOffersAt(house as Entity).then((offers) => offers.length > 0),
      noteTradeRefused: (owner, at) => toolPanel.controller.noteTradeRefused(owner, at),
      canAttachToVehicle: answers.canAttachToVehicle,
      tradeHouseAttachAnswer: answers.tradeHouseAttachAnswer,
      vehicleAttachAnswer: answers.vehicleAttachAnswer,
      tradeShipPinAnswer: answers.tradeShipPinAnswer,
      hintSuppressed: () =>
        hudHidden ||
        toolPanel.controller.placementBuilding() !== null ||
        toolPanel.controller.palisadeGfxIndex() !== null ||
        toolPanel.controller.roadActive(),
      cursorHints: storedSettings.cursorHints,
      askAttachToVehicle: answers.askAttachToVehicle,
      askMooring: placementGates.askMooring,
      mooring: placementGates.mooring,
      askPlaceSignpostAt: placementGates.askPlaceSignpostAt,
      signpostAnswerAt: placementGates.signpostAnswerAt,
      placementAnswersVersion: placementGates.answersVersion,
      boundsOf,
      pixelHitOf,
      siteFlagHitOf: (ref, wx, wy) => renderer.siteFlagHit(ref, wx, wy),
      claimPointer: (x: number, y: number) => toolPanel.claimPointer() || mountedMinimap.claimsPointer(x, y),
      onUiCue: uiCue,
      ...(soundDriver !== null
        ? {
            voices: {
              select: (call: VoiceCall) => soundDriver.select(call),
              refuse: (call: VoiceCall) => soundDriver.respond({ ...call, refused: true }),
            },
          }
        : {}),
      domHud: {
        plane: hudDom.element,
        scale: hudDom.currentScale,
        pack,
        uiString: toolPanel.controller.uiString,
        residents: () => residentsFor(host.snapshot()),
        centralWindows: toolPanel.controller.centralWindows,
        highlights,
        ...(deps.sheet !== undefined
          ? { figures: { sheet: deps.sheet, frames: toolPanel.controller.figureFrames } }
          : {}),
      },
      workStatus: answers.workStatus,
      diplomacyStance: (owner) => host.diplomacyStance(viewerPlayer(), owner),
      storeSharingPartners: () => sharingPartners(host.snapshot()),
      ...(deps.seatNameOf !== undefined ? { seatNameOf: deps.seatNameOf } : {}),
    });
    controlGroupMembers = controls.controlGroupMembers;
    toggleMapPing = controls.toggleMapPing;
    mapPing?.refresh();
    cleanup.push(() => controls.dispose());
    selectEntity = controls.selectEntity;
    unitSelection = controls;
    residentsProducts = createProductSelectionCache(controls.panelModelContext, answers.versions.technology);
    escapeClaimed = controls.claimsEscape;
    overviewPress = controls.overviewPress;

    const {
      goodLabel,
      buildingGeometry,
      houseBodyOf,
      overlayFrame,
      signpostOverlayFrame,
      litOverlayFrame,
      dockOverlayFrame,
      hudModelFor,
      doorBadgesFor,
      drawnDoorBadgesFor,
      constructionSignsFor,
      settlerBubblesFor,
      lifeHeartsFor,
      experienceStarsFor,
      openDoorsFor,
      roadEntrancesFor,
    } = await createViewReadModels({
      signpostReach: answers.signpostReach,
      inventoryVersion: answers.versions.unitPanel,
      probes: placementGates.probes,
      host,
      mapSize: deps.mapSize,
      localPlayer,
      viewer,
      fogGates,
      ...(deps.playerColourOf !== undefined ? { playerColourOf: deps.playerColourOf } : {}),
      selection: { ids: controls.selectedIds, version: controls.selectionVersion },
    });
    pickableDoorBadges = () => drawnDoorBadgesFor(host.snapshot());
    renderer.setHouseBodies(houseBodyOf);

    // The script's GUI markers draw over the world and under every HUD plane.
    const scriptOverlay = new Container();
    cleanup.push(() => scriptOverlay.destroy({ children: true }));
    scriptOverlay.zIndex = SCRIPT_OVERLAY_Z;
    app.stage.addChild(scriptOverlay);
    const [guiArt, playerPalettes] = await Promise.all([loadGuiArt(), loadPlayerPaletteLut()]);
    const markerArt =
      guiArt === null || playerPalettes === null ? null : { gui: guiArt, players: playerPalettes };
    presentation = createScriptPresentation({
      host,
      camera: cameraCtl.camera,
      missionTrace: hasDebugFlag(params, 'missions'),
      showBriefings: introParam(params),
      seat: viewer.seat,
      toolPanel,
      controls,
      centerOn: jumpToWorld,
      screen: () => app.screen,
      // A camera drag takes the canvas out of hit-testing; the HUD it pans under stays where it was.
      worldShowsAt: (x, y) => dragScrolling() || document.elementFromPoint(x, y) === app.canvas,
      seesNode: fogGates.seesNode,
      ...(deps.elevation !== undefined ? { elevation: deps.elevation } : {}),
      markers: createScriptMarkers(
        scriptOverlay,
        markerArt,
        () => deps.playerColourOf?.(viewerPlayer()) ?? viewerPlayer(),
        deps.elevation,
      ),
      ...(deps.loadMarkerObjects !== undefined
        ? { groundMarkers: createGroundMarkers(renderer, deps.loadMarkerObjects) }
        : {}),
      effects: createScriptEffects(),
      highlights,
      ...(soundDriver === null || deps.soundtrack === undefined
        ? {}
        : {
            music: (choices: readonly ScriptMusicChoice[], seat: number | null) => {
              if (deps.soundtrack === undefined) return;
              const heard = heardMusic(deps.soundtrack, choices, seat);
              soundDriver.setMapMusic(heard.music, heard.chosen);
            },
            musicOnce: (music: ScriptMusic) => {
              if (deps.soundtrack === undefined) return;
              const once = onceMusic(deps.soundtrack, music);
              if (once !== null) soundDriver.playMusicOnce(once);
            },
          }),
      weather: createWeatherFeed(
        deps.mapSize,
        (field) => renderer.setWeatherField(field),
        weatherParam(params),
        deps.ambientWeather ?? null,
      ),
      darkness: (darknessPct, snap) => renderer.setDarkness(darknessPct / FULL_DARKNESS_PCT, snap),
      // The info lines print through their `%d` placeholders, and a machine answer scrambles itself
      // around them, so they stay the map's own words even while the book translates.
      mapText,
      goodLabel: (typeId) => goodLabelByType.get(typeId),
      now: () => performance.now(),
      keepPlayingAfterResult: () =>
        keepsPlayingAfterResult(host.matchOutcome(localPlayer), sharedClock, scriptEndsVictory),
      exit: finishScript,
    });

    const mountedPresentation = presentation;
    cleanup.push(() => mountedPresentation.dispose());

    // Mounted after the unit controls, so an admin spawn click defers to their composed HUD claim.
    const debugMounts = mountDebugOverlays({
      app,
      canvas,
      params,
      host,
      plane: hudDom.element,
      barLead,
      initialToolsEnabled: storedSettings.debugToolsEnabled,
      allowWorldEdits: !sharedClock,
      // The debug tools are a dev channel rather than part of the seat's HUD, so a read-only spectator
      // still pokes with it.
      enqueue: issueTrusted,
      renderer,
      cameraCtl,
      ...(deps.elevation !== undefined ? { elevation: deps.elevation } : {}),
      geometryOf: buildingGeometry,
      clientToScreen,
      boundsOf,
      pixelHitOf,
      clientToTile: (x, y) => toolPanel.clientToTile(x, y),
      claimPointer: (x, y) => controls.claimsPointer(x, y),
      goodLabel,
      seatTribeOf,
      seats: deps.rosterPlayers ?? [],
      ...(deps.playerColourOf !== undefined ? { seatColourOf: deps.playerColourOf } : {}),
      enterStanding: (structure, owner, tribe) => toolPanel.controller.enterStanding(structure, owner, tribe),
      cancelPlacement: () => toolPanel.controller.cancelPlacement(),
      cancelStanding: () => toolPanel.controller.cancelStanding(),
      ...(sharedClock ? {} : { clock: driver }),
      paintGood: goodIcons,
    });

    cleanup.push(() => debugMounts.dispose());

    // For screenshots and recordings: the always-on HUD hides, the world and its markers stay.
    toggleHud = () => {
      hudHidden = !hudHidden;
      hudDom.setChromeHidden(hudHidden);
      toolPanel.controller.setHudHidden(hudHidden);
      mountedMinimap.setHidden(hudHidden);
      controls.setHudHidden(hudHidden);
      debugMounts.setHudHidden(hudHidden);
      // The ghost marks follow at once, not at the next settings change.
      applyGraphicsEnhancements(enhancementsOf(liveSettings.settings.current()));
    };

    // A building's card reads content alone: names, store slots and construction bills. No species
    // filter, so a farm's herd is one of its store lines, as the original's card lists it; the details
    // panel filters it out only because its own Production window already counts the herd.
    const hoverOwners: HoverOwnerContext = {
      viewer,
      seatNameOf: deps.seatNameOf,
      diplomacyStance: (owner) => host.diplomacyStance(viewerPlayer(), owner),
      playerColourOf: deps.playerColourOf,
    };
    const settlerHoverContext: SettlerHoverContext = { ...controls.panelModelContext, ...hoverOwners };
    const hoverContext: BuildingHoverContext = {
      buildings: host.content.buildings,
      goods: host.content.goods,
      ...hoverOwners,
    };

    // The parchment card a hovered settler, building or vehicle opens, on the DOM plane the redesigned
    // regions share.
    const hoverCard = createHoverCard({
      plane: hudDom.element,
      scale: hudDom.currentScale,
      icons: goodIcons,
      uiString: toolPanel.controller.uiString,
    });
    cleanup.push(() => hoverCard.dispose());

    const worldHover = createWorldHover({
      renderer,
      camera: () => cameraCtl.camera(),
      clientToScreen,
      card: hoverCard,
      buildingModel: (snapshot, entityId) => buildingHoverModel(snapshot, entityId, hoverContext),
      settlerModel: (snapshot, entityId) => settlerHoverModel(snapshot, entityId, settlerHoverContext),
      vehicleModel: (snapshot, entityId) => vehicleHoverModel(snapshot, entityId, settlerHoverContext),
      palisadeModel: (snapshot, entityId) => palisadeHoverModel(snapshot, entityId, hoverContext),
      wallHovers: (entity) => wallHovers(entity, hoverContext),
      // Both only grow, so their sum moves whenever either does.
      modelVersion: () => viewer.version() + answers.versions.unitPanel(),
      pixelHitOf: (ref, wx, wy) => renderer.entityPixelHit(ref, wx, wy),
      settlerProxyAt: controls.settlerProxyAt,
      pointer: pointerAt,
      suppressed: (clientX, clientY) =>
        hudHidden ||
        toolPanel.controller.placementBuilding() !== null ||
        toolPanel.controller.palisadeGfxIndex() !== null ||
        toolPanel.controller.roadActive() ||
        toolPanel.claimPointer() ||
        controls.claimsPointer(clientX, clientY),
    });

    cleanup.push(() => worldHover.destroy());

    // A seat switch from the picker: the selection was the last seat's. The camera stays put, so a
    // spectator can compare both sides of the same fight.
    switchableSeat?.onSwitch(() => {
      uiCue('confirm');
      // The gates follow at once, so a click before the next frame reads the new seat's fog.
      fogGates.setFrame(fogViewOf());
      controls.select([]);
    });
    if (switchableSeat !== null) {
      cleanup.push(
        installSpectatorKeys({
          bindings: keyBindings,
          seats: sightSeats,
          active: () => watching && !modalOpen(),
          watch: (target) => switchableSeat.watch(target),
        }),
      );
    }

    // Turning an effect on may need its programs linked first; turning it off draws nothing new. The
    // weather sound follows at once either way.
    const turnedOn = (enabled: boolean): boolean => enabled;
    const setWeatherDrawn = applyWhenWarmed(
      (enabled: boolean) => renderer.setWeatherEnabled(enabled),
      turnedOn,
    );
    // While the chrome hides, the ghost marks stay off: a screenshot or a recording wants the plain
    // world. The stored settings keep their values, so showing the chrome applies them again.
    const applyGraphicsEnhancements = applyWhenWarmed((next: WorldEnhancements) => {
      renderer.setGraphicsEnhancements(drawnEnhancementsOf(next, hudHidden));
    });
    const liveSettings = createLiveGameSettings({
      screen: app.screen,
      initialViewport: deps.initialViewport,
      params,
      stored: storedSettings,
      pinnedUiScale,
      camera: cameraCtl,
      minimap: mountedMinimap,
      controls,
      hudDom,
      sound: soundDriver,
      setDebugToolsEnabled: debugMounts.setToolsEnabled,
      setSelectionStyle: (style) => renderer.setSelectionStyle(style),
      setHoverOutline: (enabled) => renderer.setHoverOutline(enabled),
      setGroupNumbersShown: (shown) => renderer.setGroupNumbersShown(shown),
      setGraphicsEnhancements: applyGraphicsEnhancements,
      setDistantDetail: (enabled) => renderer.setDetailMode(detailModeOf(enabled)),
      setBloodEnabled: applyWhenWarmed((enabled) => renderer.setBloodEnabled(enabled), turnedOn),
      setBonesFade: (fades) => renderer.setBonesFade(fades),
      setEquipmentEffects: (shown) => renderer.setEquipmentEffects(shown),
      setFpsCounterShown: perfReadout.setShown,
      setFpsLimit: (limit) => {
        loop?.setFpsLimit(limit);
        perfReadout.setCapFps(limit);
      },
      setWeatherEnabled: (enabled) => {
        const drawn = enabled && weatherAllowed;
        setWeatherDrawn(drawn);
        soundDriver?.setWeatherEnabled(drawn);
        scriptTints.setWeatherShown(drawn);
      },
      setDayNightShown: (shown) => scriptTints.setDayNightShown(shown),
      setKeyBindings: (next) => {
        Object.assign(keyBindings, next);
        cameraCtl.setBindings(next);
        showDiplomacyMapKey();
        toolPanel.controller.showKeys();
        scriptButtons.showKeys();
      },
    });
    cleanup.push(() => liveSettings.dispose());
    settingsMounted(liveSettings.settings);

    systemMenu = createSystemMenu({
      onQuit: quitToMenu,
      ...(replay !== undefined ? { restart: replay } : {}),
      ...(editorReturn === null
        ? {}
        : {
            returnToEditor: () => {
              if (exit.claim()) leaveWorld(targetSearch(editorReturnEntry(editorReturn)));
            },
          }),
      saveLoad: {
        ...saveLoad,
        forcePause: () => pauseHolds.hold(PAUSE_HOLDER_MENU),
        releaseForcedPause: () => pauseHolds.release(PAUSE_HOLDER_MENU),
      },
      settings: liveSettings.settings,
      hud: hudDom,
      setCameraSuspended: cameraCtl.setSuspended,
      canLoad: !sharedClock,
      pauseStopsClock: !sharedClock,
      ...(deps.netPanel !== undefined ? { onNetwork: () => toolPanel.controller.openNetwork() } : {}),
      ...(surrender !== null ? { surrender } : {}),
      onSettingsLeft: noteRestartOnLeave(liveSettings.settings.current(), (labels) =>
        toolPanel.controller.noteSettingsRestart(labels),
      ),
      ...(deps.rulesReadout === undefined ? {} : { rules: rulesReadout(deps.rulesReadout) }),
    });

    const netOverlays =
      deps.netPanel === undefined
        ? null
        : mountNetOverlays({
            source: deps.netPanel,
            scale: hudDom.currentScale,
            controller: toolPanel.controller,
            cue: uiCue,
            notify: (notification) => soundDriver?.notify(notification),
          });
    if (netOverlays !== null) cleanup.push(() => netOverlays.dispose());
    let followLink: (() => void) | null = null;
    if (deps.netPanel !== undefined) {
      const netPanel = deps.netPanel;
      const screen = createLinkLostScreen({
        hud: hudDom,
        setCameraSuspended: cameraCtl.setSuspended,
        onLeave: quitToMenu,
      });
      linkLost = screen;
      cleanup.push(() => screen.dispose());
      // The lost link takes the page over, the open game menu included, until the relay is heard again.
      followLink = () => {
        const loss = netPanel.model()?.link.loss ?? null;
        if (loss !== null) {
          systemMenu?.close();
          verdict?.setSuspended('linkLost', true);
        }
        screen.refresh(loss);
        if (loss === null) verdict?.setSuspended('linkLost', false);
      };
    }

    installDebugHandle({
      ...(playtest === null ? {} : { playtest: playtest.handle }),
      host,
      renderer,
      sheet: deps.sheet,
      cameraCtl,
      canvas,
      driver,
      netReadout,
      frameStats,
      profile,
      watchSeat: switchableSeat === null ? null : (seat) => switchableSeat.watch(seat),
      audioStats: () => soundDriver?.stats ?? null,
      perfReading: perfReadout.lastReading,
      gpuAdapter,
    });

    // A watched recording writes no autosave: a replay's clock pauses itself at its end, and the
    // states worth keeping are the player's own saves of them.
    const autosave =
      deps.replayPlayback === true
        ? null
        : createAutosave(saveLoad, host.tick, liveSettings.settings.current(), lifetime.signal);
    const shortfallLook = createShortfallLook(devSpeeds);
    // This mount owns construction; the loop owns the pinned per-frame order.
    loop = startFrameLoop({
      deps: {
        ...deps,
        onEvents,
        onFrame: (snapshot) => {
          // Put off while a film holds events, which the save would lose.
          if (!films.holding()) autosave?.update(snapshot.tick, liveSettings.settings.current());
          notices.frame();
          scriptButtons.frame(snapshot.tick);
          scriptQuestions.frame();
          toolPanel.controller.setOrdersRefused(ordersRefusal());
          scriptTints.frame(snapshot.tick);
          netOverlays?.refresh();
          // A spectator's seat switch or a rebinding changes what the ping button says.
          mapPing?.refresh();
          followLink?.();
          // Read per frame over the seats alone: a person leaving decides it as a verdict does.
          if (verdict !== null && deps.playersDecided?.() === true)
            verdict.playersDecided(watching ? 'undecided' : host.matchOutcome(localPlayer));
          if (verdict !== null && localWatchEnded(snapshot.tick)) verdict.finish('undecided');
          deps.onFrame?.(snapshot);
        },
      },
      suspended: () => subMissions.isPending() || campaign?.isPending() === true || films.holding(),
      fpsLimit: liveSettings.settings.current().fpsLimit,
      withScriptSounds: scriptSounds.heard,
      fogView: fogViewOf,
      rememberedFog: rememberedFogOf,
      viewer,
      onMatchEnd: () => verdict?.finish(watching ? 'undecided' : host.matchOutcome(localPlayer)),
      isDisposed: () => destroyed,
      ...(deps.onFirstFrameShown === undefined ? {} : { onFirstFrameShown: deps.onFirstFrameShown }),
      driver,
      frameStats,
      fogGates,
      toolPanel,
      minimap: mountedMinimap,
      diplomacyMap: mountedDiplomacyMap,
      mapOverlay,
      controls,
      ...(mapPing === undefined ? {} : { mapPings: mapPing.live }),
      rallyColourOf: (player) => pingColour(deps.playerColourOf?.(player) ?? player),
      worldHover,
      // A screenshot with the chrome hidden wants every occluder at its full opacity.
      fadeOccluders: () => revealOn && !hudHidden,
      geometryDebug: debugMounts.geometryDebug,
      overlayFrame,
      signpostOverlayFrame,
      litOverlayFrame,
      dockOverlayFrame,
      hudModelFor,
      doorBadgesFor,
      constructionSignsFor,
      settlerBubblesFor,
      lifeHeartsFor,
      experienceStarsFor,
      openDoorsFor,
      roadEntrancesFor,
      canPlaceAt,
      shipWaterAt: placementGates.shipWaterAt,
      onShipWaterHint: (at) => {
        if (at === null) shipWaterTip.hide();
        else shipWaterTip.show(at.clientX, at.clientY, messages().hud.construction.shipWater);
      },
      ghostPlotAt: makeGhostPlotAt(),
      footprintOf: (look) => systems.houseFootprintOf(host.content, { look }),
      defenceRangeAt: (look, col, row) => systems.shelterFireRadius(host.content, { look }, col, row),
      blessingRangeFor: (typeId) => templeAuraRadius(host.content, typeId),
      canPlaceSignpostAt,
      soundDriver,
      seatTribeOf,
      presentation,
      perfReadout,
      worldHeld,
      ...(netOverlays === null ? {} : { clockHeld: () => netOverlays.clockHeld() }),
      // A relayed room's pace reaches the bar through the network panel's model instead.
      ...(sharedClock || netOverlays !== null
        ? {}
        : {
            onSpeedShortfall: (delivered: number | null, requested: number) =>
              toolPanel.controller.setSpeedLook(shortfallLook(delivered, requested)),
          }),
      pointer: pointerAt,
      syncViewport: liveSettings.syncViewport,
    });

    if (deps.introAtStart === true) toolPanel.controller.openMission();
    // A restored save of a decided match says so at once, since no event will repeat the verdict.
    if (deps.observer !== true) verdict?.announce(host.matchOutcome(localPlayer));

    return {
      destroy,
      lifetime: lifetime.signal,
      issue: issueCommand,
      soundStats: () => soundDriver?.stats ?? null,
      viewState,
      presentation: presentationMemory,
    };
  } catch (error) {
    try {
      destroy();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Game view mount and cleanup failed');
    }
    throw error;
  }
}
