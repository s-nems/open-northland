import type { MusicStanding } from '@open-northland/audio';
import { teamColourVersion } from '@open-northland/client-shell/accessibility/team-colour';
import { setCanvasCursor } from '@open-northland/client-shell/cursors/element';
import { placementPointer, wallDemolishPointer } from '@open-northland/client-shell/cursors/placement';
import type { FrameSample, FrameStats } from '@open-northland/client-shell/diag/frame-stats';
import { frameFailed } from '@open-northland/client-shell/runtime/frame-failure';
import { type RafLoop, startRafLoop } from '@open-northland/client-shell/runtime/raf-loop';
import type { FpsLimit } from '@open-northland/client-shell/settings/store';
import type { createSoundDriver } from '@open-northland/content/audio/sound-driver';
import type { BuildingFootprint } from '@open-northland/data';
import type { SessionDriver } from '@open-northland/lockstep';
import {
  type BerthMark,
  cameraViewport,
  type DrawItem,
  type HudModel,
  type MapPing,
  type PlacementOverlayCell,
  SPRITE_CULL_MARGIN,
  type Viewport,
} from '@open-northland/render';
import { type FogView, type SimEvent, TICKS_PER_SECOND, type WorldSnapshot } from '@open-northland/sim';
import { recordTickDiagnostics } from '@open-northland/world/diag/session';
import { HUMAN_PLAYER } from '@open-northland/world/game/rules';
import { peaceHoldsUntilTickOf } from '@open-northland/world/game/snapshot/index';
import { pickableSeat, type ViewerSeat } from '@open-northland/world/game/viewer-seat';
import { stopsClockForHandover } from '@open-northland/world/session/handover-stop';
import type { SignpostMapOverlay } from '@open-northland/world-view/map-overlays/signposts';
import type { Tile } from '@open-northland/world-view/picking';
import type { GhostPlotAt } from '@open-northland/world-view/placement/ghost-plot';
import type {
  LitAnswers,
  makeDockOverlaySource,
  makeLitOverlaySource,
  makeOverlayFrameSource,
  makeSignpostOverlaySource,
} from '@open-northland/world-view/placement/overlay';
import { framePhaseEmitter } from '../../diag/instruments.js';
import type { DiplomacyMap } from '../../hud/diplomacy-map/index.js';
import type { MinimapHandle } from '../../hud/minimap/index.js';
import {
  type BuildingPick,
  type CanPlaceAt,
  probeOwner,
  techWaived,
} from '../../hud/tool-panel/placement.js';
import { createForeignFlags } from '../foreign-flags.js';
import type { GameToolPanelHandle } from '../game-tool-panel.js';
import { createFellingPresenter } from '../map-objects/felling-presenter.js';
import { placementCursor } from '../placement/cursor.js';
import {
  type computeConstructionSigns,
  type computeDoorBadges,
  type computeExperienceStars,
  type computeLifeHearts,
  type computeSettlerBubbles,
  type FogGates,
  type GeometryDebugOverlay,
  harshestStance,
  memoBySnapshot,
  rallyBanners as rallyBannersOf,
} from '../projections/index.js';
import type { ScriptPresentation } from '../script/presentation.js';
import type { UnitControls } from '../unit-controls/index.js';
import { lostGoalPulse } from '../unit-controls/lost-goals.js';
import type { WorldHover } from '../world-hover.js';
import { presentCombatEffects, type TickEffects } from './combat-effects.js';
import type { GameViewDeps } from './game-view.js';
import type { PerfReadout } from './perf-readout.js';

