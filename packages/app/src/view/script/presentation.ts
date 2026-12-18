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
  ScriptHighlight,
  ScriptMusicChoice,
  SimEvent,
  WorldSnapshot,
} from '@open-northland/sim';
import { cameraFixAt, nodeOfPosition, TICKS_PER_SECOND, withCameraFix } from '@open-northland/sim';
import {
  createInfoRows,
  goalProgressRows,
  type MissionInfoRow,
} from '@open-northland/world/game/map/info-lines';
import { positionOf, standingEntity } from '@open-northland/world/game/snapshot/index';
import { createLastAnswerCache, type SessionHost } from '@open-northland/world/session/index';
import type { WeatherFeed } from '@open-northland/world-view/weather-feed';
import type { HighlightOverlay, ScreenBox } from '../../hud/highlights.js';
import type { GameToolPanelHandle } from '../game-tool-panel.js';
import { entityAnchor } from '../projections/entity-anchor.js';
import type { UnitControls } from '../unit-controls/index.js';
import { createScriptCamera } from './camera.js';
import type { CameraJitter, ScriptEffects } from './effects.js';
import type { GroundMarkers } from './ground-markers.js';
import type { ScriptMarkers } from './markers.js';
import { mountMissionTrace } from './mission-trace.js';

const DIAG_CHANNEL = 'missions';
/** The info lines' tallies are re-read this often: the original rebuilds its lines at most every two
 *  seconds (reading). */
const INFO_LINE_REFRESH_SECONDS = 2;
const INFO_LINE_REFRESH_TICKS = INFO_LINE_REFRESH_SECONDS * TICKS_PER_SECOND;
const NO_LINES: readonly MissionInfoRow[] = [];
/** The box (screen px at zoom 1) a pointed-at human's bubble stands over: the figure and the marker's
 *  arrows above its head, centred on its ground anchor. */
