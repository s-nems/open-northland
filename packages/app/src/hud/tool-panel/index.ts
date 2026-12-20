import type { UiCue } from '@open-northland/audio';
import type { CatalogueView } from '@open-northland/client-shell/settings/catalogue-view';
import { canonicalJobType } from '@open-northland/content/catalog/ids/index';
import { professionDefForJob } from '@open-northland/content/catalog/professions';
import {
  type GuiStrings,
  hypertextPictureUrl,
  loadGuiHistory,
  loadGuiStrings,
  type UiString,
  uiStringLookup,
} from '@open-northland/content/gui/gfx';
import type { HypertextBook } from '@open-northland/data';
import { messages, professionLabel } from '@open-northland/i18n';
import type { HudModel, MapViewFrame, MapViewTarget, SpriteSheet, TargetMark } from '@open-northland/render';
import type {
  Command,
  Entity,
  EntitySnapshot,
  FogView,
  HalfCellNode,
  Paper,
  PlayerCommand,
  SimEvent,
  WorldSnapshot,
} from '@open-northland/sim';
import { ACTION_ART_PX, paintedIcon, RESIDENTS_TOKEN } from '@open-northland/ui/icons';
import { type KeyBindings, keyDisplayLabel } from '@open-northland/ui/keybindings';
import { minimapReserve } from '@open-northland/ui/layout/minimap-reserve';
import { planeSize } from '@open-northland/ui/layout/plane-size';
import type { MissionInfoRow } from '@open-northland/world/game/map/info-lines';
import type { MissionBriefingAnswer, MissionReader } from '@open-northland/world/game/map/mission-brief';
import type { ObserverSeatEntry } from '@open-northland/world/game/match/observer-seats';
import { paperLabel } from '@open-northland/world/game/paper-label';
import type { SnapshotEntity } from '@open-northland/world/game/snapshot/index';
import type { ViewerSeat, WatchTarget } from '@open-northland/world/game/viewer-seat';
import { type BuildingThumbs, createBuildingThumbs } from '@open-northland/world-view/art/building-thumb';
import type { CameraGestures } from '@open-northland/world-view/camera/camera-gestures';
import type { KnowledgeView } from '@open-northland/world-view/knowledge/context';
import type {
  ActiveLine,
  LineNode,
  LinePreviewNode,
  LitNodes,
} from '@open-northland/world-view/placement/line-tool';
import type { KitPiece, LaidPiece } from '@open-northland/world-view/placement/wall-pieces';
import type { PresentationPack } from '@open-northland/world-view/presentation-pack';
import { type AssistantSource, createAssistantWindow } from '../dom/assistant-window/index.js';
import type { BuildingPanelWindows } from '../dom/building-panel/actions.js';
import { createConstructionWindow } from '../dom/construction-window.js';
import { createNationEmblems, type NationEmblemPainter } from '../dom/diplomacy-window/emblems.js';
import { createDiplomacyWindow } from '../dom/diplomacy-window/index.js';
import type { DiplomacySource } from '../dom/diplomacy-window/model.js';
import { createKnowledgeWindow, KNOWLEDGE_ART_PX } from '../dom/knowledge/window.js';
import {
  type BookFilms,
  type BookView,
  type BriefingViewTarget,
  type BriefingVoicePlayer,
  createMissionBook,
  type MissionBookTranslation,
  type MissionHumanLookup,
  NO_MISSION,
} from '../dom/mission-book/index.js';
import { createHudNav, type HudNavEntry } from '../dom/nav.js';
import { createNetworkWindow } from '../dom/network/window.js';
import { createPlacementStrip } from '../dom/placement-strip.js';
import type { ClientRect } from '../dom/portrait-hole.js';
import { createResidentsWindow } from '../dom/residents-window.js';
import { createHudSystemBar, type SpeedBarLook } from '../dom/system/bar.js';
import type { CentralWindows } from '../dom/trade-window/window.js';
import { createWallPiecePalette } from '../dom/wall-piece-palette.js';
import { FigureFrames } from '../figures/figure-frames.js';
import { LiveFigures } from '../figures/live-figures.js';
import type { HudControls } from '../highlights.js';
import type { NetPanelSource } from '../network/model.js';
import { createStatisticsWindow, type StatisticsSeam } from '../statistics/window.js';
import type { SeatArmy, SeatStanding } from '../summary/standings.js';
import { CONSTRUCTION_TOOLS, type ConstructionTool, type MenuBuildingEntry } from './building-menu.js';
import type { PanelContext } from './context.js';
import type { GameSpeedChangeCause, GameSpeedControl, GameSpeedStateSpec } from './game-speed.js';
import { createHeldPaperController } from './held-paper.js';
import { createToolPanelInput, type HeldMode, type ToolPanelInput } from './input.js';
import {
  createMessageCenter,
  type MessageTarget,
  type MetSeat,
  type NoticeFilter,
  type NoticeGallery,
  type ShownNote,
  type SiteSeam,
  type WorkshopSeam,
} from './messages/index.js';
import {
  applyNavEntry,
  NAV_CONTROLS,
  NAV_ENTRY_IDS,
  NAV_KEYS,
  type NavEntryId,
  navEntryForWindow,
} from './nav-effects.js';
import { createOrdersRefusal } from './orders-refusal.js';
import type { PapersSeam } from './paper-cards.js';
import {
  type BuildingPick,
  type CanPlaceAt,
  createPlacementController,
  type GatePreview,
  type GateSites,
  type HouseLookSource,
  type PalisadeGateProbeView,
  type PalisadePlacementMode,
  type PlacementClickAsks,
  type RoadPreview,
  type StandingStructure,
} from './placement.js';
import { canBecomeOptions } from './residents/can-become.js';
import { NO_RESIDENT_FILTERS } from './residents/rows.js';
import type { ResidentsSeam } from './residents/seam.js';
import { createSpeedControl } from './speed-control.js';
import { type ClientPoint, createWallDemolishBrush } from './wall-demolish.js';
import type { ToolWindow } from './window-shell.js';
import { createToolWindows } from './windows.js';

/** Painted-icon size in a window head (design px). */
const TITLE_ART_PX = 43;
/** Design px between the notification column's foot and the minimap's top edge. */
const NOTICE_MINIMAP_GAP = 16;

/** The Knowledge window's seam: everything but the thumbnails, which the panel already keeps. */
export interface KnowledgeSource {
  createView(thumbs: BuildingThumbs): Promise<KnowledgeView>;
  /** Read the seat as of now. */
  refresh(): Promise<void>;
  buildingId(typeId: number): string | undefined;
}

/** Graphics rows for the quick row's palisade tools; null when the map catalog has no such row. */
export interface PalisadeTools {
  readonly wall: number | null;
  readonly gate: number | null;
  /** The stone wall kit in the tool's order; empty when the map catalog has none. */
  readonly kit: readonly KitPiece[];
}

