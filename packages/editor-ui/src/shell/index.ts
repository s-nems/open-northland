import type { EditorReturn } from '@open-northland/client-shell/address/editor-address';
import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { localizedMapText } from '@open-northland/content/map/strings';
import type { ContentSet, SubMapId } from '@open-northland/data';
import type { ProblemRow, ProblemStage } from '@open-northland/editor/check';
import type { History, StepInfo } from '@open-northland/editor/history';
import type { CopyStamp } from '@open-northland/editor/io';
import { type MapModel, type MapScopeModel, STAGES, type StageId } from '@open-northland/editor/model';
import { hasEmptyField } from '@open-northland/editor/rules';
import { type GroundRules, type RegionClipboard, roughnessExceptionAt } from '@open-northland/editor/terrain';
import type { RgbaImage } from '@open-northland/formats/image';
import { bcp47Tag, currentLocale, formatMessage, mapTextLanguage, messages } from '@open-northland/i18n';
import type { MetaDocument, RuleId } from '@open-northland/map-format';
import { desktopMaps } from '@open-northland/platform/desktop-bridge';
import type {
  Camera,
  CellBox,
  ElevationField,
  EntityBounds,
  SceneTerrain,
  WorldRenderer,
} from '@open-northland/render';
import type { MinimapObjects } from '@open-northland/render/data';
import type { NodeFactsAnswer, WorldSnapshot } from '@open-northland/sim';
import { isTypingTarget } from '@open-northland/ui/hotkeys';
import { keyDisplayLabel } from '@open-northland/ui/keybindings';
import { displayViewOf, uiScaleFor } from '@open-northland/ui/layout/ui-scale';
import { attachTipLayer } from '@open-northland/ui/parts/tip-layer';
import { createTooltip } from '@open-northland/ui/parts/tooltip';
import type { HudDomRoot } from '@open-northland/ui/root';
import type { CameraController } from '@open-northland/world-view/camera/index';
import { detailModeOf } from '@open-northland/world-view/graphics/enhancements';
import { applyWhenWarmed } from '@open-northland/world-view/graphics/shader-warmup';
import { nodeBounds, type Tile } from '@open-northland/world-view/picking';
import { OPENING_STAGE, playedInPlace } from '../address.js';
import { createBalancePanel } from '../balance/panel.js';
import { createExportFoot } from '../check/export-foot.js';
import type { MapProblems } from '../check/problems.js';
import { editorSeats, rowScope, rowSentence } from '../check/sentence.js';
import { createCheckStage } from '../check/stage.js';
import { createFilmPreview } from '../controls/film-preview.js';
import { createToasts } from '../controls/toast.js';
import { createConverterPanel } from '../converter/panel.js';
import type { NewMapRequest } from '../first-screen/request.js';
import type { StartDialogs } from '../first-screen/start.js';
import type { SavedFragments } from '../fragments/store.js';
import { type EditorMessages, editorText } from '../i18n/index.js';
import { createItemsPanel } from '../items/panel.js';
import type { ViewLayerId } from '../layers/catalogue.js';
import type { GridCell } from '../layers/cells.js';
import { hexAt } from '../layers/hexes.js';
import { visibleNodes } from '../layers/range.js';
import type { WorldStart } from '../layers/surroundings.js';
import { createLibrary, type LibraryDeps } from '../library/view.js';
import { createOpenMapExport } from '../map-file/export.js';
import type { MarksLayer } from '../marks/layer.js';
import type { RulesMap } from '../marks/rule-marks.js';
import { createRulePlans } from '../marks/rule-plans.js';
import { createScriptMoves, type ScriptMoves } from '../marks/script-moves.js';
import { createEditorSettings } from '../menu/settings.js';
import { createPeoplesPanel } from '../peoples/panel.js';
import type { ContentChoices } from '../reading/choices.js';
import type { ContentNames } from '../reading/content-names.js';
import type { MapChoice } from '../reading/map-choices.js';
import { windowClock } from '../save/autosave.js';
import { copyTitle } from '../save/copy-name.js';
import type { CopyOf } from '../save/open.js';
import type { MapSaver } from '../save/saver.js';
import type { ObjectClipboard } from '../stages/objects/select/clipboard.js';
import { createObjectsStage, type ObjectsContent } from '../stages/objects/stage.js';
import { createPlayersStage } from '../stages/players/stage.js';
import type { FlowPresence } from '../stages/rules/flow/window.js';
import { createRulesStage } from '../stages/rules/stage.js';
import type { GroundPlay } from '../stages/terrain/ground-play.js';
import { createTerrainStage } from '../stages/terrain/stage.js';
import type { RoomSize } from '../stages/texts/files/room-size.js';
import { createTextsStage } from '../stages/texts/stage.js';
import { createSubMapActions } from '../sub-maps/actions.js';
import { createMapsMenu } from '../sub-maps/menu.js';
import type { PlayerChoices } from '../units/choices.js';
import type { Clothing } from '../units/clothing.js';
import { createUploadConverter } from '../uploads/convert.js';
import type { FilmJobs } from '../uploads/film/jobs.js';
import type { OpenMapVersions } from '../versions/open-map.js';
import { createVersionsPanel } from '../versions/panel.js';
import type { GroundArt } from '../view/ground-art.js';
import type { GroundSwatch } from '../view/ground-swatches.js';
import type { HexNames } from '../view/hex-names.js';
import type { UnitKind } from '../view/pointer.js';
import type { SignpostAids } from '../view/signposts.js';
import type { UnitPreview } from '../view/unit-preview.js';
import { followFieldEdit } from './field-edit.js';
import { createShellFrame } from './frame/frame.js';
import { watchFoldedClick } from './frame/panel-fold.js';
import { readPanelWidth, storePanelWidth } from './frame/panel-width.js';
import { createStagePanels, isToolPanel, type PanelId } from './frame/panels.js';
import { createGameSoundPlayer } from './game-sound.js';
import { createEditorHold } from './hold.js';
import {
  CLEAN_VIEW_BINDING,
  handleShellKey,
  keyboardToHolder,
  SEE_THROUGH_BINDING,
  type ShellKeyActions,
  watchFieldTyping,
  watchMapKeys,
} from './keys.js';
import { createArmedMap } from './map/armed.js';
import { watchBrushWheel } from './map/brush-wheel.js';
import { createCleanView } from './map/clean-view.js';
import { watchHeldPointer } from './map/held-pointer.js';
import { watchMapJumps } from './map/jump.js';
import { createMapLayers } from './map/layers.js';
import { createMapOverlays } from './map/overlays.js';
import { createMapResize } from './map/resize.js';
import { createPlaceShower, placeAround } from './map/show-on-map.js';
import { createViewFit } from './map/view-fit.js';
import { createWorldReads } from './map/world-reads.js';
import { mapNameOf, shownMapText } from './map-text.js';
import { problemSummary, type StageMark, stageMark } from './marks.js';
import type { MinimapRoles } from './minimap/marks.js';
import { createEditorMinimap, type MinimapKeep } from './minimap/minimap.js';
import { createLanding, type ShellLanding, type ShellNotice } from './navigation/landing.js';
import { createStageLinks } from './navigation/links.js';
import { createUndoTravel, flowHolds } from './navigation/travel.js';
import { createStatusBar } from './status/bar.js';
import { hexLineText } from './status/hex-line.js';
import { watchMouseHint } from './status/mouse-hint.js';
import type { CursorPosition } from './status/position.js';
import { createTrail } from './status/trail.js';
import { createTopBar } from './top/bar.js';
import { createTopMenus } from './top/menus.js';
import { createPlay } from './top/play.js';
import { createSaveState } from './top/save-state.js';
import { createStageTabs } from './top/stage-tabs.js';
import { followVersionsButton } from './top/versions-button.js';
import './shell.css';

export type { CursorPosition } from './status/position.js';

import type { GoodIconPainter } from '@open-northland/ui/parts/good-slot';