const PERSON_BOX_WIDTH = 40;
const PERSON_BOX_HEIGHT = 64;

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
  /** Whose info lines the panel shows, read on every refresh; null shows the lines every seat shares. */
  readonly seat: () => number | null;
  readonly toolPanel: GameToolPanelHandle;
  readonly controls: Pick<UnitControls, 'select'>;
  /** Re-centre the view on a world-px point, at `zoom` or else the current zoom. */
  readonly centerOn: (worldX: number, worldY: number, zoom?: number) => void;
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
  const { host, toolPanel, controls, markers, groundMarkers, effects, weather, highlights } = deps;
  const trace = deps.missionTrace === true ? mountMissionTrace(host) : null;
  let linesTick = Number.NEGATIVE_INFINITY;
  let linesSeat: number | null = null;
  const lineAnswers = createLastAnswerCache<InfoLineAnswer>({ tick: () => host.tick });
  const infoRows = createInfoRows(deps.mapText);
  let disposed = false;
  const scriptCamera = createScriptCamera(deps);
  /** Every seat's highlights as the sim keeps them, and the seat they were last shown for. */
  let scriptHighlights: readonly ScriptHighlight[] = [];
  let highlightSeat: number | null | undefined;
  const showHighlights = (): void => {
    const seat = deps.seat();
    highlightSeat = seat;
    // A viewer of no seat sees every seat's, as with the map's notices.
    const seen = scriptHighlights.filter((each) => seat === null || each.seat === null || each.seat === seat);
    highlights.show(
      seen.map(({ target, text }) => ({
        target,
        text: text === undefined ? null : (deps.mapText(text) ?? null),
      })),
    );
    // One group highlighted for the seat and for every seat is one set of arrows.
    markers.follow([
      ...new Set(seen.flatMap(({ target }) => (target.kind === 'people' ? target.entities : []))),
    ]);
  };
  /** Where a pointed-at human stands, world px, while the viewer sees its ground: a highlight never
   *  shows a human the fog hides. */
  const seenAnchor = (snapshot: WorldSnapshot, entity: number): { x: number; y: number } | null => {
    const standing = standingEntity(snapshot, entity);
    const position = standing === undefined ? undefined : positionOf(standing, snapshot.tick);
    if (position === undefined) return null;
    const node = nodeOfPosition(position.x, position.y);
    if (deps.seesNode?.(node.hx, node.hy) === false) return null;
    return entityAnchor(snapshot, entity, deps.elevation);
  };
  /** The first human of a people highlight seen on screen and not under the HUD, boxed for its bubble. */
  const peopleBox = (
    snapshot: WorldSnapshot,
    camera: Camera,
    screen: { readonly width: number; readonly height: number },
    entities: readonly number[],
  ): ScreenBox | null => {
    const zoom = camera.scale ?? 1;
    for (const entity of entities) {
      const anchor = seenAnchor(snapshot, entity);
      if (anchor === null) continue;
      const x = anchor.x * zoom + camera.offsetX;
      const y = anchor.y * zoom + camera.offsetY;
      if (x < 0 || y < 0 || x > screen.width || y > screen.height) continue;
      if (!deps.worldShowsAt(x, y)) continue;
      const width = PERSON_BOX_WIDTH * zoom;
      return { left: x - width / 2, top: y - PERSON_BOX_HEIGHT * zoom, width, bottom: y };
    }
    return null;
  };
  /** Every seat's music choices as the sim keeps them, and the seat they were last heard for. */
  let scriptMusic: readonly ScriptMusicChoice[] = [];
  let musicSeat: number | null | undefined;
  const playMusic = (): void => {
    const seat = deps.seat();
    musicSeat = seat;
    deps.music?.(scriptMusic, seat);
  };
  /** Every seat's camera holds as the sim keeps them, followed event by event. */
  let cameraHolds: readonly ScriptCameraHold[] = [];
  /** A highlight or music result changed the sim's lists: they are read again, once per batch, since a
   *  clear and a repeat follow the sim's own rules. */
  const reread = (changed: { readonly highlights: boolean; readonly music: boolean }): void => {
    void host.missionPresentation().then((saved) => {
      if (disposed) return;
      if (changed.highlights) {
        scriptHighlights = saved.highlights;
        showHighlights();
      }
      if (changed.music) {
        scriptMusic = saved.music;
        playMusic();
      }
    });
  };

  const restore = (saved: MissionPresentationView): void => {
    for (const marker of saved.guiMarkers) {
      markers.apply({ kind: 'missionGuiMarker', ...marker, placed: true });
    }
    groundMarkers?.restore(saved.groundMarkers);
    weather.writeAll(saved.weather);
    deps.darkness(saved.darknessPct, true);
    scriptHighlights = saved.highlights;
    showHighlights();
    scriptMusic = saved.music;
    playMusic();
    cameraHolds = saved.cameraHolds;
  };
  void host.missionPresentation().then((saved) => {
    if (!disposed) restore(saved);
  });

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
  /** Hold the view where the viewer's seat is held at `tick`, or give it back. */
  const holdView = (tick: number, nowMs: number): void => {
    const fixed = cameraFixAt(cameraHolds, deps.seat(), tick);
    if (fixed === null) scriptCamera.unfix();
    else {
      const at = nodeWorld(fixed);
      scriptCamera.fix(at.x, at.y, nowMs);
    }
  };

  return {
    onEvents(events) {
      let highlightsChanged = false;
      let musicChanged = false;
      // A hold that ran out by now frees the view before a camera line of the batch moves it.
      holdView(host.tick, deps.now());
      for (const event of events) {
        switch (event.kind) {
          case 'missionCutscene': {
            // As a notice: a seat reads its own pages and every seat's, a viewer of no seat every seat's.
            const seat = deps.seat();
            const addressed = seat === null || event.seat === null || event.seat === seat;
            if (addressed && deps.showBriefings !== false) toolPanel.controller.openMission(event.page);
            break;
          }
          case 'missionCamera':
            glideToNode(event.point);
            break;
          case 'missionSelectHuman': {
            if (event.select) controls.select([event.entity]);
            const human = event.entity;
            const anchor = entityAnchor(host.snapshot(), human, deps.elevation);
            if (anchor === null) scriptCamera.unfollow();
            else
              scriptCamera.follow(
                (snapshot) => entityAnchor(snapshot, human, deps.elevation),
                anchor,
                deps.now(),
              );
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
          case 'missionCameraFix':
            cameraHolds = withCameraFix(cameraHolds, event.seat, event.fix);
            holdView(host.tick, deps.now());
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
      holdView(snapshot.tick, nowMs);
      scriptCamera.frame(snapshot, alpha, nowMs);
    },
    glideTo: (worldX, worldY) => scriptCamera.glideTo(worldX, worldY, deps.now()),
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
      markers.update(camera, screen, nowMs, (entity) => seenAnchor(snapshot, entity));
      if (seat !== highlightSeat) showHighlights();
      if (seat !== musicSeat) playMusic();
      highlights.frame((target) => peopleBox(snapshot, camera, screen, target.entities));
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