export interface ToolPanelOptions {
  readonly settlerName: (entity: SnapshotEntity) => string;
  readonly canvas: HTMLCanvasElement;
  /** Where the beam and the construction window mark the controls a script may highlight. */
  readonly highlights: HudControls;
  /** The DOM plane the beam, the system bar, the notification column and the central windows mount on. */
  readonly plane: HTMLElement;
  /** What a window dimming the map hands on, since it covers the map's canvas. */
  readonly cameraGestures: CameraGestures;
  /** The caller's node standing first in the system bar (`HudSystemBarDeps.lead`). */
  readonly barLead?: HTMLElement;
  /** The buildings the construction window lists. */
  readonly buildings: readonly MenuBuildingEntry[];
  /** What the Knowledge window reads; its view loads on the first open. */
  readonly knowledge: KnowledgeSource;
  /** Every building type's localized name, for the notes, the papers and the placement strip. */
  readonly buildingLabels: ReadonlyMap<number, string>;
  /** Localized name of a profession, good, or building a note names; undefined when no catalog names it. */
  readonly technologyName: (kind: 'job' | 'good' | 'house', typeId: number) => string | undefined;
  /** A good's localized name, for the paper that permits producing it. */
  readonly goodLabel: (typeId: number) => string | undefined;
  /** The content set's goods, so the summary can name a stock entry by its stable string id. */
  readonly goods: readonly { readonly typeId: number; readonly id: string }[];
  /** The pack the map draws with, or null for the original's art; DOM good icons follow it. */
  readonly pack: PresentationPack | null;
  /** Localized name of a vehicle type, which leads its refused-order notes. */
  readonly vehicleLabel: (typeId: number) => string | undefined;
  /** Language for the decoded UI strings, falling back to the authored catalog when absent. */
  readonly lang: string;
  /** Resolved player key bindings; the input layer reads the pause key from it. */
  readonly bindings: KeyBindings;
  /** The seat's own tribe: the construction window's default nation, and the one roads and walls lay
   *  for. */
  readonly tribe: number;
  /** The nations the seat may build houses of, its own first; the construction window reads it a tick. */
  readonly buildTribes: () => readonly number[];
  /** The looks the construction window offers and the admin tool stands. */
  readonly houseLooks: HouseLookSource;
  /** Bumped when an answer the construction window reads changes: availability, nations or papers. */
  readonly constructionAnswersVersion: () => number;
  /** The construction window's stored grid or list view; a pick persists through
   *  `onConstructionViewChange`. */
  readonly constructionView: CatalogueView;
  readonly onConstructionViewChange: (view: CatalogueView) => void;
  /** The building whose body stands for a nation on the construction window's switch. */
  readonly nationEmblemType?: number;
  /** The player slot a placed building is owned by. */
  readonly owner: number;
  /** Whose notes the column shows. */
  readonly viewer: ViewerSeat;
  /** A spectator's seat picker on the system bar: the seats it may watch and where its choice goes. */
  readonly observer?: {
    readonly enabled?: () => boolean;
    readonly seats: readonly ObserverSeatEntry[];
    /** The nick of the person sitting a seat now; absent outside a relayed game. */
    readonly nickOf?: (player: number) => string | undefined;
    readonly onWatch: (target: WatchTarget) => void;
    /** Each seat's standing, shown on the bar while no single seat is watched. */
    readonly standings: () => readonly SeatStanding[];
    /** A seat's army, read while its standing's breakdown is open. */
    readonly army: (player: number) => SeatArmy;
    /** Opens the match's summary as it stands; given to a local spectator alone. */
    readonly matchSummary?: () => void;
  };
  /** Submit a seat command into the sim. */
  readonly enqueue: (command: PlayerCommand) => void;
  /** The admin channel, for the debug tools' finished walls, roads and buildings; absent where world
   *  edits are off. */
  readonly enqueueTrusted?: (command: Command) => void;
  /** The assistant window's live state, commands and tooltip chip. */
  readonly assistant: AssistantSource;
  /** The construction window's papers seam (reads the sim's papers list, named for display). */
  readonly papers: PapersSeam;
  /** The residents window's seam: the seat's people, the sim's trade rule and the selection. */
  readonly residents: ResidentsSeam;
  /** The statistics window's seam: the session's statistics reads, the viewed seat and its idle men. */
  readonly statistics: StatisticsSeam;
  /** The roster of discovered players, one row each, which the diplomacy window reads while it is open. */
  readonly diplomacy: DiplomacySource;
  /** The diplomacy map, which mounts after the panel and over the minimap: a central window the beam does
   *  not open, never standing with another. */
  readonly diplomacyMap: ToolWindow & {
    /** False when the map may not stand now. */
    open(): boolean;
  };
  /** The open diplomacy window holds the game, as the mission book does; the map holds it on its own. */
  readonly onDiplomacyHold?: (held: boolean) => void;
  /** The discovered players and their stance toward the viewer, which the message centre reads a tick. */
  readonly metSeats: () => readonly MetSeat[];
  /** The viewer's fog, null with fog off or the whole map in view: a note about another seat points only
   *  at ground it knows. */
  readonly fogView: () => FogView | null;
  /** A seat's roster name, which the diplomacy rows withhold for the viewer's own and unmet seats. */
  readonly seatNameOf?: (player: number) => string | undefined;
  /** Convert a client (CSS) point to a map tile, or `null` off the map - the placement target. */
  readonly screenToTile: (clientX: number, clientY: number) => { col: number; row: number } | null;
  /** The sim's live placement rule (`SessionHost.placementProbe`), which gates the placement click. */
  readonly canPlaceAt: CanPlaceAt;
  readonly canPlacePalisadeAt?: (
    gfxIndex: number,
    owner: number,
    col: number,
    row: number,
    overUpgradeGround?: boolean,
  ) => boolean;
  readonly palisadeBuiltAt?: (owner: number, col: number, row: number) => boolean;
  readonly palisadeAnswersKey?: () => string;
  readonly palisadeGateProbe?: (col: number, row: number) => PalisadeGateProbeView | null;
  readonly palisadeGateSites?: () => GateSites;
  /** Where a road site may be ordered; absent, the road tool stays disabled. */
  readonly canPlaceRoadAt?: (col: number, row: number, overUpgradeGround?: boolean) => boolean;
  /** Whether a road or a road site already lies on a node. */
  readonly roadBuiltAt?: (col: number, row: number) => boolean;
  readonly roadAnswersKey?: () => string;
  /** The seat's own road site on a node, which the road tool's Alt line cancels. */
  readonly ownRoadSiteAt?: (col: number, row: number) => number | null;
  /** The seat's own wall or gate drawn on top under each client point, which the wall brush tears down;
   *  absent, its button stays disabled. */
  readonly ownWallsAt?: (points: readonly ClientPoint[]) => readonly (number | null)[];
  /** The placement rules a click asks the sim as it lands. */
  readonly placementClickAsks?: PlacementClickAsks;
  /** The wall and closed-gate graphics rows the quick row's palisade and gate tools place; a missing
   *  row leaves its button disabled. */
  readonly palisadeTools?: PalisadeTools;
  /** `owner`'s wall pieces standing or ordered, which the stone wall tool's held piece joins. */
  readonly wallPiecesOf?: (owner: number) => readonly LaidPiece[];
  readonly onSpeedChange: (spec: GameSpeedStateSpec, cause: GameSpeedChangeCause) => void;
  /** The system bar's dev-only tempos (`HudSystemBarDeps.devSpeeds`). */
  readonly devSpeeds?: boolean;
  /** The watch's progress cell (`HudSystemBarDeps.replay`): the tick the playback stands at over
   *  the tick its recording ends on. */
  readonly replay?: { readonly untilTick: number };
  /** Whether the session clock stands, so the bar lights the pause for any stop, not only its own. */
  readonly clockPaused?: () => boolean;
  /** True while an overlay outside the panel holds the game paused; a speed press then waits. */
  readonly pauseHeld?: () => boolean;
  /** Client (CSS px) → Pixi screen px mapper, shared with the unit controls. */
  readonly screenScale: (canvas: HTMLCanvasElement) => { sx: number; sy: number; rect: DOMRect };
  /** True when a higher HUD overlay covers this client point; the panel yields the left click there so
   *  hit priority follows draw order. Right-click (cancel placement) is deliberately not deferred. */
  readonly deferToOverlay?: (clientX: number, clientY: number) => boolean;
  readonly onSystemMenu?: () => void;
  /** Open the game menu on its load or save page; load is absent where the session cannot swap worlds. */
  readonly onLoadGame?: () => void;
  readonly onSaveGame?: () => void;
  /** The quicksave and quickload keys; quickload is absent where loading is. */
  readonly onQuickLoad?: () => void;
  readonly onQuickSave?: () => void;
  /** The HUD-toggle hotkey was pressed. */
  readonly onToggleHud?: () => void;
  readonly onToggleReveal?: () => void;
  /** True while a modal screen owns the keyboard, so Escape is not the shell's to take. */
  readonly modalOpen?: () => boolean;
  /** True while the unit controls would take an Escape (a job list, an armed pick, a selection); the
   *  game menu's Escape waits for that too. */
  readonly escapeClaimed?: () => boolean;
  /** The mission book's pages and goals; absent, the book stays empty. */
  readonly mission?: MissionReader;
  readonly missionBriefingHistory?: () => readonly number[];
  readonly missionPictureUrl?: (file: string) => string | null;
  /** The briefing as of now, which the mission book opens on from the beam. */
  readonly askMissionBriefing?: () => Promise<MissionBriefingAnswer>;
  /** The human a briefing picture of a mission id shows; absent, those pictures draw nothing. */
  readonly missionHuman?: MissionHumanLookup;
  /** Bumped when a mission read above lands anew, which rebuilds an open mission book. */
  readonly missionAnswersVersion?: () => number;
  /** How the mission book reads the map's texts in another language. */
  readonly missionTranslation?: MissionBookTranslation;
  /** The open mission book holds the game. */
  readonly onMissionHold?: (held: boolean) => void;
  /** Whether a held pause stops the clock; false on a shared clock. */
  readonly pauseStopsClock?: boolean;
  /** A world view's "show on map" was pressed. */
  readonly onShowOnMap?: (target: MapViewTarget) => void;
  /** A briefing callback centres the main view. */
  readonly onCentreView?: (target: BriefingViewTarget) => void;
  /** Speaks a briefing page's narration; absent, the book is silent. */
  readonly missionVoice?: BriefingVoicePlayer;
  /** The films the mission book's posters play; absent, a poster is a plain picture. */
  readonly missionFilms?: BookFilms;
  /** The map's sprite sheet, which draws a settler on its notice card and a building on its
   *  construction card; absent leaves the thumbnails bare. */
  readonly sheet?: SpriteSheet;
  /** Owner slot to team-colour slot for those figures; absent means identity. */
  readonly playerColourOf?: (player: number) => number;
  /** A pressed card: centre the view on the target and select it. */
  readonly onSelectMessageTarget?: (target: MessageTarget) => void;
  /** An attack note just shown as a new card, at its hit. */
  readonly onAttackShown?: (at: HalfCellNode) => void;
  /** Every note the column shows that a frame raised, new or repeated. */
  readonly onNoteShown?: (note: ShownNote) => void;
  /** Set, the notification column shows one note of every type (`?debug=notices`). */
  readonly noticeGallery?: NoticeGallery;
  /** Whether each settings-filtered notice still raises; absent, all raise. */
  readonly noticeFilter?: NoticeFilter;
  /** The seat's workshops and the sim's diagnosis of their workers, for the stalled-workshop notes. */
  readonly prayerNeeds?: ReadonlySet<number> | undefined;
  readonly workshops?: WorkshopSeam;
  /** The sim's read of the seat's building sites' supply, for the shortage notes. */
  readonly sites?: SiteSeam;
  /** The vehicle build sites, which an unlock note lists as vehicles. */
  readonly isVehicleSite?: (typeId: number) => boolean;
  /** The GUI click feedback: every pressed button confirms, a cancelled hold fails. Absent, silent. */
  readonly onUiCue?: (cue: UiCue) => void;
  /** A relayed game's network panel feed; absent, the network window and its hotkey do not exist. */
  readonly network?: NetPanelSource;
}