/** The node lanes the layers of the map's objects draw, beside the shoals. */
const OBJECT_LANES: ReadonlySet<string> = new Set([
  'objectType',
  'objectLevel',
  'objectChest',
  'objectTint',
  'objectInfinite',
]);
/** What the shell's keys close of a modal dialog that closes itself on Esc: nothing. */
const LEFT_TO_ITS_DIALOG = { close: () => undefined };
/** The layer of the game's see-through view, which its key switches. */
const SEE_THROUGH_LAYER: ViewLayerId = 'seeThrough';
/** The stages without a tool of their own, whose click on an object or a unit opens Obiekty with it. */
const JUMPING_STAGES: ReadonlySet<StageId> = new Set<StageId>(['players', 'rules', 'texts', 'check']);

export interface EditorShellDeps {
  readonly root: HudDomRoot;
  readonly canvas: HTMLCanvasElement;
  readonly words: EditorMessages;
  readonly mapId: string;
  readonly renderer: WorldRenderer;
  readonly terrain: SceneTerrain;
  readonly elevation: ElevationField;
  /** The mean colour of each of the map's ground patterns, which gains the colours of the patterns the
   *  map gains, and each cell's colour mixed from them, rewritten where the ground changes; null
   *  without ground lanes or pages. */
  readonly patternColours: readonly (number | undefined)[] | null;
  readonly cellColours: Uint32Array | null;
  /** The rules the ground tools bake by, and the colour of each ground they paint. */
  readonly groundRules: GroundRules;
  readonly groundSwatches: Promise<ReadonlyMap<string, GroundSwatch>>;
  /** What the game does with each ground the rules name, which the ground tools' tips say. */
  readonly groundPlays: ReadonlyMap<string, GroundPlay>;
  /** The pages the ground is drawn from, for „Popraw pole”'s pictures; null under a presentation pack. */
  readonly groundArt: GroundArt | null;
  /** The game's vertex colour table, whose colours „Barwa” offers; empty when the content has none. */
  readonly tintPalette: readonly number[];
  readonly camera: CameraController;
  readonly history: History;
  /** The map's documents open for editing. */
  readonly model: MapModel;
  /** The main map or the sub-map the view draws, which every stage edits. */
  readonly scope: MapScopeModel;
  /** What a rule's sentence names from the content and the game's catalogues. */
  readonly ruleContent: ContentNames;
  /** The content the map is played with, the map's custom peoples included. */
  readonly content: ContentSet;
  /** The content before the map's custom peoples compile, whose base graphics custom art replaces. */
  readonly contentIr: ContentIr;
  /** What the rule forms offer from the content. */
  readonly ruleChoices: ContentChoices;
  /** The maps the game lists, which the mode form offers. */
  readonly ruleMaps: readonly MapChoice[];
  /** What the Obiekty stage places, and how the map draws it. */
  readonly objects: ObjectsContent;
  /** What the Players stage offers and names from the content. */
  readonly playerChoices: PlayerChoices;
  /** The looks a people group may wear. */
  readonly clothing: Clothing;
  /** The session's copied region, which a view built anew keeps. */
  readonly regionClipboard: RegionClipboard;
  /** The author's saved fragments, which every map pastes. */
  readonly fragments: SavedFragments;
  /** The objects copied in Obiekty, which another map pastes too. */
  readonly objectClipboard: ObjectClipboard;
  /** The films the session converts. */
  readonly films: FilmJobs;
  /** What a room sends a joining player. */
  readonly room: RoomSize;
  /** The map's problems, which the Check stage lists. */
  readonly problems: MapProblems;
  /** The editor world as the view now shows it. */
  readonly world: () => ShellWorld;
  /** The units the map shows before the world the view draws has them. */
  readonly units: UnitPreview;
  /** The game's signpost overlay on the map. */
  readonly signposts: SignpostAids;
  /** Paints a good's icon from the game's art. */
  readonly goodIcons: GoodIconPainter;
  /** An owner's pennant colour. */
  readonly ownerColour: (player: number) => number;
  /** What the minimap reads to mark the world as the game's does. */
  readonly minimapRoles: MinimapRoles;
  /** Where the scope keeps the minimap's picture between its views. */
  readonly minimapKeep: MinimapKeep;
  /** Load the art of the people of tribe type `tribe` the map draws. */
  readonly prepareTribe: (tribe: number) => void;
  /** The node under a client point of the map, or null off the map or over the interface. */
  readonly nodeAt: (clientX: number, clientY: number) => Tile | null;
  /** The world point under a client point, past the map's edge and over the interface too. */
  readonly worldAt: (clientX: number, clientY: number) => { readonly x: number; readonly y: number };
  /** The cell whose ground is drawn under a client point of the map, or null off it or over the
   *  interface. */
  readonly cellAt: (clientX: number, clientY: number) => GridCell | null;
  /** The node of the landscape object drawn front-most under a client point, of a picture `leastPx` px or
   *  more on the screen; null for none. */
  readonly objectAt: (clientX: number, clientY: number, leastPx?: number) => Tile | null;
  /** The world entity of a building, settler, vehicle or signpost a click on a client point takes, of a
   *  picture `leastPx` px or more on the screen and of the drawn kind `only` where given; null for none. */
  readonly unitEntityAt: (
    clientX: number,
    clientY: number,
    leastPx?: number,
    only?: UnitKind,
  ) => number | null;
  /** The world box of the landscape object drawn on a node of the half-cell lattice; undefined for none. */
  readonly objectBounds: (node: number) => EntityBounds | undefined;
  /** The saves of the open map. */
  readonly saver: MapSaver;
  /** What the open map is a copy of, for the copy notice. */
  readonly copyOf: CopyOf;
  /** A new identity for the map saved as a new one; null where the build cannot make one. */
  readonly copyStamp: () => CopyStamp | null;
  /** The versions of the open map, which its versions panel lists and makes. */
  readonly versions: OpenMapVersions;
  /** What „Moje mapy” reads and writes through. */
  readonly library: Pick<
    LibraryDeps,
    'store' | 'gameMapName' | 'worker' | 'kept' | 'mapsFolder' | 'revision' | 'now' | 'takenTitles'
  >;
  /** What the shell says once its view shows ({@link EditorShell.shown}), as a toast: why the view was
   *  built anew; null for nothing. */
  readonly notice: ShellNotice | null;
  /** Where the shell takes the author once it is open; null for the opening stage's first control. */
  readonly landing: ShellLanding | null;
  /** The stage the map opens on. */
  readonly openingStage: StageId;
  /** Told each stage the author opens. */
  readonly onStage: (stage: StageId) => void;
  /** „Nowa mapa” and „Otwórz kopię mapy z gry”, which „Moje mapy” offers. */
  readonly dialogs: StartDialogs;
  /** Opens map `mapId` in the editor in place of this one; with `play`, asking at once about its match
   *  start. */
  readonly onOpen: (mapId: string, play?: boolean) => void;
  /** Opens map `mapId`, into which a restore just wrote its version `version` or a map file was read
   *  (null), in place of this one. */
  readonly onRestored: (mapId: string, version: string | null) => void;
  /** Opens the new map `request` asks for in place of this one. */
  readonly onNew: (request: NewMapRequest) => void;
  readonly onLeave: () => void;
  /** Hands the page to the game's match start on the stored map, leading back by `back`. */
  readonly onPlay: (back: EditorReturn) => void;
  /** Shows the main map or sub-map `subMap` in place of the one shown, the view built anew on the stage
   *  open then; `notice` is what the new view says as it opens and `landing` where it takes the author. */
  readonly onScope: (subMap: SubMapId | null, notice: ShellNotice | null, landing?: ShellLanding) => void;
  /** Builds the view anew over the same session for the game's settings it takes only so, in the
   *  language they name, landing where `landing` says. */
  readonly onSettings: (landing: ShellLanding | null) => void;
  /** The view's renderer took changed graphics settings at once. */
  readonly onGraphics: () => void;
}

