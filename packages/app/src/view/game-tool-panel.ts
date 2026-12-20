import type { UiCue } from '@open-northland/audio';
import { buildingLabel } from '@open-northland/content/labels';
import type { ContentSet, WallJoint } from '@open-northland/data';
import { bcp47Tag, compareLabels, currentLocale, type Locale } from '@open-northland/i18n';
import type { SessionClock } from '@open-northland/lockstep';
import type { Camera, ElevationField, MapViewTarget, SpriteSheet } from '@open-northland/render';
import {
  type Command,
  constructionBillForType,
  type FogView,
  type HalfCellNode,
  type PlayerCommand,
  systems,
} from '@open-northland/sim';
import type { KeyBindings } from '@open-northland/ui/keybindings';
import type { MissionBriefingAnswer, MissionReader } from '@open-northland/world/game/map/mission-brief';
import type { SnapshotEntity } from '@open-northland/world/game/snapshot/index';
import type { ViewerSeat } from '@open-northland/world/game/viewer-seat';
import type { SessionHost } from '@open-northland/world/session/index';
import type { CameraGestures } from '@open-northland/world-view/camera/camera-gestures';
import { screenScale } from '@open-northland/world-view/camera/index';
import { clientToTile, type Tile } from '@open-northland/world-view/picking';
import type { KitPiece, LaidPiece } from '@open-northland/world-view/placement/wall-pieces';
import type { PresentationPack } from '@open-northland/world-view/presentation-pack';
import type { Application } from 'pixi.js';
import type { AssistantSource } from '../hud/dom/assistant-window/index.js';
import type { DiplomacySource } from '../hud/dom/diplomacy-window/model.js';
import type {
  BookFilms,
  BriefingViewTarget,
  BriefingVoicePlayer,
  MissionBookTranslation,
} from '../hud/dom/mission-book/index.js';
import type { HudControls } from '../hud/highlights.js';
import type { NetPanelSource } from '../hud/network/model.js';
import { CATALOGUE_KINDS, type MenuBuildingEntry } from '../hud/tool-panel/building-menu.js';
import type { GameSpeedChangeCause, GameSpeedStateSpec } from '../hud/tool-panel/game-speed.js';
import {
  type KnowledgeSource,
  mountToolPanel,
  type PalisadeTools,
  type ToolPanelController,
  type ToolPanelOptions,
} from '../hud/tool-panel/index.js';
import type {
  MessageTarget,
  MetSeat,
  NoticeFilter,
  NoticeGallery,
  ShownNote,
  SiteSeam,
  WorkshopSeam,
} from '../hud/tool-panel/messages/index.js';
import type { PapersSeam } from '../hud/tool-panel/paper-cards.js';
import type {
  CanPlaceAt,
  GateSites,
  HouseLook,
  HouseLookSource,
  PalisadeGateProbeView,
  PlacementClickAsks,
} from '../hud/tool-panel/placement.js';
import type { ResidentsSeam } from '../hud/tool-panel/residents/seam.js';
import type { ClientPoint } from '../hud/tool-panel/wall-demolish.js';

/**
 * Wraps the tool panel with the wiring the map viewer and the acceptance scenes share, chiefly the
 * client-point to tile mapping that returns null off the map so a stray click never clamp-places.
 */

