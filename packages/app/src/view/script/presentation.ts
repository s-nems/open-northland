import type { ScriptMusic } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import type { Camera, ElevationField } from '@open-northland/render';
import { halfCellToScreen } from '@open-northland/render';
import type {
  HalfCellNode,
  InfoLineView,
  MissionPresentationView,
  ScriptCameraHold,
  ScriptMusicChoice,
  SimEvent,
  WorldSnapshot,
} from '@open-northland/sim';
import { cameraFixAt, TICKS_PER_SECOND } from '@open-northland/sim';
import {
  createInfoRows,
  goalProgressRows,
  type MissionInfoRow,
} from '@open-northland/world/game/map/info-lines';
import { createLastAnswerCache, type SessionHost } from '@open-northland/world/session/index';
import type { WeatherFeed } from '@open-northland/world-view/weather-feed';
import type { HighlightOverlay } from '../../hud/highlights.js';
import type { GameToolPanelHandle } from '../game-tool-panel.js';
import { entityAnchor } from '../projections/entity-anchor.js';
import type { UnitControls } from '../unit-controls/index.js';
import { createScriptCamera } from './camera.js';
import type { CameraJitter, ScriptEffects } from './effects.js';
import type { GroundMarkers } from './ground-markers.js';
import { createScriptHighlights } from './highlights.js';
import type { ScriptMarkers } from './markers.js';
import { mountMissionTrace } from './mission-trace.js';

const DIAG_CHANNEL = 'missions';
/** The info lines' tallies are re-read this often: the original rebuilds its lines at most every two
 *  seconds (reading). */
const INFO_LINE_REFRESH_SECONDS = 2;
const INFO_LINE_REFRESH_TICKS = INFO_LINE_REFRESH_SECONDS * TICKS_PER_SECOND;
const NO_LINES: readonly MissionInfoRow[] = [];

/** A seat's info lines as the sim answered them, and the rows of its match goals' progress. */
interface InfoLineAnswer {
  readonly lines: readonly InfoLineView[];
  readonly progress: readonly MissionInfoRow[];
}

export interface ScriptPresentationDeps {
  readonly host: Pick<
    SessionHost,
    'tick' | 'snapshot' | 'infoLines' | 'matchGoalProgress' | 'missionPresentation' | 'missionStatus'
  >;
  readonly missionTrace?: boolean;
  /** False suppresses automatic briefing windows; the host still records their chapters. */
  readonly showBriefings?: boolean;
  /** Missions whose page waits in the book instead of opening it. */
  readonly quietBriefings?: ReadonlySet<number> | undefined;
  /** Whose info lines the panel shows, read on every refresh; null shows the lines every seat shares. */
  readonly seat: () => number | null;
  readonly toolPanel: GameToolPanelHandle;
  readonly controls: Pick<UnitControls, 'select'>;
  /** Re-centre the view on a world-px point, at `zoom` or else the current zoom. */
  readonly centerOn: (worldX: number, worldY: number, zoom?: number) => void;
  /** Re-centre the view on a world-px point and let a zoom under way glide on. */
  readonly centerWhileZooming: (worldX: number, worldY: number) => void;
  readonly camera: () => Camera;
  readonly screen: () => { readonly width: number; readonly height: number };
  /** Whether the world shows at a client-px point, not covered by the HUD: a pointed-at human's bubble
   *  shows only there. */
  readonly worldShowsAt: (x: number, y: number) => boolean;
  /** Whether the viewer sees the cell of a half-cell node; absent, everything is seen. */
  readonly seesNode?: (hx: number, hy: number) => boolean;
  readonly elevation?: ElevationField;
  readonly markers: ScriptMarkers;
  /** Absent without landscape art, as in a scene without content. */
  readonly groundMarkers?: GroundMarkers;
  readonly effects: ScriptEffects;
  readonly weather: WeatherFeed;
  /** The world's darkness, in percent of a full night; `snap` takes it at once, as the world was loaded. */
  readonly darkness: (darknessPct: number, snap: boolean) => void;
  /** Where the script's highlights of the interface show. */
  readonly highlights: HighlightOverlay;
  /** Hears the script's music choices for the viewer's seat, on restore, on a change and when the
   *  viewer changes seat; absent in a world without music. */
  readonly music?: (choices: readonly ScriptMusicChoice[], seat: number | null) => void;
  /** Plays music a rule plays once for the viewer's seat or every seat; absent in a world without
   *  music. */
  readonly musicOnce?: (music: ScriptMusic) => void;
  /** The map's own string by id, for the info lines. */
  readonly mapText: (stringId: number) => string | undefined;
  /** A good's display name, for the goal table's progress lines. */
  readonly goodLabel: (typeId: number) => string | undefined;
  readonly now: () => number;
  /** A local verdict offers continued play, so a later script Exit must not leave the map. */
  readonly keepPlayingAfterResult?: () => boolean;
  readonly exit: () => void;
}