/** The editor world and its facts of every node, which the hex layers and the hex line read. */
export interface ShellWorld {
  readonly snapshot: WorldSnapshot;
  readonly hexes: NodeFactsAnswer;
  /** Each node's open `HEX_EDGE` bits: the ground lattice the world's walks step along. */
  readonly groundEdges: Uint8Array;
  readonly hexNames: HexNames;
  /** The forest and ore the game's minimap draws of the world's resource nodes. */
  readonly minimapObjects: MinimapObjects;
  /** The starts of the players in the match, which „Okolice startów” rings. */
  readonly starts: readonly WorldStart[];
}

/** The frame around the map view: stages, panels, bars, layers, minimap, help and the keys. */
export interface EditorShell {
  /** The cursor's position; past the map's edge, `beyond` is the node it would be on. */
  showPosition(position: CursorPosition, beyond: Tile | null): void;
  /** The ground's lanes changed in `box` and are drawn: the layers over the ground follow. */
  groundDrawn(box: CellBox): void;
  /** An edit of the ground in `box` ended and its colours are written: the minimap and the flat layer
   *  follow. */
  groundSettled(box: CellBox): void;
  /** The map changed under the world the view shows: what the hex line reads off it lags. */
  worldStale(): void;
  /** The view shows another world: the hex layers and the hex line follow. */
  worldShown(): void;
  /** The view draws the documents' units as they now stand over the world it shows: what reads the
   *  world's entities follows, and what the hex line reads off the world still lags. */
  unitsShown(): void;
  /** After each drawn frame: what follows the camera and the history. */
  afterFrame(): void;
  /** Whether the world draws its buildings and trees faded, as the game's see-through view does. */
  seesThrough(): boolean;
  /** Whether a window hides the whole map, which then needs no drawing. */
  mapCovered(): boolean;
  /** The loading card is gone and the view shows: the notice it opens with stands its full time in view. */
  shown(): void;
  /** „Zagraj” on the open map. */
  play(): void;
  /** Opens Sprawdzenie with its first row that blocks play marked, the keyboard on the row's fix. */
  showFix(): void;
  /** Says that version `name` was restored into the map, with „Cofnij przywrócenie” and „Pokaż wersje”. */
  showRestored(name: string): void;
  /** The shown terrain as the game's lists show a map without a picture of its own; null once the
   *  shell is gone. */
  preview(): Promise<RgbaImage | null>;
  /** What the player holds the editor with: a pressed pointer, as a stroke or a drag is, or a window
   *  that holds the editor still; null for neither. */
  held(): EditorHeld | null;
  /** The ids the open stage has selected: the rule open in Reguły, the units the pointer of Obiekty
   *  holds. */
  selected(): readonly string[];
  dispose(): void;
}

/** What holds the editor that an edit of the map would cut into. */
export type EditorHeld = 'pointer' | 'hold';