export interface GameToolPanelDeps {
  readonly settlerName: (entity: SnapshotEntity) => string;
  readonly app: Application;
  /** Where the beam and the construction window mark the controls a script may highlight. */
  readonly highlights: HudControls;
  readonly canvas: HTMLCanvasElement;
  /** The DOM HUD plane the shell regions mount on. */
  readonly plane: HTMLElement;
  /** The node standing first in the system bar. */
  readonly barLead?: HTMLElement;
  readonly camera: () => Camera;
  readonly cameraGestures: CameraGestures;
  /** A closure, so it follows a scene restart. */
  readonly enqueue: (command: PlayerCommand) => void;
  /** The admin channel for the debug tools' standing-wall line; absent where world edits are off. */
  readonly enqueueTrusted?: (command: Command) => void;
  /** Gates the placement click; a closure, so it follows a scene restart. */
  readonly canPlaceAt: CanPlaceAt;
  readonly canPlacePalisadeAt: (
    gfxIndex: number,
    owner: number,
    col: number,
    row: number,
    overUpgradeGround?: boolean,
  ) => boolean;
  readonly palisadeBuiltAt: (owner: number, col: number, row: number) => boolean;
  readonly palisadeAnswersKey: () => string;
  readonly palisadeGateProbe: (col: number, row: number) => PalisadeGateProbeView | null;
  readonly palisadeGateSites: () => GateSites;
  readonly canPlaceRoadAt: (col: number, row: number, overUpgradeGround?: boolean) => boolean;
  readonly roadBuiltAt: (col: number, row: number) => boolean;
  readonly roadAnswersKey: () => string;
  readonly ownRoadSiteAt: (col: number, row: number) => number | null;
  readonly ownWallsAt: (points: readonly ClientPoint[]) => readonly (number | null)[];
  /** The placement rules a click asks the sim as it lands. */
  readonly placementClickAsks: PlacementClickAsks;
  readonly palisadeTools: PalisadeTools;
  /** `owner`'s wall pieces standing or ordered, which the stone wall tool's held piece joins. */
  readonly wallPiecesOf: (owner: number) => readonly LaidPiece[];
  /** A placement click outside these bounds is rejected, never clamped to the border. */
  readonly mapSize: { readonly width: number; readonly height: number };
  /** Terrain-height field, so a click on a lifted hill resolves to the tile drawn there. */
  readonly elevation?: ElevationField;
  readonly buildings: readonly MenuBuildingEntry[];
  /** What the Knowledge window reads. */
  readonly knowledge: KnowledgeSource;
  /** Every building type's localized name, catalogue or not: notes, papers and the strip name them. */
  readonly buildingLabels: ReadonlyMap<number, string>;
  /** Localized name of a profession, good, or building a note names; undefined when no catalog names it. */
  readonly technologyName: (kind: 'job' | 'good' | 'house', typeId: number) => string | undefined;
  /** A good's localized name, for a produce permit's label. */
  readonly goodLabel: (typeId: number) => string | undefined;
  /** The content set's goods, for the summary bar's per-good rows. */
  readonly goods: readonly { readonly typeId: number; readonly id: string }[];
  /** The pack the map draws with, or null for the original's art, so the HUD's good icons match it. */
  readonly pack: PresentationPack | null;
  readonly vehicleLabel: (typeId: number) => string | undefined;
  /** The seat's own tribe: the construction window's default nation, and the one roads and walls lay
   *  for. */
  readonly tribe: number;
  /** The nations the seat may build houses of, its own first. */
  readonly buildTribes: () => readonly number[];
  readonly houseLooks: ToolPanelOptions['houseLooks'];
  readonly constructionAnswersVersion: () => number;
  readonly constructionView: ToolPanelOptions['constructionView'];
  readonly onConstructionViewChange: ToolPanelOptions['onConstructionViewChange'];
  /** The building whose body stands for a nation on the construction window's switch. */
  readonly nationEmblemType?: number;
  /** The player a placed building is owned by. */
  readonly owner: number;
  /** Whose notes the column shows. */
  readonly viewer: ViewerSeat;
  /** A spectator's seat picker on the system bar; absent, the bar has none. */
  readonly observer?: ToolPanelOptions['observer'];
  readonly assistant: AssistantSource;
  readonly papers: PapersSeam;
  readonly residents: ResidentsSeam;
  readonly statistics: ToolPanelOptions['statistics'];
  /** The diplomacy window's roster: one row per discovered player. */
  readonly diplomacy: DiplomacySource;
  readonly diplomacyMap: ToolPanelOptions['diplomacyMap'];
  readonly onDiplomacyHold?: ToolPanelOptions['onDiplomacyHold'];
  /** The discovered players and their stance toward the viewer, the message centre's per-tick read. */
  readonly metSeats: () => readonly MetSeat[];
  /** The viewer's fog, null with fog off or the whole map in view. */
  readonly fogView: () => FogView | null;
  /** A seat's roster name, for the note about an eliminated player. */
  readonly seatNameOf?: (player: number) => string | undefined;
  /** UI string and font language; defaults to the active locale. */
  readonly lang?: string;
  readonly bindings: KeyBindings;
  readonly onSpeed: (spec: GameSpeedStateSpec, cause: GameSpeedChangeCause) => void;
  readonly devSpeeds?: boolean;
  /** The watch's progress cell (`ToolPanelOptions.replay`): the tick the playback stands at over
   *  the tick its recording ends on. */
  readonly replay?: { readonly untilTick: number };
  /** Whether the session clock stands, whoever stopped it; absent, the bar shows its own pause only. */
  readonly clockPaused?: () => boolean;
  /** True while an overlay holds the game paused (the system menu, the verdict, the mission book). */
  readonly pauseHeld?: () => boolean;
  /** A higher overlay's claim: the panel yields left clicks it covers, so hit priority follows draw order. */
  readonly deferToOverlay?: (clientX: number, clientY: number) => boolean;
  readonly onSystemMenu?: () => void;
  readonly onLoadGame?: () => void;
  readonly onSaveGame?: () => void;
  readonly onQuickLoad?: () => void;
  readonly onQuickSave?: () => void;
  readonly onToggleHud?: () => void;
  readonly onToggleReveal?: () => void;
  /** True while a modal screen (the system menu, the lost-connection screen) owns the keyboard. */
  readonly modalOpen?: () => boolean;
  readonly escapeClaimed?: () => boolean;
  /** The mission book's pages and goals; absent, the book stays empty. */
  readonly mission?: MissionReader;
  readonly missionBriefingHistory?: () => readonly number[];
  /** The briefing as of now, which the mission book opens on from the beam. */
  readonly askMissionBriefing?: () => Promise<MissionBriefingAnswer>;
  /** The human a briefing picture of a mission id shows; absent, those pictures draw nothing. */
  readonly missionHuman?: (missionId: number) => number | null;
  /** Bumped when a mission read above lands anew, which rebuilds an open mission book. */
  readonly missionAnswersVersion?: () => number;
  /** How the mission book reads the map's texts in another language. */
  readonly missionTranslation?: MissionBookTranslation;
  /** A briefing picture's URL; absent, only the shipped pictures resolve, never an installed map's. */
  readonly missionPictureUrl?: (file: string) => string | null;
  /** The open mission book holds the game. */
  readonly onMissionHold?: (held: boolean) => void;
  /** Whether a held pause stops the clock; false on a shared clock. */
  readonly pauseStopsClock?: boolean;
  readonly onShowOnMap?: (target: MapViewTarget) => void;
  readonly onCentreView?: (target: BriefingViewTarget) => void;
  readonly missionVoice?: BriefingVoicePlayer;
  readonly missionFilms?: BookFilms;
  /** The map's sprite sheet for the cards' settler figures; absent leaves the thumbnails bare. */
  readonly sheet?: SpriteSheet;
  readonly playerColourOf?: (player: number) => number;
  /** A pressed card: centre the view on the target and select it. */
  readonly onSelectMessageTarget?: (target: MessageTarget) => void;
  /** An attack note just shown as a new card, at its hit. */
  readonly onAttackShown?: (at: HalfCellNode) => void;
  /** Every note the column shows that a frame raised, new or repeated. */
  readonly onNoteShown?: (note: ShownNote) => void;
  /** Set, the notification column shows one note of every type (`?debug=notices`). */
  readonly noticeGallery?: NoticeGallery;
  /** Whether each settings-filtered notice still raises, read as its event lands; absent, all raise. */
  readonly noticeFilter?: NoticeFilter;
  /** The seat's workshops and the sim's diagnosis of their workers, for the stalled-workshop notes. */
  readonly prayerNeeds?: ReadonlySet<number> | undefined;
  readonly workshops?: WorkshopSeam;
  /** The sim's read of the seat's building sites' supply, for the shortage notes. */
  readonly sites?: SiteSeam;
  /** The vehicle build sites, which an unlock note lists as vehicles. */
  readonly isVehicleSite?: (typeId: number) => boolean;
  /** The GUI click feedback for the panel's buttons and held modes; absent, silent. */
  readonly onUiCue?: (cue: UiCue) => void;
  /** A relayed game's network panel feed, which mounts the network window and its hotkey. */
  readonly network?: NetPanelSource;
}