export interface ScriptPresentation {
  /** The frame's sim events, unfiltered: a camera move to unexplored ground must still happen. */
  onEvents(events: readonly SimEvent[]): void;
  /** Glide toward a script's or briefing's camera target, or hold the view where a script fixed it for
   *  the viewer's seat, before reading the camera for drawing; `alpha` is the frame's place between two
   *  ticks. */
  steerCamera(snapshot: WorldSnapshot, alpha: number, nowMs: number): void;
  /** Glide the view to a world-px point, as a script camera result does. */
  glideTo(worldX: number, worldY: number): void;
  /** The player's follow: keep the view on this human until the player moves it or presses again. A view a
   *  script holds stays where it is. */
  toggleFollow(human: number): void;
  /** The human the view follows, for the player or a script, or null. */
  followed(): number | null;
  /** The quake's camera offset for this frame, or null while the ground is still. */
  jitter(nowMs: number): CameraJitter | null;
  /** Per-frame, after the sim stepped: the info lines and the overlays under the camera. */
  frame(snapshot: WorldSnapshot, camera: Camera, nowMs: number): void;
  dispose(): void;
}

/**
 * Where a map script's display results land: the mission window for a cutscene, the camera and the
 * selection for a camera or select result, the marker and effect overlays, the info lines, and the
 * diagnostics log for what the script asked for and did not get.
 */