export function mountEditorShell(deps: EditorShellDeps): EditorShell {
  const { root, words, camera, history } = deps;
  const shell = words.shell;
  const lifetime = new AbortController();
  const plane = root.element;
  plane.classList.add('editor');
  const chip = createTooltip();
  const tips = attachTipLayer(plane, chip);
  /** The key of the clean view, as the player bound the game's own key that hides its interface. */
  const cleanBinding = readStoredSettings().keyBindings.hudToggle ?? CLEAN_VIEW_BINDING;
  const cleanKey = keyDisplayLabel(cleanBinding);
  /** The key of the see-through view, as the player bound the game's own. */
  const seeThroughBinding = readStoredSettings().keyBindings.revealToggle ?? SEE_THROUGH_BINDING;
  const seeThroughKey = keyDisplayLabel(seeThroughBinding);

  // The opening stage is entered from the editor's first, as a switch to it would be.
  let stage: StageId = OPENING_STAGE;
  /** The panel shown now: a stage's or a tool panel left of the texts stage. */
  let panel: PanelId = OPENING_STAGE;
  /** Whether the peoples, items or balance panel changed the map's own rules since it opened. */
  let peoplesDirty = false;
  let itemsDirty = false;
  let balanceDirty = false;
  /** The stage whose map tools and marks show: a map stage, never a tool panel. */
  const mapStage = (): StageId => (isToolPanel(panel) ? 'terrain' : panel);
  /** What „Przebieg” shows, which the map's layers follow on Reguły and Gracze. */
  let flow: FlowPresence = { kind: 'closed' };

  // The open stage's tab pressed again folds its panel away; pressed while folded, it shows the panel.
  const pickPanel = (next: PanelId): void => {
    if (next === panel && !frame.collapsed()) frame.setCollapsed(true);
    else if (isToolPanel(next)) switchPanel(next);
    else openStage(next);
  };
  const tabs = createStageTabs(words, pickPanel);
  const top = createTopBar(words, tabs.element, (name) => texts.renameMap(name));
  top.converter.addEventListener('click', () => pickPanel('converter'));
  // The keyboard goes to the open panel's control, else its tab or, for the converter, its button.
  const focusOpenPanel = (): void => {
    if (panel === 'converter') top.converter.focus({ preventScroll: true });
    else tabs.focusSelected();
  };
  // Closed, the trail hands the keyboard to the first control of the stage open now, else its tab. The
  // trail never shows on its origin, Sprawdzenie.
  const trail = createTrail(
    shell,
    (shown) => words[shown].name,
    (next) => openStage(next),
    () => {
      if (!panels.focusFirst(panel)) focusOpenPanel();
    },
  );
  const links = createStageLinks({
    words,
    shown: deps.scope.subMap,
    stage: () => stage,
    openStage: (next) => openStage(next),
    trail,
    toast: (text) => toasts.show(text),
    stages: () => ({ rules, players, texts, objects }),
  });
  const cells = {
    width: deps.terrain.width,
    height: deps.terrain.height,
    liftAt: (col: number, row: number) => deps.elevation.liftAt(col, row),
  };
  const fit = createViewFit({ camera, cells, view: () => frame.view });
  const sentence = (row: ProblemRow): string =>
    rowSentence(words, row, editorSeats(deps.model, rowScope(row)));
  const overlays = createMapOverlays({
    renderer: deps.renderer,
    camera,
    terrain: deps.terrain,
    elevation: deps.elevation,
    model: deps.model,
    scope: deps.scope,
    world: deps.world,
    objectBounds: deps.objectBounds,
    cells,
    fit,
  });
  const { placeMarker, brushOutline } = overlays;
  const showPlace = createPlaceShower({
    giveMap: () => frame.giveMap(),
    worldBox: (box) => fit.worldBoxOf(box),
    camera,
    ring: (at) => placeMarker.show(at),
  });
  const check = createCheckStage({
    words,
    problems: deps.problems,
    sentence,
    shown: deps.scope.subMap,
    cells,
    elevation: deps.elevation,
    camera,
    ring: (at) => placeMarker.show(at),
    trail,
    toast: (text) => toasts.show(text),
    clearOfToast: (target) => toasts.keepClear(target),
    stage: () => stage,
    openStage: (next) => openProblemStage(next),
    show: (finding) => landing.showFix(finding),
    showProblems: () => showProblems(),
  });
  /** The map a stage draws places on and picks them from, over its own layer of marks. */
  const mapOver = (layer: MarksLayer): RulesMap => ({
    show: (shown) => layer.show(shown),
    preview: (mark) => layer.preview(mark),
    previewPlan: (plan) => planSeats.preview(plan),
    reveal: (hx, hy) => fit.revealNode(hx, hy),
    fit: (box) => fit.fitNodes(box),
    keepView: () => fit.keepView(),
    showPlace,
    shows: (box) => fit.meetsView(box),
    arm: (pick) => armed.arm(pick),
    cancel: () => armed.cancel(),
    release: () => armed.release(),
    objectAt: deps.objectAt,
    ownerColour: deps.ownerColour,
  });
  const mouse = watchMouseHint(
    {
      words: shell.mouse,
      spaceGrabs: () => camera.spaceGrabs(),
      setMouse: (left, hints) => status.setMouse(left, hints),
      setWheel: (does) => status.setWheel(does),
    },
    lifetime.signal,
  );
  const worldReads = createWorldReads({
    world: () => deps.world(),
    units: () => deps.scope.script.units,
    unitEntityAt: deps.unitEntityAt,
    objectAt: deps.objectAt,
    nodeWidth: () => nodeBounds(deps.terrain).width,
  });
  const terrain = createTerrainStage({
    words,
    model: deps.model,
    scope: deps.scope,
    history,
    rules: deps.groundRules,
    swatches: deps.groundSwatches,
    plays: deps.groundPlays,
    tintPalette: deps.tintPalette,
    groundArt: deps.groundArt,
    busy: () => keys.openPopover() !== undefined,
    say: (text, actions) => toasts.show(text, actions),
    isHeadquarters: deps.playerChoices.isHeadquarters,
    clipboard: deps.regionClipboard,
    fragments: { ...deps.fragments, stamp: deps.copyStamp },
    scale: () => root.currentScale(),
    hold: (held) => hold.set(held),
    map: {
      canvas: deps.canvas,
      nodeAt: deps.nodeAt,
      spaceGrabs: () => camera.spaceGrabs(),
      armed: () => armed.current() !== null,
      zoom: () => camera.camera().scale ?? 1,
      outline: (at, shape) => brushOutline.show(at, shape),
      outlineNodes: (nodes) => brushOutline.showNodes(nodes),
      weather: (view) => overlays.weatherOutline.show(view),
      roads: (shown) => overlays.roadMarks.setShown(shown),
      roadBlocker: worldReads.roadBlocker,
      setMouse: (next) => mouse.tool(next),
      tool: (name) => status.setArmed(name),
      arm: (pick) => armed.arm(pick),
      cancel: () => armed.cancel(),
      materialAt: worldReads.materialAt,
      reveal: (box) => fit.reveal(box),
      showPlace,
      cellAt: deps.cellAt,
      cells: (view) => overlays.cellOutline.show(view),
      region: (view) => overlays.regionOverlay.show(view),
    },
  });
  /** Shows `next` in place of the map shown, a field's typing taken into the map first. */
  const showScope = (
    next: SubMapId | null,
    notice: ShellNotice | null = null,
    landing?: ShellLanding,
  ): void => {
    commitTyping();
    deps.onScope(next, notice, landing);
  };
  const subMapActions = createSubMapActions({
    words,
    model: deps.model,
    history,
    rules: deps.groundRules,
    swatches: deps.groundSwatches,
    scale: () => root.currentScale(),
    shown: deps.scope.subMap,
    show: showScope,
    toast: (text, actions) => toasts.show(text, actions),
    undo: () => travel('undo'),
    showUnfilled: () => links.showUnfilled('rules', () => undefined),
    keyboardBack: () => panels.focusFirst(panel),
  });
  // One player of the game's sounds for every stage, so one sound plays at a time.
  const soundClips = new Map(deps.ruleChoices.sounds.map(({ sound, clips }) => [sound, clips]));
  const sounds = createGameSoundPlayer({
    clips: (sound) => soundClips.get(sound) ?? [],
    recordings: (asset) => deps.model.assetFiles.get(asset),
  });
  const filmPreview = createFilmPreview({
    model: deps.model,
    scale: () => root.currentScale(),
    language: currentLocale,
  });
  // The view bar, which holds the movements' toggle, is made after the stage that lights them.
  let scriptMoves: ScriptMoves | null = null;
  let litRule: RuleId | null = null;
  const rules = createRulesStage({
    moves: {
      light(rule) {
        litRule = rule;
        scriptMoves?.light(rule);
      },
      at: (hx, hy) => scriptMoves?.at(hx, hy) ?? null,
    },
    words,
    model: deps.model,
    scope: deps.scope,
    history,
    content: deps.ruleContent,
    choices: deps.ruleChoices,
    isHeadquarters: deps.playerChoices.isHeadquarters,
    equipment: { choices: deps.playerChoices, goodIcons: deps.goodIcons },
    grounds: deps.objects.grounds,
    clothing: deps.clothing,
    frame: () => frame.element,
    mapView: () => frame.view,
    toast: (text, actions) => toasts.show(text, actions),
    undo: () => travel('undo'),
    openStage: (next) => openStage(next),
    ...links.rules,
    openRuleIn: (subMap, rule) => showScope(subMap, null, { kind: 'rule', rule }),
    scale: () => root.currentScale(),
    sounds,
    filmPreview,
    // The Teksty i pliki stage is made after this one; its files are read once a question's form shows.
    files: () => texts.files,
    housePicture: deps.objects.housePicture,
    trail: (label, back) => trail.show(label, 'rules', { steps: [], back }),
    map: mapOver(overlays.marks),
    plan: () => players.planHost,
    flowPresence(shown) {
      flow = shown;
      overlays.showFor(mapStage(), flow);
      // The plan the pane holds draws on the open plan's layer, never again among the picked ones.
      planSeats.hold(flow.kind === 'plan' ? flow.seat : null);
    },
    keyboardBack: () => panels.focusFirst(panel),
  });
  const objects = createObjectsStage({
    words,
    model: deps.model,
    scope: deps.scope,
    history,
    content: deps.objects,
    choices: deps.playerChoices,
    clothing: deps.clothing,
    toast: (text) => toasts.show(text),
    goodIcons: deps.goodIcons,
    busy: () => keys.openPopover() !== undefined,
    tintPalette: deps.tintPalette,
    ...links.objects,
    clipboard: deps.objectClipboard,
    map: {
      canvas: deps.canvas,
      spaceGrabs: () => camera.spaceGrabs(),
      armed: () => armed.current() !== null,
      outline: (at, shape, refused) => brushOutline.show(at, shape, refused),
      marks: overlays.objectMarks,
      centreOn: (hx, hy) => fit.centreOn(hx, hy),
      showPlace,
      scale: () => root.currentScale(),
      nodeAt: deps.nodeAt,
      worldAt: deps.worldAt,
      lift: deps.elevation,
      arm: (pick) => armed.arm(pick),
      release: () => armed.release(),
      setMouse: (next) => mouse.tool(next),
      tool: (name) => status.setArmed(name),
      reveal: (box) => fit.reveal(box),
      shownNodes: () =>
        visibleNodes(camera.uncoveredView(), deps.elevation.maxLift, nodeBounds(deps.terrain)),
      ghost: (view) => overlays.ghost.show(view),
      signposts: {
        hold: (held) => mapLayers.holdSignpost(held),
        listen: (listener) => deps.signposts.listen(listener),
      },
      buildingAt: worldReads.buildingAt,
      buildingOn: worldReads.buildingOn,
      units: deps.units,
      world: () => deps.world(),
      unitAt: worldReads.unitAt,
      unitOfEntity: worldReads.unitOfEntity,
      objectAt: deps.objectAt,
      walkable: worldReads.walkable,
      ownerColour: deps.ownerColour,
      prepareTribe: deps.prepareTribe,
    },
  });
  const texts = createTextsStage({
    words,
    model: deps.model,
    scope: deps.scope,
    history,
    frame: () => frame.element,
    scale: () => root.currentScale(),
    ...links.texts,
    openRuleIn: (subMap, rule) => showScope(subMap, null, { kind: 'rule', rule }),
    openQuestionIn: (subMap, question) => showScope(subMap, null, { kind: 'thing', thing: question }),
    showNodes(subMap, nodes) {
      const place = placeAround(nodes);
      if (place === null) return;
      if (subMap === deps.scope.subMap) showPlace(place);
      else showScope(subMap, null, { kind: 'place', place });
    },
    arm: (pick) => armed.arm(pick),
    release: () => armed.release(),
    toast: (text, action) => toasts.show(text, action),
    uploads: createUploadConverter(),
    films: deps.films,
    filmPreview,
    room: deps.room,
    sounds,
    maps: deps.ruleMaps,
  });
  /** The world's starts and things on the minimap. */
  function showMinimapWorld(): void {
    const shown = deps.world();
    minimap.showWorld({ snapshot: shown.snapshot, objects: shown.minimapObjects });
    minimap.showStarts(
      deps.world().starts.map((start) => ({
        ...fit.worldOf(start.hx, start.hy),
        seat: start.seat,
        colour: start.colour,
      })),
    );
  }
  /** What reads the world's entities and starts follows the world drawn. */
  function followWorld(): void {
    layers.changed('world');
    armed.refresh();
    showMinimapWorld();
    players.worldShown();
  }
  /** F: the open stage's selection fills the view, else the whole map, zoomed in no closer than 100 %. */
  function frameView(): void {
    const { width, height } = nodeBounds(deps.terrain);
    const selected = stage === 'terrain' ? terrain.framed() : stage === 'objects' ? objects.framed() : null;
    fit.fill(selected ?? { x0: 0, x1: width - 1, y0: 0, y1: height - 1 });
  }
  const players = createPlayersStage({
    words,
    model: deps.model,
    scope: deps.scope,
    history,
    choices: deps.playerChoices,
    toast: (text, action) => toasts.show(text, action),
    ...links.players,
    centreOn: (hx, hy) => fit.centreOn(hx, hy),
    startsReach: (hexes) => layers.startsReach(hexes),
    showPlace,
    reveal: (hx, hy) => fit.revealNode(hx, hy),
    undo: () => travel('undo'),
    scale: () => root.currentScale(),
    goodIcons: deps.goodIcons,
    ruleContent: deps.ruleContent,
    ruleChoices: deps.ruleChoices,
    planMap: mapOver(overlays.planMarks),
    planTasks: (marks) => overlays.planTasks.show(marks),
    objectMeasure: deps.objects.measure,
    frame: () => frame.element,
    trail: (label, back) => {
      trail.show(label, 'players', { steps: [], back });
    },
    openFlow: (seat, opener) => rules.openFlowPlan(seat, opener),
    map: {
      arm: (pick) => armed.arm(pick),
      cancel: () => armed.cancel(),
      world: () => deps.world(),
      starts: (shown) => overlays.startMarks.show(shown),
      ghost: (ghost) => overlays.startMarks.ghost(ghost),
      units: deps.units,
      ownerColour: deps.ownerColour,
    },
  });
  const markOf = (id: ProblemStage): StageMark => stageMark(id, check.rows());
  // „Zapisz do pliku” of the open map, a draft while the game refuses it.
  const openExport = createOpenMapExport({
    editorWords: words,
    languageNames: messages().mainMenu.settings.languageNames,
    saver: deps.saver,
    name: () => mapNameOf(deps.model.meta) ?? null,
    draft: async () => (await deps.problems.blocking()).length > 0,
  });
  const exportFoot = createExportFoot(words.check.foot, bcp47Tag(), () =>
    openExport.saved((text) => toasts.show(text)),
  );
  const peoplesPanel = createPeoplesPanel({
    words: words.peoples,
    model: deps.model,
    history,
    content: deps.content,
    ir: deps.contentIr,
    names: deps.ruleContent,
    scale: () => root.currentScale(),
    changed: () => {
      peoplesDirty = true;
    },
  });
  /** A changed peoples list reaches the compiled map when the panel is put away. */
  function flushPeoples(): void {
    if (!peoplesDirty) return;
    peoplesDirty = false;
    deps.onSettings(null);
  }
  const itemsPanel = createItemsPanel({
    words: words.items,
    model: deps.model,
    history,
    content: deps.content,
    names: deps.ruleContent,
    scale: () => root.currentScale(),
    changed: () => {
      itemsDirty = true;
    },
  });
  /** A changed items list reaches the compiled map when the panel is put away. */
  function flushItems(): void {
    if (!itemsDirty) return;
    itemsDirty = false;
    deps.onSettings(null);
  }
  const converterPanel = createConverterPanel({ words: words.converter });
  const balancePanel = createBalancePanel({
    words: words.balance,
    model: deps.model,
    history,
    content: deps.content,
    names: deps.ruleContent,
    changed: () => {
      balanceDirty = true;
    },
  });
  /** Changed balancing values reach the compiled map when the panel is put away. */
  function flushBalance(): void {
    if (!balanceDirty) return;
    balanceDirty = false;
    deps.onSettings(null);
  }
  const panels = createStagePanels(words, {
    terrain: { body: terrain.element },
    objects: { body: objects.element },
    players: { body: players.element, stretches: true },
    rules: { body: rules.element, stretches: true },
    texts: { body: texts.element, stretches: true },
    check: { body: check.element, foot: exportFoot.element },
    peoples: { body: peoplesPanel.element, stretches: true },
    items: { body: itemsPanel.element, stretches: true },
    converter: { body: converterPanel.element, stretches: true },
    balance: { body: balancePanel.element, stretches: true },
  });
  const status = createStatusBar(
    shell,
    { width: deps.terrain.width, height: deps.terrain.height },
    trail.element,
    {
      undo: () => travel('undo'),
      redo: () => travel('redo'),
      openCheck: () => openStage('check'),
      zoom: (direction) => camera.zoomStep(direction),
      resize: () => resize.open(),
    },
  );
  const resize = createMapResize({
    words,
    model: deps.model,
    scope: deps.scope,
    history,
    rules: deps.groundRules,
    catalogue: deps.objects.catalogue,
    isHeadquarters: deps.playerChoices.isHeadquarters,
    scale: () => root.currentScale(),
    toast: (text) => toasts.show(text),
    camera,
    clear() {
      menus.closePopovers();
      armed.cancel();
    },
  });
  /** The map's rows read again, then the list, the summary and the tabs' marks from them alike. */
  const showProblems = (): void => {
    check.refresh();
    const rows = check.rows();
    rules.showProblems(rows);
    status.setSummary(problemSummary(rows, shell.problems, bcp47Tag()));
    tabs.update(panel, markOf);
    top.setConverterActive(panel === 'converter');
    exportFoot.show(rows);
  };
  const stopProblems = deps.problems.listen(showProblems);

  /** Set when the uncovered part of the view moved, which a symmetric move does without a camera move. */
  let viewMoved = true;
  const frame = createShellFrame(
    shell,
    { top: top.element, panel: panels.element, status: status.element },
    deps.canvas,
    {
      onView: (insets) => {
        camera.setViewInsets(insets);
        viewMoved = true;
      },
      // Folded for the session, the stage's tool still on the map; the keyboard in the panel goes to the tab.
      onFold(folded, keyboardInside) {
        tabs.setFolded(folded);
        if (folded) {
          flushPeoples();
          flushBalance();
        }
        if (folded && keyboardInside) focusOpenPanel();
      },
    },
    { read: readPanelWidth, store: storePanelWidth },
  );
  plane.append(frame.element);
  // Under the view's own controls, over the map.
  frame.view.prepend(placeMarker.element);
  const armed = createArmedMap({
    words: shell,
    view: frame.view,
    canvas: deps.canvas,
    nodeAt: deps.nodeAt,
    spaceGrabs: () => camera.spaceGrabs(),
    armed(next, keepPanel) {
      if (stage === 'players') mapLayers.placingStart(next !== null);
      frame.setArmed(next !== null, keepPanel);
      mouse.armed(next);
      terrain.armedChanged();
    },
    hint: (next) => mouse.armed(next),
  });
  camera.setEdgeHold(frame.dragging);

  const mapLayers = createMapLayers({
    renderer: deps.renderer,
    terrain: deps.terrain,
    elevation: deps.elevation,
    patternColours: deps.patternColours,
    world: deps.world,
    ownerColour: deps.ownerColour,
    scope: deps.scope,
    signposts: deps.signposts,
    words: shell,
    amounts: (range, visit) => objects.amounts(range, visit),
    bar: status.view,
    frame: frame.element,
    view: frame.view,
    seeThroughKey,
    onWheel: () => mouse.wheel(),
  });
  const { layers, bar: viewBar } = mapLayers;
  const stopMarkedLanes = deps.model.listen((change) => {
    mapLayers.lanesChanged(change);
    if (change.subMap === deps.scope.subMap && change.kind === 'nodes' && change.lane === 'roads')
      minimap.roadsChanged(change.box);
  });
  overlays.addOverLayers();
  /** The open stage's tool whose brush the wheel may size; null on a stage without one. */
  const brushStage = (): Pick<typeof terrain, 'brushed' | 'resizeBrush'> | null =>
    stage === 'terrain' ? terrain : stage === 'objects' ? objects : null;
  const brushed = (): boolean => brushStage()?.brushed() === true;
  mouse.followWheel({ brushed, sizes: () => viewBar.wheelSizes() });
  watchBrushWheel(
    {
      canvas: deps.canvas,
      sizes: () => viewBar.wheelSizes(),
      brushed,
      resize: (direction) => brushStage()?.resizeBrush(direction),
    },
    lifetime.signal,
  );
  const minimap = createEditorMinimap({
    words: shell,
    terrain: deps.terrain,
    cellColours: deps.cellColours,
    view: frame.view,
    size: readStoredSettings().editorMinimapSize,
    keepSize: (size) => void patchStoredSettings({ editorMinimapSize: size }),
    controls: status.minimap,
    frame: frame.element,
    filters: readStoredSettings().editorMinimapFilters,
    keepFilters: (filters) => void patchStoredSettings({ editorMinimapFilters: filters }),
    roads: deps.scope.terrain.lanes.roads,
    roles: deps.minimapRoles,
    keep: deps.minimapKeep,
    onJump: (worldX, worldY) => camera.centreOn(worldX, worldY),
  });
  frame.view.append(viewBar.legend, minimap.element);
  showMinimapWorld();
  const toasts = createToasts(frame.element);
  const hold = createEditorHold([frame.element, deps.canvas]);
  const pointerHeld = watchHeldPointer(window, lifetime.signal);

  const save = createSaveState({
    words: shell.save,
    control: top.save,
    frame: frame.element,
    saver: deps.saver,
    copyOf: deps.copyOf,
    toast: (text) => toasts.show(text),
    scale: () => root.currentScale(),
    toggle: (popover) => menus.toggle(popover),
    copyStamp: deps.copyStamp,
    onOpen: deps.onOpen,
    hold: (held) => hold.set(held),
    openLibrary: () => showLibrary(),
    exportFile: () => void openExport.asOpen((text) => toasts.show(text)),
    changes: (listener) => deps.model.listen(listener),
    // An autosave waits for a stroke, a drag, a held editor and typing to end.
    busy: () => pointerHeld() || hold.held || deps.saver.typing,
    clock: windowClock,
    autosaveOn: readStoredSettings().editorAutosave,
    keepAutosave: (on) => void patchStoredSettings({ editorAutosave: on }),
  });
  const versionsPanel = createVersionsPanel({
    words,
    versions: deps.versions,
    mapName: null,
    scale: () => root.currentScale(),
    trash: desktopMaps() !== null,
    hold: (held) => hold.set(held),
    reopen: (version) => deps.onRestored(deps.saver.mapId, version),
    openMap: (mapId) => save.leaveAfterAsking(() => deps.onOpen(mapId)),
    say: (text) => toasts.show(text),
    closed: () => top.versions.focus({ preventScroll: true }),
  });
  top.versions.addEventListener('click', () => {
    menus.closePopovers();
    versionsPanel.show();
  });
  const stopVersionsButton = followVersionsButton(
    top.versions,
    top.versionsLabel,
    words.versions,
    deps.versions,
    deps.saver,
  );
  // The way out asks first while the map holds changes no save stored; opening another map likewise.
  const leave = (): void => save.leaveAfterAsking(deps.onLeave);
  /** A field commits its typing when it loses the focus, so what reads the map next holds what it shows. */
  const commitTyping = (): void => {
    const typed = document.activeElement;
    if (typed instanceof HTMLInputElement || typed instanceof HTMLTextAreaElement) {
      typed.blur();
      typed.focus({ preventScroll: true });
    }
  };
  const play = createPlay({
    words,
    model: deps.model,
    saved: () => ({ stored: deps.saver.stored, failure: deps.saver.failure }),
    save,
    blocking: () => deps.problems.blocking(),
    sentence,
    open: (row, finding) => check.open(row, finding),
    openCheck: () => openStage('check'),
    stage: () => stage,
    subMap: deps.scope.subMap,
    scale: () => root.currentScale(),
    commitTyping,
    held: () => hold.held,
    async copyName() {
      const { title } = deps.model.meta;
      // The rule a save names a copy by, among the titles the game and the bin hold.
      const named = copyTitle(title, await deps.library.takenTitles()) ?? title;
      return shownMapText(localizedMapText(named, mapTextLanguage(currentLocale())) ?? deps.saver.mapId);
    },
    play: deps.onPlay,
  });
  top.play.addEventListener('click', () => play.start());
  const library = createLibrary({
    ...deps.library,
    words,
    scale: () => root.currentScale(),
    openMapId: () => deps.saver.mapId,
    copyStamp: deps.copyStamp,
    open: (mapId) => save.leaveAfterAsking(() => deps.onOpen(mapId)),
    openMapVersions: () => {
      library.close();
      versionsPanel.show();
    },
    exportOpenMap: (toast) => openExport.saved(toast),
    saveOpenMap: async () => !deps.saver.unsaved || (await deps.saver.save()).saved,
    reopen: (mapId) => deps.onRestored(mapId, null),
    play: (mapId) =>
      mapId === deps.saver.mapId ? play.start() : save.leaveAfterAsking(() => deps.onOpen(mapId, true)),
    playInPlace: (mapId) => save.leaveAfterAsking(() => deps.onPlay(playedInPlace(mapId))),
    // Another map takes this one's place only after the question a map with unsaved work asks.
    start: {
      newMap: () => deps.dialogs.newMap((request) => save.leaveAfterAsking(() => deps.onNew(request))),
      copyGameMap: () => deps.dialogs.gameMaps((mapId) => save.leaveAfterAsking(() => deps.onOpen(mapId))),
    },
    leave,
    closeLabel: words.library.close,
    closed: () => top.library.focus({ preventScroll: true }),
  });
  /** „Moje mapy” over the map, which stays open and keeps its history under it. */
  const showLibrary = (): void => {
    menus.closePopovers();
    library.show();
  };
  // The game's settings as the editor takes them: at once where the view can, else as it is built anew,
  // which the settings page's closing asks for.
  const settings = createEditorSettings(
    {
      uiScale: (scale) => root.setUiScale(scale),
      enhancements: applyWhenWarmed((next) => deps.renderer.setGraphicsEnhancements(next)),
      weather: applyWhenWarmed(
        (shown: boolean) => deps.renderer.setWeatherEnabled(shown),
        (shown) => shown,
      ),
      distantDetail: (full) => deps.renderer.setDetailMode(detailModeOf(full)),
      graphicsChanged: () => deps.onGraphics(),
      camera: (input) => camera.setInputSettings(input),
    },
    shell.menu.settingsNote,
  );
  const menus = createTopMenus({
    words,
    hud: root,
    top,
    frame: frame.element,
    save: save.popover,
    settings,
    rebuild: (landing) => deps.onSettings(landing),
    leave,
    holdMap: (held) => camera.setSuspended(held),
    keys: { clean: cleanKey, seeThrough: seeThroughKey },
    toast: (text, actions) => toasts.show(text, actions),
  });
  const scopeSwitch = createMapsMenu(frame.element, top.scope, {
    words,
    model: deps.model,
    shown: deps.scope.subMap,
    choose: (subMap) => showScope(subMap),
    actions: subMapActions,
  });
  menus.register(scopeSwitch.popover, top.scope);
  menus.register(viewBar.list, viewBar.more);
  menus.register(minimap.filters.list, minimap.filters.button);
  // „Plany komputera”: the plans of the seats the view bar picks, drawn on the Reguły stage.
  const planSeats = createRulePlans({
    words,
    model: deps.model,
    scope: deps.scope,
    ownerColour: deps.ownerColour,
    layer: overlays.rulePlanTasks,
    frame: frame.element,
    place: (control) => viewBar.addControl(control),
  });
  menus.register(planSeats.list, planSeats.control);
  // „Ruchy ze skryptu”: where the rules send groups, drawn on the Reguły stage.
  scriptMoves = createScriptMoves({
    words: words.shell.moves,
    model: deps.model,
    scope: deps.scope,
    layer: overlays.scriptMoves,
    place: (control) => viewBar.addControl(control),
  });
  scriptMoves.light(litRule);
  top.library.addEventListener('click', showLibrary);

  function openProblemStage(next: ProblemStage): void {
    if (isToolPanel(next)) switchPanel(next);
    else openStage(next);
  }

  function openStage(next: StageId): void {
    // The address first, while the page stands laid out: rewriting it makes the browser lay out what
    // changed since. A switch that fails names the stage left again, so a reload opens what stood.
    const left = stage;
    deps.onStage(next);
    try {
      switchPanel(next);
    } catch (error) {
      deps.onStage(left);
      throw error;
    }
  }

  function switchPanel(next: PanelId): void {
    const previous = panel;
    const nextStage: StageId = isToolPanel(next) ? stage : next;
    menus.closePopovers();
    // A stage's tool lets go of the map before a pick of the stage it leaves is cancelled.
    if (next !== 'objects') objects.left();
    // A pick waits for a click of the stage that armed it.
    if (next !== previous) armed.cancel();
    if (next !== previous && (nextStage === 'players' || stage === 'players'))
      mapLayers.enterPlayers(nextStage === 'players');
    if (next !== 'texts') texts.left();
    if (next !== 'rules') rules.left();
    if (next !== 'players') players.left();
    const entering = nextStage !== stage;
    if (!isToolPanel(next)) stage = next;
    panel = next;
    terrain.shown(nextStage === 'terrain');
    overlays.showFor(isToolPanel(next) ? 'terrain' : nextStage, flow);
    planSeats.setShown(nextStage === 'rules');
    scriptMoves?.setShown(nextStage === 'rules');
    frame.setStage(next, panels.stretches(next));
    panels.show(next);
    if (nextStage !== 'check') check.shown(false);
    showProblems();
    // Entering Sprawdzenie draws the rows just read, once.
    if (nextStage === 'check') check.shown(true);
    if (!isToolPanel(next)) trail.stageOpened(next);
    if (nextStage === 'objects') objects.opened();
    if (nextStage === 'rules' && entering) rules.opened();
    if (nextStage === 'players' && entering) players.opened();
    if (nextStage === 'texts' && entering) texts.opened();
    if (previous === 'peoples' && next !== 'peoples') flushPeoples();
    if (previous === 'items' && next !== 'items') flushItems();
    if (previous === 'balance' && next !== 'balance') flushBalance();
    keepKeyboard();
  }

  /** A control the stage switch hid, a link of the stage left or the trail's way back, gives the keyboard
   *  to the open stage's tab, so it never drops to the page; a jump then puts it where it leads. */
  function keepKeyboard(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.isConnected && active.closest('[hidden]') !== null)
      focusOpenPanel();
  }

  const landing = createLanding({
    shown: deps.scope.subMap,
    rules,
    players,
    texts,
    objects,
    menu: { open: () => menus.openMenu(), openSettings: () => menus.openSettings() },
    openStage: (next) => openStage(next),
    showScope,
    showPlace,
    cells,
    elevation: deps.elevation,
    camera,
  });
  const travel = createUndoTravel({
    words,
    history,
    model: deps.model,
    shown: deps.scope.subMap,
    stage: () => stage,
    openStage: (next) => openStage(next),
    holding: () => flowHolds(mapStage(), flow, () => deps.scope.script),
    trailBack: links.trailBack,
    showScope: (subMap, notice) => showScope(subMap, notice),
    subMapTitle: (subMap) => scopeSwitch.nameOf(subMap),
    onStage: (next) => deps.onStage(next),
    travelled(step) {
      if (step.stage === 'terrain') terrain.travelled();
      if (step.stage === 'objects') objects.travelled();
      if (step.stage === 'players') players.travelled(step.name);
      if (step.stage === 'rules') rules.travelled();
      if (step.stage === 'texts') texts.travelled(step.name);
    },
    toast: (text) => toasts.show(text),
  });

  const keys: ShellKeyActions = {
    openPopover: () =>
      (menus.menuOpen() ? LEFT_TO_ITS_DIALOG : undefined) ??
      menus.openPopover() ??
      // The library takes the keys; Esc closes its innermost dialog through that dialog alone.
      (library.shown || subMapActions.dialogOpen() ? LEFT_TO_ITS_DIALOG : undefined) ??
      rules.openPopover() ??
      players.openPopover() ??
      texts.openPopover(),
    armed: () => armed.current(),
    leaveField(field) {
      if (!keyboardToHolder(field) && !panels.focusFirst(panel)) focusOpenPanel();
    },
    escape(target) {
      // A text field and a dialog answer Esc themselves, and a popover of the page's own closes on it.
      const own =
        target instanceof HTMLElement && (isTypingTarget(target) || target.closest('dialog') !== null);
      if (own || hold.held || popoverShown()) return;
      if (!putToolDown()) menus.openMenu();
    },
    help: () => menus.toggleHelp(),
    save() {
      commitTyping();
      save.shortcut();
    },
    play: () => play.start(),
    travel,
    walk(direction) {
      // A problem shows in its panel.
      frame.setCollapsed(false);
      check.step(direction);
    },
    flatView: () => viewBar.toggle('flat'),
    grid: () => viewBar.toggle('grid'),
    seeThrough: () => viewBar.toggle(SEE_THROUGH_LAYER),
    frame: frameView,
    search: () => panels.focusSearch(panel),
    stage(index) {
      const next = STAGES[index];
      if (next !== undefined) openStage(next);
    },
    held: () => hold.held,
    cleanBinding,
    seeThroughBinding,
    mapKeys: watchMapKeys(window, deps.canvas, lifetime.signal),
    clean: () => cleanView.shown(),
    toggleClean: () => cleanView.toggle(),
  };
  /** Whether a popover the browser shows is open, which closes itself on Esc. */
  function popoverShown(): boolean {
    try {
      return document.querySelector(':popover-open') !== null;
    } catch {
      // A browser without popovers shows none.
      return false;
    }
  }
  /** The open stage's armed tool goes down for the pointer; false where the pointer was chosen already
   *  or the stage has no tools. */
  function putToolDown(): boolean {
    if (stage === 'terrain') return terrain.putDown();
    if (stage === 'objects') return objects.putDown();
    return false;
  }
  watchMapJumps(
    {
      canvas: deps.canvas,
      // The stages without a tool of their own, and Teren while its pointer is chosen.
      jumps: () =>
        (JUMPING_STAGES.has(stage) || (stage === 'terrain' && terrain.pointing())) &&
        keys.openPopover() === undefined,
      picking: () => armed.current() !== null,
      spaceGrabs: () => camera.spaceGrabs(),
      claims(x, y) {
        const node = stage === 'rules' ? deps.nodeAt(x, y) : null;
        return node !== null && rules.placeClicked(node.col, node.row);
      },
      thingAt: worldReads.thingAt,
      jump: (thing) => links.jumpTo(thing),
    },
    lifetime.signal,
  );
  // The clean view lets go of the map as leaving the stage would, and takes it up again as it ends.
  const cleanView = createCleanView(
    {
      canvas: deps.canvas,
      setClean: (clean) => frame.setClean(clean),
      holdTools(held) {
        terrain.shown(!held && stage === 'terrain');
        if (stage !== 'objects') return;
        if (held) objects.left();
        else objects.opened();
      },
      showAids: (shown) => deps.renderer.setViewAidsShown(shown),
    },
    lifetime.signal,
  );
  // A click of the pointer on Obiekty that selects shows the folded panel with what it selected.
  watchFoldedClick(
    {
      canvas: deps.canvas,
      nodeAt: deps.nodeAt,
      watching: () => stage === 'objects' && frame.collapsed() && !cleanView.shown(),
      selected: () => objects.framed() !== null,
      show: () => frame.setCollapsed(false),
    },
    lifetime.signal,
  );
  const typing = watchFieldTyping(window, lifetime.signal);
  // Typing a field has not committed is an edit no save holds yet.
  followFieldEdit(window, typing, (pending) => deps.saver.setTyping(pending), lifetime.signal);
  window.addEventListener('keydown', (event) => handleShellKey(event, keys, typing), {
    signal: lifetime.signal,
  });
  // The interface keeps the game HUD's scale for the window it is in.
  const rescale = (): void => {
    const view = displayViewOf(window.innerWidth, window.innerHeight);
    void root.setUiScale(uiScaleFor(view, readStoredSettings().uiScaleFactor));
  };
  window.addEventListener('resize', rescale, { signal: lifetime.signal });

  // The open map's name is „Nazwa mapy” of Teksty i pliki, in the map's required language.
  const { model } = deps;
  const showMapName = (meta: MetaDocument): void => top.setMapName(mapNameOf(meta) ?? deps.mapId);
  const unlistenName = model.listen((change) => {
    if (change.kind === 'document' && change.document === 'meta') showMapName(model.meta);
    const objects = change.kind === 'fish' || (change.kind === 'nodes' && OBJECT_LANES.has(change.lane));
    if (objects && change.subMap === deps.scope.subMap) mapLayers.objectsChanged(change.box);
  });
  showMapName(model.meta);
  openStage(deps.openingStage);
  // The keyboard starts in the open stage, never on the page, or where a view built anew lands.
  // A stage with no control yet, as Sprawdzenie while it lists nothing, gives it to its tab.
  if (deps.landing !== null) landing.land(deps.landing);
  else if (!panels.focusFirst(panel)) focusOpenPanel();
  /** The notice the view opens with: beside it „Cofnij” for the step that built the view, and the rules
   *  left to fill in, one click away. */
  const showNotice = (notice: ShellNotice): void => {
    const unfilled = deps.scope.script.folders.reduce(
      (sum, folder) => sum + folder.rules.filter(hasEmptyField).length,
      0,
    );
    const toFill = {
      label: formatMessage(words.players.unfilled.link, { count: unfilled }),
      run: () => links.showUnfilled(stage, () => undefined),
    };
    toasts.show(notice.text, [
      ...(notice.undo ? [{ label: shell.undo, run: () => travel('undo') }] : []),
      ...(unfilled > 0 ? [toFill] : []),
    ]);
  };

  let shownCamera: Camera | null = null;
  let shownScale: number | null = null;
  let shownUndo: StepInfo | null | undefined;
  let shownRedo: StepInfo | null | undefined;
  const stepName = (step: StepInfo | null): string | null =>
    step === null ? null : editorText(words, step.name);
  return {
    showPosition(position, beyond) {
      status.showPosition(position);
      const node = position === null || position === 'offMap' ? null : position;
      layers.hover(node);
      terrain.hover(node);
      objects.hover(node);
      const offMap = position === 'offMap' && beyond !== null;
      armed.hover(offMap ? beyond : node, offMap);
      const { hexes, hexNames } = deps.world();
      const hex = node === null ? null : hexAt(hexes, node.col, node.row);
      status.showHexLine(
        node === null || hex === null
          ? null
          : hexLineText(
              hex,
              node,
              hexNames,
              words,
              mapLayers.tintAt(node),
              roughnessExceptionAt(deps.scope.terrain, deps.groundRules, node.col, node.row),
            ),
      );
    },
    groundDrawn(box) {
      layers.changed('ground', box);
      overlays.groundDrawn();
    },
    groundSettled(box) {
      layers.changed('ground', box);
      if (layers.groundSettled(box)) viewBar.heightsMoved();
      minimap.redraw(box);
    },
    preview: () => minimap.preview(),
    held: () => (pointerHeld() ? 'pointer' : hold.held ? 'hold' : null),
    selected() {
      if (stage === 'rules') {
        const rule = rules.openedRule();
        return rule === null ? [] : [rule];
      }
      return stage === 'objects' ? objects.selectedUnits() : [];
    },
    worldStale: () => status.setWorldStale(true),
    worldShown() {
      status.setWorldStale(false);
      followWorld();
    },
    unitsShown: followWorld,
    shown() {
      if (deps.notice !== null) showNotice(deps.notice);
    },
    play: () => play.start(),
    showFix: () => void check.markFirstBlocking(),
    showRestored(name) {
      void versionsPanel.restoredNotice(name).then(({ text, actions }) => toasts.show(text, actions));
    },
    // The clean view shows the world whole, as the game's hidden interface does.
    seesThrough: () => viewBar.isOn(SEE_THROUGH_LAYER) && !cleanView.shown(),
    // The „Przebieg” window shows over Reguły and Gracze alone, and the clean view hides it.
    mapCovered: () =>
      (panel === 'rules' || panel === 'players') && !cleanView.shown() && rules.flowCoversMap(),
    afterFrame() {
      tips.refresh();
      deps.signposts.frame(!cleanView.shown());
      const view = camera.camera();
      if (view !== shownCamera || viewMoved) {
        shownCamera = view;
        viewMoved = false;
        const scale = view.scale ?? 1;
        const shown = camera.uncoveredView();
        layers.frame(shown, scale);
        overlays.frame(shown, scale);
        deps.units.frame(shown, scale);
        minimap.showView(shown);
        if (scale !== shownScale) {
          shownScale = scale;
          status.setZoom(scale);
          viewBar.setZoom(scale);
        }
      }
      overlays.everyFrame(camera.uncoveredView());
      if (history.nextUndo !== shownUndo || history.nextRedo !== shownRedo) {
        shownUndo = history.nextUndo;
        shownRedo = history.nextRedo;
        status.setHistory(stepName(shownUndo), stepName(shownRedo));
        // Every change of the map is a step, so the rows are read again after one.
        showProblems();
      }
    },
    dispose() {
      resize.close();
      lifetime.abort();
      unlistenName();
      camera.setEdgeHold(null);
      play.dispose();
      versionsPanel.close();
      stopVersionsButton();
      save.dispose();
      library.dispose();
      menus.dispose();
      scopeSwitch.dispose();
      stopProblems();
      terrain.dispose();
      stopMarkedLanes();
      planSeats.dispose();
      scriptMoves?.dispose();
      rules.dispose();
      texts.dispose();
      objects.dispose();
      sounds.dispose();
      filmPreview.dispose();
      players.dispose();
      peoplesPanel.dispose();
      itemsPanel.dispose();
      converterPanel.dispose();
      balancePanel.dispose();
      armed.dispose();
      // Last of what draws on the map: a stage or an armed tool ending a stroke draws its outline.
      overlays.dispose();
      minimap.dispose();
      viewBar.dispose();
      layers.dispose();
      status.dispose();
      toasts.dispose();
      frame.dispose();
      tips.dispose();
      chip.destroy();
      // The canvas outlives the editor: the entry after a handover takes it, so a hold lets it go.
      hold.set(false);
    },
  };
}