export interface GameToolPanelHandle {
  readonly controller: ToolPanelController;
  /** True while a held placement, plan or tool takes every canvas press; asked before any world
   *  picking. */
  claimPointer(): boolean;
  /** Shared with the frame loop's build hover, so the ghost and the placement click resolve identically. */
  clientToTile(clientX: number, clientY: number): { col: number; row: number } | null;
  dispose(): void;
}

/**
 * Apply the panel's game-speed spec to the session clock. A `'cycle'` sets the multiplier and
 * un-pauses; a `'pause-toggle'` flips only the pause flag, since writing the multiplier would replace a
 * fractional `?speed=` seed with the button's discrete steps.
 */
export function applyGameSpeed(
  clock: SessionClock,
  spec: GameSpeedStateSpec,
  cause: GameSpeedChangeCause,
): void {
  clock.setPaused(spec.state === 'paused');
  if (cause === 'cycle' && spec.state !== 'paused') clock.setSpeed(spec.tickMultiplier);
}

/**
 * The content set's building types the construction window lists, labelled through the viking
 * catalog and localized to `lang`; the English catalog label is the fallback when a language has no
 * authored name. As the original's selection window, it skips the vehicles and the wonders, and a
 * type that costs nothing: the headquarters stands from the map and the wall segment comes from the
 * wall tool, never from the catalogue. Each entry carries the from-scratch bill the sim charges, times
 * the match's building cost factor.
 * The entries are in `lang`'s alphabetical order, not the content's.
 */