/** Everything the per-frame loop reads, assembled once by the mount phase. */
export interface FrameLoopDeps {
  readonly deps: GameViewDeps;
  readonly suspended?: () => boolean;
  readonly fpsLimit: FpsLimit;
  /** The frame's events with the sounds of the map's rules due now; see `ScriptSounds`. */
  readonly withScriptSounds: (events: readonly SimEvent[]) => readonly SimEvent[];
  /** The viewer's fog this frame draws through; null is fog off or a whole-map spectator. */
  readonly fogView: () => FogView | null;
  /** The other views whose memories advance while not drawn (`rememberedFog`). */
  readonly rememberedFog: () => readonly FogView[];
  /** The seat the music's mood and the life-event jingles follow; the whole map reads every seat as
   *  met, and no jingle rings for nobody's seat. */
  readonly viewer: ViewerSeat;
  readonly onMatchEnd?: () => void;
  readonly isDisposed?: () => boolean;
  /** Once, when the animation frame after the first drawn one begins; see {@link startRafLoop}. */
  readonly onFirstFrameShown?: () => void;
  /** The session driver: it decides how many ticks this frame may run and holds the render alpha. */
  readonly driver: SessionDriver;
  readonly frameStats: FrameStats;
  readonly fogGates: FogGates;
  readonly toolPanel: GameToolPanelHandle;
  readonly minimap: MinimapHandle;
  readonly diplomacyMap: Pick<DiplomacyMap, 'refresh'>;
  readonly mapOverlay?: SignpostMapOverlay;
  readonly controls: UnitControls;
  /** The map pings showing on the world view; absent in a local game. */
  readonly mapPings?: () => readonly MapPing[];
  /** The colour a player's rally banner wears. */
  readonly rallyColourOf: (player: number) => number;
  readonly worldHover: WorldHover;
  /** Whether the see-through view is on: every standing sprite on the screen draws translucent. */
  readonly fadeOccluders: () => boolean;
  readonly geometryDebug: GeometryDebugOverlay;
  readonly overlayFrame: ReturnType<typeof makeOverlayFrameSource>;
  /** The erect-signpost band probe, live while signpost placement mode is active. */
  readonly signpostOverlayFrame: ReturnType<typeof makeSignpostOverlaySource>;
  readonly litOverlayFrame: ReturnType<typeof makeLitOverlaySource>;
  /** The mooring-spot band probe, live while a ship's dock pick is armed. */
  readonly dockOverlayFrame: ReturnType<typeof makeDockOverlaySource>;
  /** The seat's per-tick HUD figures, memoized by snapshot identity, so it rebuilds per tick rather
   *  than per RAF. */
  readonly hudModelFor: (snap: WorldSnapshot) => HudModel;
  /** Memoized by snapshot identity and the screen, and fog-filtered. */
  readonly doorBadgesFor: (snap: WorldSnapshot, viewport?: Viewport) => ReturnType<typeof computeDoorBadges>;
  /** One stand per site door; memoized by snapshot identity and fog-filtered. */
  readonly constructionSignsFor: (snap: WorldSnapshot) => ReturnType<typeof computeConstructionSigns>;
  /** Memoized by snapshot identity, the noted settlers and the screen, and fog-filtered. */
  readonly settlerBubblesFor: (
    snap: WorldSnapshot,
    noted: ReadonlySet<number>,
    viewport?: Viewport,
  ) => ReturnType<typeof computeSettlerBubbles>;
  /** Memoized by snapshot identity, the screen and the selection version, and fog-filtered. */
  readonly lifeHeartsFor: (snap: WorldSnapshot, viewport?: Viewport) => ReturnType<typeof computeLifeHearts>;
  /** Memoized by snapshot identity, the screen and the selection version, and fog-filtered. */
  readonly experienceStarsFor: (
    snap: WorldSnapshot,
    viewport?: Viewport,
  ) => ReturnType<typeof computeExperienceStars>;
  /** Memoized by snapshot identity and the screen; the same set while its members hold. */
  readonly openDoorsFor: (snap: WorldSnapshot, viewport: Viewport) => ReadonlySet<number>;
  /** Memoized by snapshot identity, the side and the screen, and fog-filtered. */
  readonly roadEntrancesFor: (
    snap: WorldSnapshot,
    owner: number,
    viewport: Viewport,
  ) => readonly PlacementOverlayCell[];
  readonly canPlaceAt: CanPlaceAt;
  /** The held building's ground at a node, marked under its ghost, from its look's footprint. */
  readonly ghostPlotAt: GhostPlotAt;
  readonly footprintOf: (look: number) => BuildingFootprint | undefined;
  /** The held look's defence range at a node, drawn around its ghost. */
  readonly defenceRangeAt: (look: number, col: number, row: number) => number | undefined;
  readonly blessingRangeFor?: (typeId: number) => number | undefined;
  readonly canPlaceSignpostAt: (col: number, row: number) => boolean;
  /** Whether a workshop standing as the look placed at the node would find ship water in its crew's yard
   *  search (the placement gates' read); null when the look's type takes no verdict, undefined while the
   *  node's answer is on its way. Absent where the verdict is not served. */
  readonly shipWaterAt?: (
    look: number,
    col: number,
    row: number,
    owner?: number,
  ) => boolean | null | undefined;
  /** The held ship workshop's no-ship-water warning: raised at the cursor while its ghost shows on a
   *  spot whose coast builds no ships, hidden with null. Absent where no chip is mounted. */
  readonly onShipWaterHint?: (at: { readonly clientX: number; readonly clientY: number } | null) => void;
  readonly soundDriver: ReturnType<typeof createSoundDriver> | null;
  /** Owner slot to its roster tribe: the viewer seat's tribe picks the attack alert's voice. */
  readonly seatTribeOf: (player: number) => number;
  /** The map script's display: its camera jitter for the frame, and its overlays after the draw. */
  readonly presentation: Pick<ScriptPresentation, 'jitter' | 'frame' | 'steerCamera'> | null;
  readonly perfReadout: PerfReadout;
  /** True while the world waits for its programs after a WebGL context restore; it keeps its last frame. */
  readonly worldHeld: () => boolean;
  /** True while a relay holds the clock for a member, which washes the world as a pause does; omitted
   *  outside a relayed game. */
  readonly clockHeld?: () => boolean;
  /** Called every frame of a local session with the delivered speed while a sustained shortfall
   *  holds, else null; omitted where the relay runs the clock. */
  readonly onSpeedShortfall?: (delivered: number | null, requested: number) => void;
  /** Client coords; null when the pointer left the canvas. */
  readonly pointer: () => { clientX: number; clientY: number } | null;
  /** Reconcile Pixi's live screen size before camera and HUD work. */
  readonly syncViewport: (nowMs: number) => void;
}