export function createScriptPresentation(deps: ScriptPresentationDeps): ScriptPresentation {
  const { host, toolPanel, controls, markers, groundMarkers, effects, weather } = deps;
  const trace = deps.missionTrace === true ? mountMissionTrace(host) : null;
  let linesTick = Number.NEGATIVE_INFINITY;
  let linesSeat: number | null = null;
  const lineAnswers = createLastAnswerCache<InfoLineAnswer>({ tick: () => host.tick });
  const infoRows = createInfoRows(deps.mapText);
  let disposed = false;
  const scriptCamera = createScriptCamera(deps);
  const highlights = createScriptHighlights({ ...deps, overlay: deps.highlights });
  /** Every seat's music choices as the sim keeps them, and the seat they were last heard for. */
  let scriptMusic: readonly ScriptMusicChoice[] = [];
  let musicSeat: number | null | undefined;
  const playMusic = (): void => {
    const seat = deps.seat();
    musicSeat = seat;
    deps.music?.(scriptMusic, seat);
  };
  /** Every seat's camera holds as the sim keeps them, taken from each hold event in event order. */
  let cameraHolds: readonly ScriptCameraHold[] = [];
  /** A highlight or music result changed the sim's lists: they are read again, once per batch, since a
   *  clear and a repeat follow the sim's own rules. */
  const reread = (changed: { readonly highlights: boolean; readonly music: boolean }): void => {
    void host.missionPresentation().then((saved) => {
      if (disposed) return;
      if (changed.highlights) highlights.set(saved.highlights);
      if (changed.music) {
        scriptMusic = saved.music;
        playMusic();
      }
    });
  };

  /** The world-px point the view centres on for a half-cell node, lifted by its ground. */
  const nodeWorld = (point: HalfCellNode): { x: number; y: number } => {
    const world = halfCellToScreen(point.hx, point.hy);
    const lift = deps.elevation?.liftAtNode(point.hx, point.hy) ?? 0;
    return { x: world.x, y: world.y - lift };
  };
  const glideToNode = (point: HalfCellNode): void => {
    const at = nodeWorld(point);
    scriptCamera.glideTo(at.x, at.y, deps.now());
  };
  /** Follow a human who stands somewhere; one who does not ends any follow. */
  const followHuman = (human: number, keepsThroughZoom: boolean): void => {
    const anchorOf = (snapshot: WorldSnapshot) => entityAnchor(snapshot, human, deps.elevation);
    const anchor = anchorOf(host.snapshot());
    if (anchor === null) scriptCamera.unfollow();
    else scriptCamera.follow({ entity: human, anchorOf, keepsThroughZoom }, anchor, deps.now());
  };
  /** Hold the view where the viewer's seat is held, or give it back. */
  const holdView = (nowMs: number): void => {
    const fixed = cameraFixAt(cameraHolds, deps.seat());
    if (fixed === null) scriptCamera.unfix();
    else {
      const at = nodeWorld(fixed);
      scriptCamera.fix(at.x, at.y, nowMs);
    }
  };

  const restore = (saved: MissionPresentationView): void => {
    for (const marker of saved.guiMarkers) {
      markers.apply({ kind: 'missionGuiMarker', ...marker, placed: true });
    }
    groundMarkers?.restore(saved.groundMarkers);
    weather.writeAll(saved.weather);
    deps.darkness(saved.darknessPct, true);
    highlights.set(saved.highlights);
    scriptMusic = saved.music;
    playMusic();
    cameraHolds = saved.cameraHolds;
    holdView(deps.now());
  };
  void host.missionPresentation().then((saved) => {
    if (!disposed) restore(saved);
  });

  return {
    onEvents(events) {
      let highlightsChanged = false;
      let musicChanged = false;
      for (const event of events) {
        switch (event.kind) {
          case 'missionCutscene': {
            // As a notice: a seat reads its own pages and every seat's, a viewer of no seat every seat's.
            const seat = deps.seat();
            const addressed = seat === null || event.seat === null || event.seat === seat;
            const opens = deps.showBriefings !== false && deps.quietBriefings?.has(event.mission) !== true;
            if (addressed && opens) toolPanel.controller.openMission(event.page);
            break;
          }
          case 'missionCamera':
            glideToNode(event.point);
            break;
          case 'missionSelectHuman': {
            if (event.select) controls.select([event.entity]);
            followHuman(event.entity, false);
            break;
          }
          case 'missionGuiMarker':
            markers.apply(event);
            break;
          case 'missionAreaMarkers':
          case 'missionImportMarker':
            groundMarkers?.apply(event);
            break;
          case 'missionWeather':
            weather.write(event);
            break;
          case 'missionDarkness':
            deps.darkness(event.darknessPct, false);
            break;
          case 'missionHighlight':
          case 'missionHighlightsCleared':
            highlightsChanged = true;
            break;
          case 'missionMusic':
            musicChanged = true;
            break;
          case 'missionCameraHolds':
            cameraHolds = event.holds;
            holdView(deps.now());
            break;
          case 'missionMusicOnce': {
            // As the standing music: a seat hears its own and every seat's, a viewer of no seat every
            // seat's.
            const seat = deps.seat();
            if (event.seat === null || event.seat === seat) deps.musicOnce?.(event.music);
            break;
          }
          case 'missionEarthquake':
            effects.startEarthquake(event.seconds, deps.now());
            break;
          case 'missionUnsupported':
            diag.warn(
              DIAG_CHANNEL,
              `mission ${event.mission} asked for ${event.opcode}, which this build cannot run`,
            );
            break;
          case 'missionResultFailed':
            diag.warn(DIAG_CHANNEL, `mission ${event.mission}: ${event.opcode} could not act on the world`);
            break;
          case 'missionSeatTribeCorrected':
            diag.warn(
              DIAG_CHANNEL,
              `mission ${event.mission}: ${event.opcode} moved ${event.count} handed things of the seat's authored people to its chosen people`,
            );
            break;
          case 'missionExit':
            if (deps.keepPlayingAfterResult?.() === true) break;
            deps.exit();
            return;
          default:
            break;
        }
      }
      if (highlightsChanged || musicChanged) reread({ highlights: highlightsChanged, music: musicChanged });
    },
    steerCamera(snapshot, alpha, nowMs) {
      holdView(nowMs);
      scriptCamera.frame(snapshot, alpha, nowMs);
    },
    glideTo: (worldX, worldY) => scriptCamera.glideTo(worldX, worldY, deps.now()),
    toggleFollow(human) {
      if (scriptCamera.followed() === human) scriptCamera.unfollow();
      else followHuman(human, true);
    },
    followed: () => scriptCamera.followed(),
    jitter: (nowMs) => effects.jitter(nowMs),
    frame(snapshot, camera, nowMs) {
      weather.frame(snapshot.tick / TICKS_PER_SECOND);
      trace?.refresh(snapshot.tick);
      // A seat switch re-reads at once: the cadence paces one seat's lines, not a change of seat.
      const seat = deps.seat();
      if (seat !== linesSeat || snapshot.tick - linesTick >= INFO_LINE_REFRESH_TICKS) {
        linesTick = snapshot.tick;
        linesSeat = seat;
      }
      const answer =
        lineAnswers.read(
          `${seat}`,
          () =>
            Promise.all([host.infoLines(seat), seat === null ? [] : host.matchGoalProgress(seat)]).then(
              ([lines, progress]) => ({
                lines,
                progress: goalProgressRows(progress, {
                  good: deps.goodLabel,
                  inhabitants: messages().hud.matchGoalInhabitants,
                  soldiers: messages().hud.matchGoalSoldiers,
                }),
              }),
            ),
          `${linesTick}`,
        ) ?? null;
      // A countdown line counts its time left on the frame's tick, between the answers.
      const lines = answer === null ? NO_LINES : infoRows(answer.lines, answer.progress, snapshot.tick);
      // Pushed every frame; the book keeps an unchanged list as it is.
      toolPanel.controller.setInfoLines(lines);
      const screen = deps.screen();
      markers.update(camera, screen, nowMs, (entity) => highlights.seenAnchor(snapshot, entity));
      if (seat !== musicSeat) playMusic();
      highlights.frame(snapshot, camera, screen);
    },
    dispose() {
      disposed = true;
      lineAnswers.dispose();
      trace?.dispose();
      markers.dispose();
      groundMarkers?.dispose();
    },
  };
}