export function menuEntriesFromContent(
  content: Pick<ContentSet, 'buildings'>,
  costFactor: number,
  lang: Locale = currentLocale(),
): MenuBuildingEntry[] {
  const compare = compareLabels(bcp47Tag(lang));
  return content.buildings
    .flatMap((b) => {
      const cost = systems.scaledBill(constructionBillForType(content.buildings, b.typeId), costFactor);
      if (!CATALOGUE_KINDS.has(b.kind) || cost.length === 0) return [];
      const trades = b.workers.map((slot) => slot.jobType);
      return [{ typeId: b.typeId, label: buildingLabel(b, lang), kind: b.kind, cost, trades }];
    })
    .sort((a, b) => compare(a.label, b.label) || a.typeId - b.typeId);
}

/** The looks a seat's placements stand over `content`, each type and nation read once. */
export function houseLooksFromContent(content: ContentSet): HouseLookSource {
  const houseLook = (look: number): HouseLook | undefined => {
    const row = content.buildingLooks[look];
    if (row === undefined) return undefined;
    return { look, typeId: row.typeId, topStage: row.stageLevels.length - 1 };
  };
  const offeredByKey = new Map<string, readonly HouseLook[]>();
  const offered = (typeId: number, nation: number): readonly HouseLook[] => {
    const key = `${typeId}:${nation}`;
    let looks = offeredByKey.get(key);
    if (looks === undefined) {
      looks = systems.startableHouses(content, nation, typeId).flatMap((look) => houseLook(look.id) ?? []);
      offeredByKey.set(key, looks);
    }
    return looks;
  };
  return {
    offered,
    standing: (typeId, nation) => {
      const own = offered(typeId, nation)[0];
      if (own !== undefined) return own;
      // A pair's default look is its first one not map-only, so the type's first such look is a default.
      const first = content.buildingLooks.findIndex((row) => row.typeId === typeId && row.mapOnly !== true);
      return first < 0 ? undefined : houseLook(first);
    },
  };
}

/** The quick row's wall-line tool, axis-detecting gate-conversion tool and stone wall kit, from the map
 *  catalog. A piece of the kit is neither the line's post nor the gate cut into it. */
export function palisadeToolsOf(host: Pick<SessionHost, 'landscapeTypes'>): PalisadeTools {
  const types = host.landscapeTypes;
  const posts = types.filter((type) => type.wall !== undefined && type.wall.joints === undefined);
  const wall = posts.find((type) => type.wall?.gate === undefined);
  const gate = posts.find((type) => type.wall?.gate?.open === false);
  const kit = types.flatMap((type): KitPiece[] => {
    const joints = type.wall?.joints;
    if (joints === undefined || type.wall?.gate?.open === true) return [];
    const shape =
      type.wall?.gate !== undefined
        ? 'gate'
        : joints.every((j) => j.line === joints[0]?.line)
          ? 'straight'
          : 'corner';
    return [{ gfxIndex: type.typeId, joints, shape }];
  });
  return { wall: wall?.typeId ?? null, gate: gate?.typeId ?? null, kit };
}