export interface ToolPanelController {
  /** The decoded UI string lookup the panel resolved for its language, shared with sibling overlays. */
  readonly uiString: UiString;
  /** The sheet's recoloured-frame cache, shared with the details panels' figure painters. */
  readonly figureFrames: FigureFrames;
  readonly paintNationEmblem: NationEmblemPainter;
  /** The diplomacy window on `player`'s page, as a press on the beam opens it. */
  showNation(player: number): void;
  /** The diplomacy window as its beam entry opens it; an open one stays as it is. */
  openDiplomacy(): void;
  /** The diplomacy map's key and button. */
  toggleDiplomacyMap(): void;
  /** Open the mission book (the map's briefing and goals), as the session start does; on `page` when a
   *  script asked for one, which holds the game while it shows. */
  openMission(page?: number): void;
  /** The on-screen info lines a map script writes for the seat, top to bottom. */
  setInfoLines(lines: readonly MissionInfoRow[]): void;
  /** The match mode marked under the goal slip, as a map's mode names it; null for none. */
  setModeMark(text: string | null): void;
  /** Hide the info lines with the rest of the HUD. Hiding closes the open windows, so none is left
   *  taking presses unseen; a window opened while hidden shows. */
  setHudHidden(hidden: boolean): void;
  /** The central windows the beam opens, for a window opened elsewhere that shares the centre (the
   *  trade window): one central window at a time. The building panel opens two of them on its subject. */
  readonly centralWindows: CentralWindows & BuildingPanelWindows;
  /** True while a held placement, plan or tool takes every canvas press. */
  claimsPointer(): boolean;
  /** The building being placed, its nation and paying plan, or null when not in build mode. */
  placementBuilding(): BuildingPick | null;
  /** The source wall/gate graphics row currently held for placement. */
  palisadeGfxIndex(): number | null;
  palisadeMode(): PalisadePlacementMode | null;
  /** The seat the held wall or gate is laid for. */
  palisadeOwner(): number | null;
  /** The road tool is held. */
  roadActive(): boolean;
  /** The seat the held road tool lays for; null while it is not held. */
  roadOwner(): number | null;
  /** The wall brush's doomed mark on the wall under `pointer`; null while the brush is not held. */
  wallDemolishHighlight(pointer: ClientPoint | null): readonly TargetMark[] | null;
  roadPreview(tile: LineNode | null): RoadPreview | null;
  /** Hold a placement that stands `structure` finished for `owner` through the admin channel; false when
   *  the map offers no such tool or world edits are off. */
  enterStanding(structure: StandingStructure, owner: number, tribe: number): boolean;
  /** Drop a held placement or plan, as Esc does. */
  cancelPlacement(): void;
  /** Drop every held mode, the plan a cancelled placement hands back included. */
  cancelAllHeld(): void;
  /** Drop a held placement only when it is the admin tool's finished structure. */
  cancelStanding(): void;
  /** A right press off the game canvas: true when it called a held mode off, so it orders nothing. */
  callOffHeld(press: MouseEvent): boolean;
  palisadePreview(tile: LineNode | null): readonly LinePreviewNode[] | null;
  gatePreview(tile: LineNode | null): GatePreview | null;
  /** The started wall line, for the reach wash; null before its first click. */
  activeLine(): ActiveLine | null;
  /** Where the wall tool's first click starts a line; null outside it or once a line started. */
  lineStarts(): LitNodes | null;
  /** The gate tool's lit spans; null outside the gate tool. */
  gateSites(): GateSites | null;
  /** Per-frame hook: the tick's model feeds the summary bar and the windows that show its figures, and
   *  the lobby peace's deadline (null for none) the bar's countdown. */
  update(model: HudModel, peaceHoldsUntil: number | null): void;
  /** Per-frame hook: why the seat's orders are refused, null while they are accepted. While refused, a
   *  standing line says why, and the construction window and every placement refuse to open. */
  setOrdersRefused(reason: string | null): void;
  /** The world views the open mission book shows this frame; read after {@link update}. */
  mapViews(): readonly MapViewFrame[];
  /** Per-frame hook for the notification column: this frame's unfiltered sim events, the snapshot
   *  after them and the entities its steps removed. */
  presentMessages(
    snapshot: WorldSnapshot,
    events: readonly SimEvent[],
    departed: readonly EntitySnapshot[],
    alpha: number,
  ): void;
  /** The settlers the displayed notifications are about, read after {@link presentMessages}: the same
   *  set until that may have changed. */
  notedSettlers(): ReadonlySet<number>;
  /** Per-frame hook for the residents window's row figures; `alpha` is the frame's inter-tick
   *  fraction. */
  presentFigures(snapshot: WorldSnapshot, alpha: number): void;
  /** Tell the player, in the notification column, that the settings named by `labels` take effect when
   *  the map starts again; no labels withdraws that note. */
  noteSettingsRestart(labels: readonly string[]): void;
  /** Tell the player, in the notification column, that a trader's route refused a house of `player` at
   *  `at` because the two tribes are not friends both ways. */
  noteTradeRefused(player: number, at: HalfCellNode | null): void;
  /** Show the session's clock as it stands, without pushing to the loop: a change made elsewhere. */
  syncSpeed(control: GameSpeedControl): void;
  /** How the speed segments read beside the control; while `held`, the pause and speed presses are
   *  refused, from the bar and the keys alike. */
  setSpeedLook(look: SpeedBarLook | null): void;
  /** Re-read the beam's keys into its tips after the player rebinds them mid-game. */
  showKeys(): void;
  /** Open the network window alone, as the game menu and the net status line do; nothing outside a
   *  relayed game. */
  openNetwork(): void;
  closeNetwork(): void;
  /** True while the network window is open; the chat log and the net status line step aside for it. */
  networkOpen(): boolean;
  /** Hang `node` just left of the top-right bar; null takes it down. */
  hangBesideBar(node: HTMLElement | null): void;
  dispose(): void;
}