/** The part of a frame running when it threw, for the report. */
type FrameStage =
  | 'viewport'
  | 'advance'
  | 'snapshot'
  | 'hud'
  | 'controls'
  | 'render'
  | 'overlays'
  | 'audio'
  | 'stats';

/** The entity ids of the settlers and animals in a culled draw list - both draw as the `settler` kind. */
function drawnCreatureIds(items: readonly DrawItem[]): number[] {
  const ids: number[] = [];
  for (const item of items) if (item.kind === 'settler') ids.push(item.ref);
  return ids;
}

/** The cursor's rally banner, keyed apart from every flag entity's id. */
const RALLY_PREVIEW_ID = -1;

/**
 * Start the RAF loop over a session driver. The per-frame order is pinned here: sim steps, camera, one
 * shared snapshot, then the tool panel and unit controls before `renderer.update`, so screen-space HUD
 * meshes carry this frame's canvas resolution and the baked panel matches the frame drawn over it.
 */
export function startFrameLoop(loop: FrameLoopDeps): RafLoop {
  const {
    deps,
    driver,
    frameStats,
    fogGates,
    toolPanel,
    minimap: mountedMinimap,
    diplomacyMap,
    controls,
    worldHover,
    fadeOccluders,
    geometryDebug,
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
    ghostPlotAt,
    footprintOf,
    defenceRangeAt,
    blessingRangeFor,
    canPlaceSignpostAt,
    shipWaterAt,
    onShipWaterHint,
    soundDriver,
    seatTribeOf,
    presentation,
    perfReadout,
    pointer: pointerAt,
    syncViewport,
  } = loop;
  const { app, renderer, host, cameraCtl } = deps;
  const localPlayer = deps.localPlayer ?? HUMAN_PLAYER;
  // The ship-water verdict the ghost warns with reads fenced: a failed answer warns at nothing this frame
  // instead of stopping the loop for good - the half-drawn world a thrown frame leaves behind is broken
  // graphics no cursor warning may be able to cause.
  const shipWaterWarnAt =
    shipWaterAt === undefined
      ? undefined
      : (look: number, col: number, row: number, owner?: number) => {
          try {
            return shipWaterAt(look, col, row, owner);
          } catch {
            return undefined;
          }
        };

  // Frame phases join the sim instrument's per-system slices in one `?debug=perf` / `?debug=trace` recording.
  const emitPhase = framePhaseEmitter(deps.params);
  let lastMs = performance.now();
  // Every step's events, not just the last tick's: a frame may advance several ticks and each step
  // clears the sim's buffer.
  const frameEvents: SimEvent[] = [];
  const combatTicks: TickEffects[] = [];
  // The roster the music's mood reads our standing against; one object, its seat read live.
  const musicRoster = {
    get localPlayer() {
      return loop.viewer.seat() ?? localPlayer;
    },
    rosterPlayers: deps.rosterPlayers ?? [],
    get observer() {
      return loop.viewer.wholeMap();
    },
  };
  // Bound once; the model behind it is the summary bar's too, memoised per snapshot, so the mood costs
  // the stance read alone.
  const musicStanding = (snap: WorldSnapshot): MusicStanding => ({
    population: hudModelFor(snap).population,
    stance: harshestStance(host, musicRoster),
  });
  /** The look the placement tool held last frame, whose art was asked for when it was picked. */
  let heldLook: number | undefined;
  // Bound once, so a frame never mints a fresh pair of closures.
  const buildingOverlay = (pick: BuildingPick) =>
    overlayFrame(
      pick.look,
      cameraCtl.camera(),
      app.screen.width,
      app.screen.height,
      techWaived(pick),
      probeOwner(pick),
    );
  const signpostOverlay = () => signpostOverlayFrame(cameraCtl.camera(), app.screen.width, app.screen.height);
  // The sprite pool withholds both the felling presenter's refs and the flags other seats' settlers hold.
  const foreignFlags = createForeignFlags(loop.viewer);
  // Every version only grows, so their sum moves when any does.
  const plantedBanners = memoBySnapshot(
    (snapshot: WorldSnapshot) =>
      rallyBannersOf(snapshot, controls.selectedIds(), pickableSeat(loop.viewer), loop.rallyColourOf),
    () => controls.selectionVersion() + loop.viewer.version() + teamColourVersion(),
  );
  let fellingRefs: ReadonlySet<number> = new Set();
  let hiddenFlags: ReadonlySet<number> = new Set();
  const withhold = (): void => {
    renderer.setWithheldRefs(
      fellingRefs.size === 0
        ? hiddenFlags
        : hiddenFlags.size === 0
          ? fellingRefs
          : new Set([...fellingRefs, ...hiddenFlags]),
    );
  };
  const presentFellings =
    deps.fellingClips === undefined
      ? null
      : createFellingPresenter(
          {
            addMapObjects: (objects) => renderer.addMapObjects(objects),
            setWithheldRefs: (refs) => {
              fellingRefs = refs;
              withhold();
            },
          },
          deps.fellingClips,
          deps.elevation,
        );
  // The wall and road tools light where a line starts, then the started line's reach; the gate tool the
  // spans it can cut into.
  const palisadeWash = () => {
    const { controller } = toolPanel;
    const line = controller.activeLine();
    const lit = line !== null ? line.reach() : (controller.lineStarts() ?? controller.gateSites());
    if (lit === null) return null;
    const gfxIndex = controller.palisadeGfxIndex();
    const owner = controller.palisadeOwner();
    const answers: LitAnswers | null = controller.roadActive()
      ? { tool: 'road' }
      : gfxIndex !== null && owner !== null && controller.palisadeMode() !== 'gate'
        ? { tool: 'palisade', gfxIndex, owner }
        : null;
    return litOverlayFrame(lit, answers, cameraCtl.camera(), app.screen.width, app.screen.height);
  };
  const dockOverlay = (vehicle: number) =>
    dockOverlayFrame(vehicle, cameraCtl.camera(), app.screen.width, app.screen.height);
  // The pointer as the running frame read it, for the placement probes bound once below.
  let pointer: { clientX: number; clientY: number } | null = null;
  // A pointer over the HUD aims no dock click.
  const berthsAt = (tile: Tile): readonly BerthMark[] =>
    pointer !== null && controls.claimsPointer(pointer.clientX, pointer.clientY)
      ? []
      : controls.berthPreview(tile).map((berth) => ({ col: berth.col, row: berth.row, hull: berth.dock }));
  const tileAt = (): Tile | null =>
    pointer === null ? null : toolPanel.clientToTile(pointer.clientX, pointer.clientY);
  const palisadePreview = (tile: Tile) => toolPanel.controller.palisadePreview(tile);
  const roadPreview = (tile: Tile) => toolPanel.controller.roadPreview(tile);
  const gatePreview = (tile: Tile) => toolPanel.controller.gatePreview(tile);
  const shipWaterProbe = shipWaterWarnAt === undefined ? {} : { shipWaterAt: shipWaterWarnAt };
  const blessingProbe = blessingRangeFor === undefined ? {} : { blessingRangeFor };
  // A frame may advance several ticks; `steps` is read back after the driver returns.
  let steps = 0;
  // A playback takes no handover, so none may stop its clock.
  const stopsForHandover = !deps.sharedClock && deps.replayPlayback !== true;
  const collect = (): void => {
    steps++;
    recordTickDiagnostics(host);
    const events = host.tickEvents();
    if (events.length > 0) combatTicks.push({ tick: host.tick, events });
    for (const ev of events) {
      frameEvents.push(ev);
      if (stopsForHandover && stopsClockForHandover(ev)) driver.setPaused(true);
    }
  };

  let stage: FrameStage = 'viewport';
  function frame(nowMs: number): void {
    stage = 'viewport';
    if (loop.suspended?.() === true && !deps.sharedClock) driver.setPaused(true);
    syncViewport(nowMs);
    pointer = pointerAt();
    const elapsed = nowMs - lastMs;
    lastMs = nowMs;
    // Times our CPU work only, so the overlay can split the frame into CPU vs GPU/compositor.
    const cpu0 = performance.now();
    frameEvents.length = 0;
    combatTicks.length = 0;
    // A persistently high step count is the sim falling behind wall-clock.
    steps = 0;
    stage = 'advance';
    const renderAlpha = driver.advance(elapsed, collect);
    // A synchronous driver failure can tear down the view while advance is on the stack.
    if (loop.isDisposed?.()) return;
    const advanceMs = performance.now() - cpu0;
    const offThread = deps.offThreadTickCost?.() ?? null;
    cameraCtl.update(elapsed); // a no-op while the system menu holds the camera suspended
    // Idempotent: the sepia wash mirrors the pause flag and the relay's hold every frame rather than
    // on transitions, so neither a pauser nor the relay feed has to know about the renderer.
    const paused = driver.paused || loop.clockHeld?.() === true;
    renderer.setPaused(paused);
    // Before anything draws: the map entry's resource handover must release a first-worked node in the
    // same frame the pool starts drawing it.
    if (frameEvents.length > 0) deps.onEvents?.(frameEvents);
    if (deps.sharedClock && deps.confirmedMatchEnd?.() != null) loop.onMatchEnd?.();
    stage = 'snapshot';
    const snap0 = performance.now();
    const snap = host.snapshot();
    const snapMs = performance.now() - snap0;
    stage = 'hud';
    // One fog read shared by the renderer, the minimap mask and the event filter, so no consumer can
    // disagree about a cell. `null` is fog off; a spectator gets it view-only, sim fog state untouched.
    const fogView = loop.fogView();
    fogGates.setFrame(fogView); // before anything below consults the predicates
    renderer.updateFog(fogView, loop.rememberedFog());
    deps.onFogSight?.();
    // Presentation only: a fight in the fog must neither splatter blood nor ring audible clangs. Event
    // `at` coords are half-cell nodes. The entry's `onEvents` above keeps the unfiltered list, since a
    // fogged tree felled by an enemy must still hand over its static sprite.
    const shownEvents = loop.withScriptSounds(frameEvents);
    const presentEvents =
      fogView === null
        ? shownEvents
        : shownEvents.filter(
            (ev) => !('at' in ev) || ev.at === null || fogGates.seesNode(ev.at.hx, ev.at.hy),
          );
    toolPanel.controller.update(hudModelFor(snap), peaceHoldsUntilTickOf(snap));
    // An open briefing's map pictures, painted over the window during `renderer.update`.
    renderer.setMapViews(toolPanel.controller.mapViews());
    // Unfiltered: the notes are the seat's own affairs, and its own settler in the fog still starves.
    toolPanel.controller.presentMessages(snap, frameEvents, host.departed(), renderAlpha);
    toolPanel.controller.presentFigures(snap, renderAlpha);
    // Re-placed every frame; the unit dots redraw on a throttled cadence, the fog mask only on a fog
    // generation change.
    const lostGoals = controls.lostGoals();
    mountedMinimap.update(snap, fogView, lostGoals, controls);
    diplomacyMap.refresh();
    // Decided here from the host's placement probe and handed over as plain data: the renderer stays a
    // pure projection and never calls back into the host.
    const held = toolPanel.controller.placementBuilding();
    if (held !== null && held.look !== heldLook) deps.showLook?.(held.look);
    heldLook = held?.look;
    const cursor = placementCursor({
      building: held,
      palisadeGfxIndex: toolPanel.controller.palisadeGfxIndex(),
      roadActive: toolPanel.controller.roadActive(),
      signpostActive: controls.signpostPlacementActive(),
      dockVehicle: controls.dockPickVehicle(),
      berthsAt,
      flagActive: controls.workFlagPlacementActive(),
      buildingOverlay,
      signpostOverlay,
      dockOverlay,
      tileAt,
      canPlaceAt,
      plotAt: ghostPlotAt,
      footprintOf,
      exploredNode: fogGates.exploredNode,
      ...shipWaterProbe,
      defenceRangeAt,
      ...blessingProbe,
      canPlaceSignpostAt,
      palisadePreview,
      roadPreview,
      gatePreview,
      anchored: toolPanel.controller.activeLine() !== null,
      palisadeWash,
      localPlayer,
    });
    renderer.updatePlacementOverlay(cursor.overlay);
    renderer.updatePlacementGhost(cursor.ghost, snap);
    // The armed rally pick carries its banner on the cursor, beside the one a selected barracks keeps.
    const rallyTile =
      controls.rallyPickActive() && pointer !== null
        ? toolPanel.clientToTile(pointer.clientX, pointer.clientY)
        : null;
    const planted = plantedBanners(snap);
    const rallyBanners =
      rallyTile === null
        ? planted
        : [
            ...planted,
            {
              id: RALLY_PREVIEW_ID,
              hx: rallyTile.col,
              hy: rallyTile.row,
              colour: loop.rallyColourOf(localPlayer),
              preview: true,
            },
          ];
    // The held ship workshop's warning rides the ghost: the tint and the cursor chip both read the `warn`
    // the verdict stamped on the ghost the frame shows, so a fogged or refused spot says nothing, and the
    // chip hides the frame the pick or the tile changes.
    if (onShipWaterHint !== undefined) {
      const ghost = cursor.ghost;
      onShipWaterHint(
        ghost !== null && ghost.kind === 'building' && ghost.warn === true && pointer !== null
          ? { clientX: pointer.clientX, clientY: pointer.clientY }
          : null,
      );
    }
    const wallDemolish = toolPanel.controller.wallDemolishHighlight(
      pointer === null ? null : { x: pointer.clientX, y: pointer.clientY },
    );
    setCanvasCursor(
      deps.canvas,
      'placement',
      wallDemolish !== null
        ? wallDemolishPointer(wallDemolish)
        : placementPointer(
            toolPanel.controller.placementBuilding() !== null ||
              toolPanel.controller.palisadeGfxIndex() !== null ||
              toolPanel.controller.roadActive(),
            cursor.ghost,
          ),
    );
    // Before `renderer.update`, so the panel a rebuild bakes and the portrait inset painted over it both
    // show this frame's state.
    stage = 'controls';
    controls.tick(snap);
    controls.presentFigures(snap, renderAlpha);
    // World cutouts centred on the selection and on the trade window's houses, rendered into their boxes
    // during `renderer.update`; the list is the same object while the boxes hold still.
    renderer.setPortraitInsets(controls.portraits());
    renderer.updateConstructionPlots(host.constructionPlots());
    geometryDebug.update(snap);
    // The gate tool marks the walls it can cut into, the wall brush the wall it would tear down; otherwise
    // an armed pick marks its targets, and the one it aims at stands for the hovered target.
    const pickMarks = controls.targetMarks();
    renderer.setTargetMarks(toolPanel.controller.gateSites()?.highlight ?? wallDemolish ?? pickMarks);
    const aimed = controls.aimTarget(
      pointer !== null && !controls.claimsPointer(pointer.clientX, pointer.clientY) ? pointer : null,
    );
    stage = 'render';
    const constructionSigns = constructionSignsFor(snap);
    // Blood and bones decay against the sim tick, so a pause or a screenshot reproduces.
    presentCombatEffects(combatTicks, snap, renderer, fogView === null ? undefined : fogGates.seesNode);
    // Every frame, stepped or not: a playing clip ends on the tick, and its trunk shows with that frame.
    presentFellings?.(presentEvents, snap.tick);
    const flags = foreignFlags(snap);
    if (flags !== hiddenFlags) {
      hiddenFlags = flags;
      withhold();
    }
    // A script's earthquake shakes the drawn world alone; picking and the HUD keep the steady frame.
    presentation?.steerCamera(snap, renderAlpha, nowMs);
    const jitter = presentation?.jitter(nowMs) ?? null;
    const camera = cameraCtl.camera();
    const drawnCamera =
      jitter === null
        ? camera
        : { ...camera, offsetX: camera.offsetX + jitter.dx, offsetY: camera.offsetY + jitter.dy };
    // The renderer culls the marks by this box, so the projections read only the units under it.
    const markViewport = cameraViewport(
      drawnCamera,
      app.screen.width,
      app.screen.height,
      SPRITE_CULL_MARGIN + (deps.elevation?.maxLift ?? 0),
    );
    const settlerBubbles = settlerBubblesFor(snap, toolPanel.controller.notedSettlers(), markViewport);
    const doorBadges = doorBadgesFor(snap, markViewport);
    const lifeHearts = lifeHeartsFor(snap, markViewport);
    const experienceStars = experienceStarsFor(snap, markViewport);
    const roadOwner = toolPanel.controller.roadOwner();
    renderer.setOpenDoors(openDoorsFor(snap, markViewport));
    renderer.updateRoadEntrances(roadOwner === null ? null : roadEntrancesFor(snap, roadOwner, markViewport));
    const world0 = performance.now();
    if (!loop.worldHeld())
      renderer.update({
        snapshot: snap,
        camera: drawnCamera,
        tick: snap.tick,
        selection: controls.selectedIds(),
        // An armed pick's aim at this frame's pointer, else the pick the worldHover.update below made
        // against the freshly drawn list: that hovered-target outline trails the cursor's read by one
        // frame, like the card does its rest.
        hovered: (pickMarks !== null ? aimed : worldHover.hovered()) ?? undefined,
        fadeOccluders: fadeOccluders(),
        selectionTime: nowMs / 1000,
        alpha: renderAlpha,
        doorBadges,
        constructionSigns,
        settlerBubbles,
        lifeHearts,
        experienceStars,
        flagged: controls.flaggedFlagIds(),
        focused: controls.focusedIds(),
        groupNumbers: controls.groupNumbers(),
        rangeRings: controls.rangeRings(),
        orderMarkers: controls.orderMarkers(),
        mapPings: loop.mapPings?.(),
        rallyBanners,
        targetFlashes: controls.targetFlashes(),
        lostGoals,
        lostGoalPulse: lostGoalPulse(nowMs),
        gpuTimer: perfReadout.gpuTimer(),
      });
    const worldMs = performance.now() - world0;
    stage = 'overlays';
    loop.mapOverlay?.update(snap, drawnCamera, app.screen, loop.viewer.seat(), fogView);
    controls.refreshCursor(snap);
    worldHover.update(snap, nowMs); // after controls, so the pointer-claim state is current
    presentation?.frame(snap, drawnCamera, nowMs);
    deps.onFrame?.(snap);
    // Timed only while a recording asks: the audio path's own share of the frame.
    stage = 'audio';
    const audio0 = emitPhase === null ? 0 : performance.now();
    // After `renderer.update`, which stepped the weather this frame.
    soundDriver?.updateWeather(renderer.weatherConditions(), (snap.tick + renderAlpha) / TICKS_PER_SECOND);
    if (soundDriver !== null) {
      const soundSeat = loop.viewer.seat();
      soundDriver.update({
        events: presentEvents,
        snapshot: snap,
        camera: cameraCtl.camera(),
        canvasW: app.screen.width,
        canvasH: app.screen.height,
        terrain: deps.terrainGrid,
        // Life-event jingles ring only for our own entities, not enemies or wildlife, and the attack alert
        // shouts in our tribe's voice; neither sounds for nobody's seat.
        ...(soundSeat === null ? {} : { localPlayer: soundSeat, localTribe: seatTribeOf(soundSeat) }),
        // A settler's authored action cues locate their emitter off the snapshot, not off events, so
        // they need their own fog gate: a hidden enemy must not natter or hammer out of empty black.
        visibleTile: fogGates.visibleTile,
        // Terrain ambience sounds over all explored ground: the grey still shows the land.
        exploredTile: fogGates.exploredTile,
        fogRevision: fogGates.revision(),
        // A held clock freezes the landscape's birds and branches with the world.
        paused,
        // Which mood variant of the map's music plays: our head-count and how we stand with the roster.
        standingOf: musicStanding,
        // The idle chatter and animal calls roll over what the renderer just drew, the original's "seen"
        // counters; read only on a frame that advanced a tick.
        drawnCreatures: () => drawnCreatureIds(renderer.drawnItems()),
      });
    }
    if (emitPhase !== null) emitPhase('frame/audio', audio0, performance.now());
    stage = 'stats';
    const cpuMs = performance.now() - cpu0;
    // The remainder after the driver and the snapshot, so the three sum to cpuMs.
    const drawMs = cpuMs - advanceMs - snapMs;
    if (emitPhase !== null) {
      // Named approximation: drawMs spans two disjoint intervals but is emitted as the tail one.
      emitPhase('frame/sim', cpu0, cpu0 + advanceMs);
      emitPhase('frame/snapshot', snap0, snap0 + snapMs);
      emitPhase('frame/draw', snap0 + snapMs, cpu0 + cpuMs);
    }
    const sample: FrameSample = {
      elapsedMs: elapsed,
      tick: snap.tick,
      steps,
      // A monotonic session total; the fold derives the per-window delta from it.
      droppedTicks: driver.droppedTicks,
      speed: driver.speed,
      paused: driver.paused,
      entities: snap.entities.length,
      cpuMs,
      simMs: offThread?.simMs ?? advanceMs,
      receiveMs: offThread?.receiveMs ?? 0,
      batches: offThread?.batches ?? 0,
      leadTicks: offThread?.leadTicks ?? 0,
      snapMs,
      drawMs,
      worldMs,
      ...renderer.stats(),
    };
    frameStats.record(sample);
    const shortfallSpeed = frameStats.sustainedShortfallSpeed();
    perfReadout.record(sample, shortfallSpeed);
    loop.onSpeedShortfall?.(shortfallSpeed, driver.speed);
  }
  return startRafLoop(frame, {
    fpsLimit: loop.fpsLimit,
    onFrameError: (error) => frameFailed(error, stage),
    ...(loop.onFirstFrameShown === undefined ? {} : { onFirstFrameShown: loop.onFirstFrameShown }),
  });
}