/** The joints of every wall piece record, an open gate's included, by graphics row. */
export function wallJointsOf(
  host: Pick<SessionHost, 'landscapeTypes'>,
): ReadonlyMap<number, readonly WallJoint[]> {
  return new Map(
    host.landscapeTypes.flatMap((type) =>
      type.wall?.joints === undefined ? [] : [[type.typeId, type.wall.joints]],
    ),
  );
}

export async function mountGameToolPanel(deps: GameToolPanelDeps): Promise<GameToolPanelHandle> {
  const tileAt = (clientX: number, clientY: number): Tile | null =>
    clientToTile(
      {
        canvas: deps.canvas,
        resolution: deps.app.renderer.resolution,
        camera: deps.camera(),
        elevation: deps.elevation,
        mapSize: deps.mapSize,
      },
      clientX,
      clientY,
    );

  const controller = await mountToolPanel({
    settlerName: deps.settlerName,
    canvas: deps.canvas,
    highlights: deps.highlights,
    plane: deps.plane,
    cameraGestures: deps.cameraGestures,
    ...(deps.barLead !== undefined ? { barLead: deps.barLead } : {}),
    buildings: deps.buildings,
    knowledge: deps.knowledge,
    buildingLabels: deps.buildingLabels,
    technologyName: deps.technologyName,
    goodLabel: deps.goodLabel,
    goods: deps.goods,
    pack: deps.pack,
    vehicleLabel: deps.vehicleLabel,
    lang: deps.lang ?? currentLocale(),
    bindings: deps.bindings,
    tribe: deps.tribe,
    buildTribes: deps.buildTribes,
    houseLooks: deps.houseLooks,
    constructionAnswersVersion: deps.constructionAnswersVersion,
    constructionView: deps.constructionView,
    onConstructionViewChange: deps.onConstructionViewChange,
    ...(deps.nationEmblemType !== undefined ? { nationEmblemType: deps.nationEmblemType } : {}),
    owner: deps.owner,
    viewer: deps.viewer,
    ...(deps.observer !== undefined ? { observer: deps.observer } : {}),
    enqueue: deps.enqueue,
    ...(deps.enqueueTrusted !== undefined ? { enqueueTrusted: deps.enqueueTrusted } : {}),
    assistant: deps.assistant,
    papers: deps.papers,
    residents: deps.residents,
    statistics: deps.statistics,
    diplomacy: deps.diplomacy,
    diplomacyMap: deps.diplomacyMap,
    metSeats: deps.metSeats,
    fogView: deps.fogView,
    ...(deps.seatNameOf !== undefined ? { seatNameOf: deps.seatNameOf } : {}),
    screenToTile: tileAt,
    canPlaceAt: deps.canPlaceAt,
    canPlacePalisadeAt: deps.canPlacePalisadeAt,
    palisadeBuiltAt: deps.palisadeBuiltAt,
    palisadeAnswersKey: deps.palisadeAnswersKey,
    palisadeGateProbe: deps.palisadeGateProbe,
    palisadeGateSites: deps.palisadeGateSites,
    canPlaceRoadAt: deps.canPlaceRoadAt,
    roadBuiltAt: deps.roadBuiltAt,
    roadAnswersKey: deps.roadAnswersKey,
    ownRoadSiteAt: deps.ownRoadSiteAt,
    ownWallsAt: deps.ownWallsAt,
    placementClickAsks: deps.placementClickAsks,
    palisadeTools: deps.palisadeTools,
    wallPiecesOf: deps.wallPiecesOf,
    onSpeedChange: deps.onSpeed,
    ...(deps.devSpeeds !== undefined ? { devSpeeds: deps.devSpeeds } : {}),
    ...(deps.replay !== undefined ? { replay: deps.replay } : {}),
    ...(deps.clockPaused !== undefined ? { clockPaused: deps.clockPaused } : {}),
    ...(deps.pauseHeld !== undefined ? { pauseHeld: deps.pauseHeld } : {}),
    screenScale: (c) => screenScale(c, deps.app.renderer.resolution),
    ...(deps.deferToOverlay !== undefined ? { deferToOverlay: deps.deferToOverlay } : {}),
    ...(deps.onSystemMenu !== undefined ? { onSystemMenu: deps.onSystemMenu } : {}),
    ...(deps.onLoadGame !== undefined ? { onLoadGame: deps.onLoadGame } : {}),
    ...(deps.onSaveGame !== undefined ? { onSaveGame: deps.onSaveGame } : {}),
    ...(deps.onQuickLoad !== undefined ? { onQuickLoad: deps.onQuickLoad } : {}),
    ...(deps.onQuickSave !== undefined ? { onQuickSave: deps.onQuickSave } : {}),
    ...(deps.onToggleHud !== undefined ? { onToggleHud: deps.onToggleHud } : {}),
    ...(deps.onToggleReveal !== undefined ? { onToggleReveal: deps.onToggleReveal } : {}),
    ...(deps.modalOpen !== undefined ? { modalOpen: deps.modalOpen } : {}),
    ...(deps.escapeClaimed !== undefined ? { escapeClaimed: deps.escapeClaimed } : {}),
    ...(deps.mission !== undefined ? { mission: deps.mission } : {}),
    ...(deps.missionBriefingHistory !== undefined
      ? { missionBriefingHistory: deps.missionBriefingHistory }
      : {}),
    ...(deps.askMissionBriefing !== undefined ? { askMissionBriefing: deps.askMissionBriefing } : {}),
    ...(deps.missionHuman !== undefined ? { missionHuman: deps.missionHuman } : {}),
    ...(deps.missionAnswersVersion !== undefined
      ? { missionAnswersVersion: deps.missionAnswersVersion }
      : {}),
    ...(deps.missionTranslation !== undefined ? { missionTranslation: deps.missionTranslation } : {}),
    ...(deps.missionPictureUrl !== undefined ? { missionPictureUrl: deps.missionPictureUrl } : {}),
    ...(deps.onMissionHold !== undefined ? { onMissionHold: deps.onMissionHold } : {}),
    ...(deps.onDiplomacyHold !== undefined ? { onDiplomacyHold: deps.onDiplomacyHold } : {}),
    ...(deps.pauseStopsClock !== undefined ? { pauseStopsClock: deps.pauseStopsClock } : {}),
    ...(deps.onShowOnMap !== undefined ? { onShowOnMap: deps.onShowOnMap } : {}),
    ...(deps.onCentreView !== undefined ? { onCentreView: deps.onCentreView } : {}),
    ...(deps.missionVoice !== undefined ? { missionVoice: deps.missionVoice } : {}),
    ...(deps.missionFilms !== undefined ? { missionFilms: deps.missionFilms } : {}),
    ...(deps.sheet !== undefined ? { sheet: deps.sheet } : {}),
    ...(deps.playerColourOf !== undefined ? { playerColourOf: deps.playerColourOf } : {}),
    ...(deps.onSelectMessageTarget !== undefined
      ? { onSelectMessageTarget: deps.onSelectMessageTarget }
      : {}),
    ...(deps.onAttackShown !== undefined ? { onAttackShown: deps.onAttackShown } : {}),
    ...(deps.onNoteShown !== undefined ? { onNoteShown: deps.onNoteShown } : {}),
    ...(deps.noticeGallery !== undefined ? { noticeGallery: deps.noticeGallery } : {}),
    ...(deps.noticeFilter !== undefined ? { noticeFilter: deps.noticeFilter } : {}),
    prayerNeeds: deps.prayerNeeds,
    ...(deps.workshops !== undefined ? { workshops: deps.workshops } : {}),
    ...(deps.sites !== undefined ? { sites: deps.sites } : {}),
    ...(deps.isVehicleSite !== undefined ? { isVehicleSite: deps.isVehicleSite } : {}),
    ...(deps.onUiCue !== undefined ? { onUiCue: deps.onUiCue } : {}),
    ...(deps.network !== undefined ? { network: deps.network } : {}),
  });

  return {
    controller,
    claimPointer: () => controller.claimsPointer(),
    clientToTile: tileAt,
    dispose: () => controller.dispose(),
  };
}