interface ToolPanelAssets {
  readonly strings: GuiStrings | null;
  readonly history: HypertextBook | null;
}

/** The road button's tooltip: its key, when bound, and what a stone paves. */
function roadToolHint(key: string | null): string {
  const copy = messages().hud.construction;
  return key === null ? `${copy.road}: ${copy.roadHint}` : `${copy.road} (${key}): ${copy.roadHint}`;
}

/** The palisade button's tooltip: its label and key, when bound. */
function palisadeToolHint(key: string | null): string {
  const label = messages().hud.construction.palisade;
  return key === null ? label : `${label} (${key})`;
}

/** The stone wall button's tooltip: its key, when bound, and what a piece is made of. */
function stoneWallToolHint(key: string | null): string {
  const copy = messages().hud;
  const label = key === null ? copy.stoneWall : `${copy.stoneWall} (${key})`;
  return `${label}: ${copy.construction.stoneWallHint}`;
}

const assetsByLanguage = new Map<string, Promise<ToolPanelAssets>>();

function loadToolPanelAssets(lang: string): Promise<ToolPanelAssets> {
  let assets = assetsByLanguage.get(lang);
  if (assets !== undefined) return assets;
  assets = Promise.all([loadGuiStrings(lang), loadGuiHistory(lang)]).then(([strings, history]) => ({
    strings,
    history,
  }));
  assetsByLanguage.set(lang, assets);
  // A rejected load would otherwise pin every later mount to the one transient failure.
  void assets.catch(() => assetsByLanguage.delete(lang));
  return assets;
}

const NO_FRAMES: readonly MapViewFrame[] = [];

/** The beam's seven entries: painted icons from the ui pack, the wooden token for the residents. */
function navEntries(): readonly HudNavEntry<NavEntryId>[] {
  const labels = messages().hud.shell.nav;
  return NAV_ENTRY_IDS.map((id) => ({
    id,
    label: labels[id],
    art: id === 'residents' ? RESIDENTS_TOKEN : paintedIcon(id, ACTION_ART_PX),
  }));
}

/** Mount the tool panel's shell regions and windows on the DOM plane. Async because it loads the
 *  optional decoded GUI strings and history book. */
export async function mountToolPanel(opts: ToolPanelOptions): Promise<ToolPanelController> {
  const { canvas, enqueue, plane, network } = opts;

  const { strings, history } = await loadToolPanelAssets(opts.lang);

  const labelByType = opts.buildingLabels;

  const domParts: { dispose(): void }[] = [];
  let input: ToolPanelInput | null = null;
  const disposeAll = (): void => {
    input?.dispose();
    for (const part of domParts.splice(0).reverse()) part.dispose();
  };
  try {
    const uiString = uiStringLookup(strings);
    const ctx: PanelContext = {
      uiString,
      cue: opts.onUiCue ?? ((): void => undefined),
    };

    const nameOfPaper = (paper: Paper): string =>
      paperLabel(paper, {
        uiString: ctx.uiString,
        buildingLabel: (typeId) => labelByType.get(typeId),
        jobLabel: (typeId) => {
          const def = professionDefForJob(typeId);
          return def === undefined ? undefined : professionLabel(def.key);
        },
        goodLabel: opts.goodLabel,
      });
    const strip = createPlacementStrip(plane);
    domParts.push(strip);
    const { ownWallsAt } = opts;
    const wallBrush = createWallDemolishBrush({
      strip,
      wallsAt: (points) => ownWallsAt?.(points) ?? [],
      demolish: (wall) => enqueue({ kind: 'demolishPalisade', palisade: wall as Entity }),
      cue: ctx.cue,
    });
    const wallKit = opts.palisadeTools?.kit ?? [];
    const piecePalette = createWallPiecePalette(strip.attach, wallKit, opts.assistant.tooltip, (index) => {
      ctx.cue('confirm');
      placement.holdPiece(index);
    });
    domParts.push(piecePalette);
    const placement = createPlacementController({
      ctx,
      strip,
      // The brush and a placement share the strip and the canvas: holding one drops the other.
      onHold: () => wallBrush.cancel(),
      refused: () => refusal.reason() !== null,
      labelByType,
      enqueue,
      screenToTile: opts.screenToTile,
      canPlaceAt: opts.canPlaceAt,
      ...(opts.canPlacePalisadeAt !== undefined ? { canPlacePalisadeAt: opts.canPlacePalisadeAt } : {}),
      ...(opts.palisadeBuiltAt !== undefined ? { palisadeBuiltAt: opts.palisadeBuiltAt } : {}),
      ...(opts.palisadeAnswersKey !== undefined ? { palisadeAnswersKey: opts.palisadeAnswersKey } : {}),
      ...(opts.palisadeGateProbe !== undefined ? { palisadeGateProbe: opts.palisadeGateProbe } : {}),
      ...(opts.palisadeGateSites !== undefined ? { palisadeGateSites: opts.palisadeGateSites } : {}),
      ...(opts.canPlaceRoadAt !== undefined ? { canPlaceRoadAt: opts.canPlaceRoadAt } : {}),
      ...(opts.roadBuiltAt !== undefined ? { roadBuiltAt: opts.roadBuiltAt } : {}),
      ...(opts.roadAnswersKey !== undefined ? { roadAnswersKey: opts.roadAnswersKey } : {}),
      ...(opts.ownRoadSiteAt !== undefined ? { ownRoadSiteAt: opts.ownRoadSiteAt } : {}),
      ...(opts.placementClickAsks !== undefined ? { clickAsks: opts.placementClickAsks } : {}),
      ...(opts.enqueueTrusted !== undefined ? { enqueueTrusted: opts.enqueueTrusted } : {}),
      upgradeGroundKey: () => {
        const binding = opts.bindings.upgradeGround;
        return binding === null ? null : keyDisplayLabel(binding);
      },
      wallKit,
      onPieceHeld: (index) => piecePalette.show(index),
      ...(opts.wallPiecesOf !== undefined ? { wallPiecesOf: opts.wallPiecesOf } : {}),
      rotateKey: () => {
        const binding = opts.bindings.turnWallPiece;
        return binding === null ? null : keyDisplayLabel(binding);
      },
      tribe: opts.tribe,
      owner: opts.owner,
      // A pick hid the window for the placement; its cancel brings it back where it was, and a place-any
      // plan back into the hand it was picked with, so the next pick still spends it.
      onCancel: (paper) => {
        windows.byId.menu.resume();
        if (paper?.kind === 'placeAny') heldPaper.hold(paper);
      },
    });
    const heldPaper = createHeldPaperController(ctx, strip);
    const palisadeToolRow = (tool: ConstructionTool): number | null =>
      tool === 'palisade'
        ? (opts.palisadeTools?.wall ?? null)
        : tool === 'gate'
          ? (opts.palisadeTools?.gate ?? null)
          : null;
    const roadOffered = opts.canPlaceRoadAt !== undefined;
    const wallRow = palisadeToolRow('palisade');
    const gateRow = palisadeToolRow('gate');
    const stoneWallOffered = (opts.palisadeTools?.kit.length ?? 0) > 0;
    const toolOffered = (tool: ConstructionTool): boolean =>
      tool === 'road'
        ? roadOffered
        : tool === 'wallDemolish'
          ? ownWallsAt !== undefined
          : tool === 'stoneWall'
            ? stoneWallOffered
            : palisadeToolRow(tool) !== null;
    const keyLabel = (action: 'roadTool' | 'palisadeTool' | 'stoneWallTool'): string | null => {
      const binding = opts.bindings[action];
      return binding === null ? null : keyDisplayLabel(binding);
    };
    // A cancel runs the modes in this order, so the plan a cancelled placement hands back stays held
    // until the next cancel drops it: one rung per press.
    const held: readonly HeldMode[] = [heldPaper, placement, wallBrush];
    const cancelHeld = (): void => {
      for (const mode of held) mode.cancel();
    };

    // The slip opens the book the way the beam does; the beam's surfaces exist once the windows do.
    let openGoals: (() => void) | null = null;
    // Closing a window returns keyboard focus to the beam entry that owns it.
    let focusOwner: ((id: NavEntryId | null) => void) | null = null;
    const shellCopy = messages().hud.shell;
    const goodIdByType = new Map(opts.goods.map((g) => [g.typeId, g.id]));
    const goodTypeById = new Map(opts.goods.map((g) => [g.id, g.typeId]));
    const thumbs = createBuildingThumbs(
      opts.sheet,
      (typeId, tribe) => opts.houseLooks.standing(typeId, tribe)?.look,
    );
    const figureFrames = new FigureFrames(opts.sheet);
    const paintNationEmblem = createNationEmblems(
      opts.sheet,
      thumbs,
      figureFrames,
      opts.nationEmblemType,
      opts.playerColourOf,
    );
    const residentFigures = new LiveFigures(opts.sheet, figureFrames, opts.playerColourOf);
    const windows = createToolWindows({
      knowledgeWindow: () => {
        const window = createKnowledgeWindow({
          plane,
          title: shellCopy.nav.knowledge,
          art: paintedIcon('knowledge', KNOWLEDGE_ART_PX),
          closeLabel: shellCopy.close,
          createView: () => opts.knowledge.createView(thumbs),
          refresh: opts.knowledge.refresh,
          buildingId: opts.knowledge.buildingId,
        });
        window.onDismiss(() => focusOwner?.('knowledge'));
        return window;
      },
      missionBook: () => {
        const book = createMissionBook({
          plane,
          camera: opts.cameraGestures,
          reader: opts.mission ?? NO_MISSION,
          briefingHistory: opts.missionBriefingHistory ?? (() => []),
          askBriefing: opts.askMissionBriefing ?? (() => Promise.resolve({ history: [], page: null })),
          history,
          missionHuman: opts.missionHuman ?? ((): null => null),
          answersVersion: opts.missionAnswersVersion ?? ((): number => 0),
          ...(opts.missionTranslation !== undefined ? { translation: opts.missionTranslation } : {}),
          pictureUrl: opts.missionPictureUrl ?? hypertextPictureUrl,
          pauseStopsClock: opts.pauseStopsClock ?? false,
          onHold: (held) => opts.onMissionHold?.(held),
          onShowOnMap: (target) => opts.onShowOnMap?.(target),
          onCentreView: (target) => opts.onCentreView?.(target),
          onSlipOpen: () => openGoals?.(),
          bookKey: () => {
            const binding = opts.bindings.mission;
            return binding === null ? null : keyDisplayLabel(binding);
          },
          cue: ctx.cue,
          ...(opts.missionVoice === undefined ? {} : { voice: opts.missionVoice }),
          ...(opts.missionFilms === undefined ? {} : { films: opts.missionFilms }),
        });
        book.onDismiss(() => focusOwner?.('mission'));
        return book;
      },
      residentsWindow: () => {
        const window = createResidentsWindow({
          plane,
          rows: opts.residents.rows,
          tick: opts.residents.tick,
          canBecome: opts.residents.canBecome,
          ...(opts.residents.answersVersion !== undefined
            ? { answersVersion: opts.residents.answersVersion }
            : {}),
          trades: canBecomeOptions(),
          selection: opts.residents.selection,
          onSelect: opts.residents.onSelect,
          ...(opts.residents.paintGood !== undefined ? { icons: opts.residents.paintGood } : {}),
          cue: ctx.cue,
        });
        window.onDismiss(() => focusOwner?.('residents'));
        return window;
      },
      ...(network !== undefined
        ? {
            networkWindow: () => createNetworkWindow({ plane, source: network, cue: ctx.cue }),
          }
        : {}),
      constructionWindow: (seam) => {
        const window = createConstructionWindow({
          plane,
          tooltip: opts.assistant.tooltip,
          highlights: opts.highlights,
          entries: seam.entries,
          thumbs,
          pack: opts.pack,
          goodIdOf: (goodType) => goodIdByType.get(goodType),
          goodLabel: (goodType) => opts.goodLabel(goodType) ?? `#${goodType}`,
          papers: () => opts.papers.read(),
          papersBanned: () => opts.papers.banned(),
          paperLabel: nameOfPaper,
          buildingLabel: (typeId) => labelByType.get(typeId) ?? `#${typeId}`,
          homeTribe: opts.tribe,
          buildTribes: opts.buildTribes,
          houseLooks: (typeId, tribe) => opts.houseLooks.offered(typeId, tribe),
          answersVersion: opts.constructionAnswersVersion,
          ...(opts.nationEmblemType !== undefined ? { emblemType: opts.nationEmblemType } : {}),
          onPick: seam.onPick,
          tools: CONSTRUCTION_TOOLS.filter(toolOffered),
          toolHints: {
            road: roadToolHint(keyLabel('roadTool')),
            palisade: palisadeToolHint(keyLabel('palisadeTool')),
            stoneWall: stoneWallToolHint(keyLabel('stoneWallTool')),
            wallDemolish: messages().hud.construction.wallDemolishTip,
          },
          onPickTool: (tool) => {
            if (tool === 'road') {
              placement.enterRoad();
              return;
            }
            if (tool === 'wallDemolish') {
              placement.cancel();
              wallBrush.enter();
              return;
            }
            if (tool === 'stoneWall') {
              placement.enterWallPieces();
              return;
            }
            const gfxIndex = palisadeToolRow(tool);
            if (gfxIndex !== null) placement.enterPalisade(gfxIndex, tool === 'gate' ? 'gate' : 'wall');
          },
          onPickPaper: seam.onPickPaper,
          onHelp: seam.onHelp,
          view: opts.constructionView,
          onViewChange: opts.onConstructionViewChange,
          cue: ctx.cue,
        });
        window.onDismiss(() => focusOwner?.('build'));
        return window;
      },
      buildings: opts.buildings,
      assistantWindow: () => {
        const window = createAssistantWindow({
          ...opts.assistant,
          plane,
          art: paintedIcon('assistant', TITLE_ART_PX),
          goodTypeOf: (goodId) => goodTypeById.get(goodId),
          goodIdOf: (goodType) => goodIdByType.get(goodType),
          goodLabel: (goodType) => opts.goodLabel(goodType) ?? `#${goodType}`,
          cue: ctx.cue,
        });
        window.onDismiss(() => focusOwner?.('assistant'));
        return window;
      },
      statisticsWindow: () => {
        const window = createStatisticsWindow({
          plane,
          art: paintedIcon('statistics', TITLE_ART_PX),
          naming: {
            jobLabel: (jobType) => opts.technologyName('job', jobType),
            goodLabel: opts.goodLabel,
            buildingLabel: (typeId) => labelByType.get(typeId),
            goodIdOf: (goodType) => goodIdByType.get(goodType),
            ...(opts.assistant.paintGood !== undefined ? { paintGood: opts.assistant.paintGood } : {}),
          },
          seam: opts.statistics,
          tooltip: opts.assistant.tooltip,
          cue: ctx.cue,
        });
        window.onDismiss(() => focusOwner?.('statistics'));
        return window;
      },
      heldPaper,
      diplomacyWindow: () => {
        const window = createDiplomacyWindow({
          plane,
          source: opts.diplomacy,
          art: paintedIcon('diplomacy', TITLE_ART_PX),
          paintGood: opts.assistant.paintGood,
          tooltip: opts.assistant.tooltip,
          cue: ctx.cue,
          paintEmblem: paintNationEmblem,
          onOpenMap: () => {
            if (!opts.diplomacyMap.open()) return false;
            closeAllBut(opts.diplomacyMap);
            return true;
          },
          onHold: (held) => opts.onDiplomacyHold?.(held),
          mapKey: () => {
            const binding = opts.bindings.diplomacyMap;
            return binding === null ? null : keyDisplayLabel(binding);
          },
        });
        window.onDismiss(() => focusOwner?.('diplomacy'));
        return window;
      },
      diplomacyMap: opts.diplomacyMap,
      onPickBuilding: (pick) => placement.enter(pick),
    });
    domParts.push(windows);
    /** One central window at a time: every window but `target` shuts. */
    const closeAllBut = (target: ToolWindow): void => {
      for (const window of Object.values(windows.byId)) if (window !== target) window.close();
    };

    const surfaces = { windows: windows.byId, cancelHeld };
    const toggleDiplomacyMap = (): void => {
      opts.diplomacyMap.toggle();
      if (opts.diplomacyMap.isOpen()) closeAllBut(opts.diplomacyMap);
    };
    /** Not a beam entry, but one central window at a time all the same: every other one closes.
     *  `open` true keeps an open window open; false toggles it, as its hotkey does. */
    const showNetwork = (open: boolean): void => {
      const target = windows.byId.network;
      closeAllBut(target);
      if (!open || !target.isOpen()) target.toggle();
    };
    openGoals = () => applyNavEntry(surfaces, 'mission', () => windows.mission.openGoals());
    /** The book's views in canvas px, the same array while neither they nor the canvas moved. */
    let framed: { views: readonly BookView[]; key: string; frames: readonly MapViewFrame[] } | null = null;
    const bookFrames = (views: readonly BookView[]): readonly MapViewFrame[] => {
      if (views.length === 0) return NO_FRAMES;
      const { sx, sy, rect } = opts.screenScale(canvas);
      const key = `${sx},${sy},${rect.left},${rect.top}`;
      if (framed?.views === views && framed.key === key) return framed.frames;
      const frames = views.map((v): MapViewFrame => {
        const toCanvas = (r: ClientRect) => ({
          x: (r.left - rect.left) * sx,
          y: (r.top - rect.top) * sy,
          w: r.width * sx,
          h: r.height * sy,
        });
        const box = toCanvas(v.box);
        // Canvas px per design px of the book, which is the world's scale in a map view.
        const perDesign = v.designW === 0 ? 1 : box.w / v.designW;
        return {
          box,
          clip: toCanvas(v.clip),
          target: v.target,
          focusX: v.focusX * perDesign,
          focusY: v.focusY * perDesign,
          scale: perDesign * v.zoom,
          ...(v.soloFill !== undefined ? { soloFill: v.soloFill } : {}),
          ...(v.still !== undefined ? { still: v.still } : {}),
        };
      });
      framed = { views, key, frames };
      return frames;
    };
    /** A tool key takes up its placement and confirms once it is held; a refused seat's fails instead. */
    const holdTool = (enter: () => void): void => {
      enter();
      if (placement.isActive()) ctx.cue('confirm');
    };
    /** A beam press or its key; the construction window stays shut while the seat's orders are refused. */
    const pressNav = (id: NavEntryId): void => {
      if (id === 'build' && refusal.reason() !== null) {
        ctx.cue('fail');
        return;
      }
      ctx.cue('confirm');
      applyNavEntry(surfaces, id);
    };
    const nav = createHudNav(plane, shellCopy.navLabel, navEntries(), pressNav);
    domParts.push(nav);
    const refusal = createOrdersRefusal({
      plane,
      nav,
      dropHeld: () => {
        cancelHeld();
        windows.byId.menu.close();
      },
    });
    domParts.push(refusal);
    for (const id of NAV_ENTRY_IDS) {
      const button = nav.button(id);
      if (button === undefined) continue;
      domParts.push({
        dispose: opts.highlights.mark({ kind: 'control', control: NAV_CONTROLS[id] }, button),
      });
    }
    const showNavKeys = (): void => {
      for (const id of NAV_ENTRY_IDS) {
        const binding = opts.bindings[NAV_KEYS[id]];
        nav.setKey(id, binding === null ? null : keyDisplayLabel(binding));
      }
    };
    showNavKeys();
    focusOwner = (id) => {
      if (id !== null) nav.focus(id);
    };

    let speedHeld = false;
    const speed = createSpeedControl({
      onSpeedChange: opts.onSpeedChange,
      onShow: (control) => systemBar.setSpeed(control),
      held: () => speedHeld || opts.pauseHeld?.() === true,
      ...(opts.clockPaused !== undefined ? { clockPaused: opts.clockPaused } : {}),
    });
    const systemBar = createHudSystemBar(plane, {
      ...(opts.replay !== undefined ? { replay: opts.replay } : {}),
      ...(opts.observer !== undefined
        ? {
            observer: {
              seats: opts.observer.seats,
              nickOf: opts.observer.nickOf,
              ...(opts.observer.enabled === undefined ? {} : { enabled: opts.observer.enabled }),
              viewer: opts.viewer,
              playerColourOf: opts.playerColourOf,
              onWatch: opts.observer.onWatch,
              standings: opts.observer.standings,
              army: opts.observer.army,
              matchSummary: opts.observer.matchSummary,
              bindings: opts.bindings,
            },
          }
        : {}),
      summary: {
        paintGood: opts.assistant.paintGood,
        goodIdOf: (goodType) => goodIdByType.get(goodType),
        goodLabel: (goodId) => {
          const typeId = goodTypeById.get(goodId);
          return (typeId === undefined ? undefined : opts.goodLabel(typeId)) ?? goodId;
        },
      },
      onPauseToggle: () => ctx.cue(speed.togglePause() ? 'confirm' : 'fail'),
      onSpeed: (running) => ctx.cue(speed.setRunning(running) ? 'confirm' : 'fail'),
      ...(opts.devSpeeds !== undefined ? { devSpeeds: opts.devSpeeds } : {}),
      onMenu: () => {
        ctx.cue('confirm');
        opts.onSystemMenu?.();
      },
      ...(opts.barLead !== undefined ? { lead: opts.barLead } : {}),
    });
    domParts.push(systemBar);
    speed.refresh();

    const tradesByType = new Map(opts.buildings.map((entry) => [entry.typeId, entry.trades]));
    // The viewer seat's stock as the last presented model has it, read by the assistant's reminders.
    let stockLines: HudModel['stocks'] = [];
    let stockByType: ReadonlyMap<number, number> | null = null;
    const stockOf = (goodId: string): number => {
      stockByType ??= new Map(stockLines.map((line) => [line.goodType, line.amount]));
      const goodType = goodTypeById.get(goodId);
      return goodType === undefined ? 0 : (stockByType.get(goodType) ?? 0);
    };
    const messageCenter = createMessageCenter({
      settlerName: opts.settlerName,
      ctx,
      plane,
      bottomInset: () => {
        const reserve = minimapReserve(plane);
        return reserve === null
          ? NOTICE_MINIMAP_GAP
          : planeSize(plane).height - reserve.y + NOTICE_MINIMAP_GAP;
      },
      sheet: opts.sheet,
      figureFrames,
      buildingThumbs: thumbs,
      playerColourOf: opts.playerColourOf,
      viewer: opts.viewer,
      buildingLabel: (typeId) => labelByType.get(typeId),
      paperLabel: nameOfPaper,
      technologyName: opts.technologyName,
      buildingTrades: (typeId) => tradesByType.get(typeId),
      vehicleLabel: opts.vehicleLabel,
      playerLabel: (player) =>
        opts.seatNameOf?.(player) ?? opts.diplomacy.rows().find((r) => r.player === player)?.name ?? null,
      metSeats: opts.metSeats,
      fogView: opts.fogView,
      onSelect: (target) => opts.onSelectMessageTarget?.(target),
      onAttackShown: opts.onAttackShown,
      onNoteShown: opts.onNoteShown,
      gallery: opts.noticeGallery,
      ...(opts.noticeFilter !== undefined ? { noticeFilter: opts.noticeFilter } : {}),
      prayerNeeds: opts.prayerNeeds,
      workshops: opts.workshops,
      sites: opts.sites,
      assistant: {
        switches: opts.assistant.switches.read,
        shortages: opts.assistant.shortages,
        stockOf,
        labelOf: (id) => messages().hud.assistant.switches[id].label,
      },
      onOpenAssistant: () => {
        const target = windows.byId.assistant;
        closeAllBut(target);
        if (!target.isOpen()) target.toggle();
      },
      isVehicleSite: opts.isVehicleSite,
    });
    domParts.push(messageCenter);

    // Esc closes the open window and hands focus back to its beam entry.
    const closeWindow = (): boolean => {
      const open = windows.openId();
      if (open === null) return false;
      if (open === 'knowledge' && windows.byId.knowledge.escape()) return true;
      windows.byId[open].close();
      focusOwner?.(navEntryForWindow(open));
      return true;
    };

    input = createToolPanelInput({
      canvas,
      held,
      bindings: opts.bindings,
      closeWindow,
      escapeTakenAbove: (event) => systemBar.takesEscape(event),
      ...(opts.modalOpen !== undefined ? { keyboardOwned: opts.modalOpen } : {}),
      ...(opts.escapeClaimed !== undefined ? { escapeClaimed: opts.escapeClaimed } : {}),
      openMenu: () => {
        ctx.cue('confirm');
        opts.onSystemMenu?.();
      },
      toggleNav: (id) => {
        nav.focus(id);
        pressNav(id);
      },
      togglePause: () => {
        speed.togglePause();
      },
      cycleSpeed: () => {
        speed.cycleRunning();
      },
      ...(opts.onLoadGame !== undefined
        ? {
            openLoad: () => {
              ctx.cue('confirm');
              opts.onLoadGame?.();
            },
          }
        : {}),
      ...(opts.onSaveGame !== undefined
        ? {
            openSave: () => {
              ctx.cue('confirm');
              opts.onSaveGame?.();
            },
          }
        : {}),
      ...(opts.onQuickLoad !== undefined ? { quickLoad: opts.onQuickLoad } : {}),
      ...(opts.onQuickSave !== undefined ? { quickSave: opts.onQuickSave } : {}),
      toggleHud: () => opts.onToggleHud?.(),
      toggleReveal: () => opts.onToggleReveal?.(),
      ...(network !== undefined
        ? {
            toggleNetwork: () => {
              ctx.cue('confirm');
              showNetwork(false);
            },
          }
        : {}),
      toggleDiplomacyMap,
      ...(roadOffered
        ? {
            roadTool: () => holdTool(() => placement.enterRoad()),
          }
        : {}),
      ...(wallRow !== null
        ? {
            palisadeTool: () => holdTool(() => placement.enterPalisade(wallRow, 'wall')),
          }
        : {}),
      ...(gateRow !== null
        ? {
            gateTool: () => holdTool(() => placement.enterPalisade(gateRow, 'gate')),
          }
        : {}),
      ...(stoneWallOffered
        ? {
            stoneWallTool: () => holdTool(() => placement.enterWallPieces()),
          }
        : {}),
      cue: ctx.cue,
      deferToOverlay: (clientX, clientY) => opts.deferToOverlay?.(clientX, clientY) === true,
    });

    return {
      uiString: ctx.uiString,
      figureFrames,
      paintNationEmblem,
      showNation: (player) =>
        applyNavEntry(surfaces, 'diplomacy', () => windows.byId.diplomacy.showNation(player)),
      openDiplomacy: () => {
        if (!windows.byId.diplomacy.isOpen()) applyNavEntry(surfaces, 'diplomacy');
      },
      toggleDiplomacyMap,
      openMission: (page) => {
        if (page !== undefined) applyNavEntry(surfaces, 'mission', () => windows.mission.showPage(page));
        else if (!windows.mission.isOpen()) applyNavEntry(surfaces, 'mission');
      },
      setInfoLines: (lines) => windows.mission.setInfoLines(lines),
      setModeMark: (text) => windows.mission.setModeMark(text),
      setHudHidden: (hidden) => {
        if (hidden) windows.closeAll();
      },
      centralWindows: {
        isOpen: () => windows.openId() !== null,
        close: () => windows.closeAll(),
        // Opened as the beam opens it, then narrowed; a trade the list cannot filter by lists everyone.
        residentsFor: (jobType) =>
          applyNavEntry(surfaces, 'residents', () => {
            const residents = windows.byId.residents;
            if (!residents.isOpen()) residents.toggle();
            // A sandbox slot's trade is rebased; the filter lists the raw trades.
            const trade = canonicalJobType(jobType);
            const offered = canBecomeOptions().find(
              ({ pick }) => pick.goodType === null && pick.jobType === trade,
            );
            residents.restore({
              ...residents.state(),
              filters: { ...NO_RESIDENT_FILTERS, canBecome: offered?.pick ?? null },
              scrollTop: 0,
            });
          }),
        knowledge: (typeId) =>
          applyNavEntry(surfaces, 'knowledge', () => windows.byId.knowledge.showBuilding(typeId)),
      },
      claimsPointer: () => held.some((mode) => mode.isActive()),
      placementBuilding: () => placement.activeBuilding(),
      palisadeGfxIndex: () => placement.activePalisade(),
      palisadeMode: () => placement.activePalisadeMode(),
      palisadeOwner: () => placement.activePalisadeOwner(),
      roadActive: () => placement.activeRoadOwner() !== null,
      roadOwner: () => placement.activeRoadOwner(),
      wallDemolishHighlight: (pointer) => wallBrush.highlight(pointer),
      roadPreview: (tile) => placement.roadPreview(tile),
      enterStanding: (structure, owner, tribe): boolean => {
        if (opts.enqueueTrusted === undefined) return false;
        switch (structure.kind) {
          case 'wall': {
            const gfxIndex = opts.palisadeTools?.wall ?? null;
            if (gfxIndex === null) return false;
            placement.enterPalisade(gfxIndex, 'standingWall', { owner, tribe });
            return true;
          }
          case 'road':
            if (!roadOffered) return false;
            placement.enterRoad({ owner, tribe });
            return true;
          case 'building': {
            const house = opts.houseLooks.standing(structure.typeId, tribe);
            if (house === undefined) return false;
            placement.enter({ ...house, paper: null, standing: { owner } });
            return true;
          }
        }
      },
      cancelPlacement: cancelHeld,
      cancelAllHeld: () => {
        // Each rung can hand at most one mode back to the one before it.
        for (let rung = 0; rung < held.length && held.some((mode) => mode.isActive()); rung++) cancelHeld();
      },
      callOffHeld: (press) => input?.callOffHeld(press) ?? false,
      cancelStanding: (): void => {
        if (placement.activeStanding()) placement.cancel();
      },
      palisadePreview: (tile) => placement.palisadePreview(tile),
      gatePreview: (tile) => placement.gatePreview(tile),
      activeLine: () => placement.activeLine(),
      lineStarts: () => placement.lineStarts(),
      gateSites: () => placement.gateSites(),
      update(model, peaceHoldsUntil): void {
        systemBar.update(model, peaceHoldsUntil);
        speed.refresh();
        windows.presentModel(model);
        if (model.stocks !== stockLines) {
          stockLines = model.stocks;
          stockByType = null;
        }
        windows.refresh();
        const open = windows.openId();
        nav.setActive(open === null ? null : navEntryForWindow(open));
        nav.setMarked('mission', windows.mission.unread(), messages().hud.missionBook.beamMark);
      },
      setOrdersRefused: (reason) => refusal.set(reason),
      mapViews: () => bookFrames(windows.mission.views()),
      presentMessages: (snapshot, events, departed, alpha) =>
        messageCenter.present(snapshot, events, departed, alpha),
      notedSettlers: () => messageCenter.notedSettlers(),
      noteSettingsRestart: (labels) => messageCenter.noteSettingsRestart(labels),
      noteTradeRefused: (player, at) => messageCenter.noteTradeRefused(player, at),
      presentFigures: (snapshot, alpha): void => {
        const residents = windows.byId.residents;
        residentFigures.paint(snapshot, residents.figureSlots(), snapshot.tick, alpha);
        residents.markDrawn(residentFigures.repainted());
      },
      syncSpeed: (control) => speed.restore(control),
      setSpeedLook(look): void {
        speedHeld = look?.kind === 'held';
        systemBar.setLook(look);
      },
      showKeys: showNavKeys,
      openNetwork: () => showNetwork(true),
      closeNetwork: () => windows.byId.network.close(),
      networkOpen: () => windows.byId.network.isOpen(),
      hangBesideBar: (node) => systemBar.setAside(node),
      dispose(): void {
        placement.dispose();
        disposeAll();
      },
    };
  } catch (error: unknown) {
    disposeAll();
    throw error;
  }
}
