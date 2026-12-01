import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import type { MetaDocument, RuleId, SubMapId } from '@open-northland/data/map-format';
import { type CheckId, type Finding, type ProblemRow, scopeToShow } from '@open-northland/editor/check';
import type { History, StepInfo } from '@open-northland/editor/history';
import type { CopyStamp } from '@open-northland/editor/io';
import {
  type MapModel,
  type MapScopeModel,
  type NodeBox,
  STAGES,
  type StageId,
} from '@open-northland/editor/model';
import { START_SURROUNDINGS_HEXES } from '@open-northland/editor/players';
import { hasEmptyField } from '@open-northland/editor/rules';
import { type GroundRules, NO_TINT, roughnessExceptionAt } from '@open-northland/editor/terrain';
import type { RgbaImage } from '@open-northland/formats/image';
import type {
  Camera,
  CellBox,
  ElevationField,
  EntityBounds,
  SceneTerrain,
  Viewport,
  WorldRenderer,
} from '@open-northland/render';
import { entityById, type NodeFactsAnswer, type WorldSnapshot } from '@open-northland/sim';
import { workerEnvelopes } from '../../../content/transfer/index.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { isBuilding } from '../../../game/snapshot/index.js';
import type { GoodIconPainter } from '../../../hud/dom/good-art.js';
import { attachTipLayer } from '../../../hud/dom/parts/tip-layer.js';
import type { HudDomRoot } from '../../../hud/dom/root.js';
import { isTypingTarget } from '../../../hud/hotkeys.js';
import { keyDisplayLabel } from '../../../hud/keybindings.js';
import { displayViewOf, uiScaleFor } from '../../../hud/ui-scale.js';
import { type EditorMessages, editorText } from '../../../i18n/editor/index.js';
import { bcp47Tag, currentLocale, formatMessage, mapTextLanguage, messages } from '../../../i18n/index.js';
import type { CameraController } from '../../../view/camera/index.js';
import type { EditorReturn } from '../../../view/editor-address.js';
import { detailModeOf } from '../../../view/graphics/enhancements.js';
import { applyWhenWarmed } from '../../../view/graphics/shader-warmup.js';
import { nodeBounds, type Tile } from '../../../view/picking.js';
import { patchStoredSettings, readStoredSettings } from '../../../view/settings/store.js';
import { createTooltip } from '../../../view/tooltip.js';
import { OPENING_STAGE } from '../address.js';
import { createBrushOutline } from '../brush/outline.js';
import { vertexOfNode } from '../brush/path.js';
import { createExportFoot } from '../check/export-foot.js';
import { placeOf } from '../check/place.js';
import type { MapProblems } from '../check/problems.js';
import { editorSeats, rowSentence } from '../check/sentence.js';
import { createCheckStage } from '../check/stage.js';
import type { NewMapRequest } from '../first-screen/request.js';
import type { StartDialogs } from '../first-screen/start.js';
import { fillHelp } from '../help/help.js';
import {
  GROUND_WASH_PARTNER,
  HAND_FIXED_ROWS,
  HELD_SIGNPOST_ROWS,
  LEGEND_ROWS,
  type LegendSign,
  RINGED_WALK_ROWS,
  type ViewLayerId,
} from '../layers/catalogue.js';
import type { GridCell } from '../layers/cells.js';
import type { FlatColours } from '../layers/flat.js';
import { hexAt } from '../layers/hexes.js';
import { createViewLayers, flatColoursOf } from '../layers/index.js';
import { countFixedByHand } from '../layers/picks.js';
import { type NodeRange, visibleNodes } from '../layers/range.js';
import type { WorldStart } from '../layers/surroundings.js';
import { countRingedHexes } from '../layers/walk.js';
import { createLibrary, type LibraryDeps } from '../library/view.js';
import { createOpenMapExport } from '../map-file/export.js';
import type { WorldBox } from '../marks/hexagon.js';
import { createMarksLayer, type MarksLayer } from '../marks/layer.js';
import { createStartMarks } from '../marks/starts.js';
import { createEditorMenu } from '../menu/menu.js';
import { createEditorSettings } from '../menu/settings.js';
import { createPlay } from '../play/flow.js';
import { windowClock } from '../save/autosave.js';
import { copyTitle } from '../save/copy-name.js';
import type { CopyOf } from '../save/open.js';
import type { MapSaver } from '../save/saver.js';
import { createObjectGhost } from '../stages/objects/ghost.js';
import { createObjectMarks } from '../stages/objects/marks.js';
import { createRingSizes } from '../stages/objects/ring-sizes.js';
import type { ObjectClipboard } from '../stages/objects/select/clipboard.js';
import type { Thing } from '../stages/objects/select/hit.js';
import { createObjectsStage, type ObjectsContent } from '../stages/objects/stage.js';
import type { PlayerChoices } from '../stages/players/choices.js';
import { createPlayersStage } from '../stages/players/stage.js';
import type { ContentChoices, MapChoice } from '../stages/rules/addons/choices.js';
import type { ContentNames } from '../stages/rules/content-names.js';
import type { RulesMap } from '../stages/rules/map-marks.js';
import { createRulesStage } from '../stages/rules/stage.js';
import { createCellOutline } from '../stages/terrain/cell-outline.js';
import type { GroundPlay } from '../stages/terrain/ground-play.js';
import type { RegionClipboard } from '../stages/terrain/region/clipboard.js';
import { createRegionOverlay } from '../stages/terrain/region/region-overlay.js';
import { openResizeDialog } from '../stages/terrain/resize-dialog.js';
import { createRoadMarks, laysRoad } from '../stages/terrain/road-marks.js';
import { createTerrainStage } from '../stages/terrain/stage.js';
import { createWeatherOutline } from '../stages/terrain/weather-outline.js';
import { createTextsStage } from '../stages/texts/stage.js';
import { createSubMapActions } from '../sub-maps/actions.js';
import { createSubMapList } from '../sub-maps/list.js';
import { createScopeSwitch } from '../sub-maps/switch.js';
import type { Clothing } from '../units/clothing.js';
import { createUploadConverter } from '../uploads/convert.js';
import { ACTUAL_SIZE } from '../view/camera.js';
import type { GroundArt } from '../view/ground-art.js';
import type { GroundSwatch } from '../view/ground-swatches.js';
import type { HexNames } from '../view/hex-names.js';
import type { HeldSignpost, SignpostAids, SignpostSpot } from '../view/signposts.js';
import type { UnitPreview } from '../view/unit-preview.js';
import { createWorldUnits } from '../view/world-units.js';
import { createArmedMap } from './armed.js';
import { watchBrushWheel } from './brush-wheel.js';
import { createCleanView } from './clean-view.js';
import { followFieldEdit } from './field-edit.js';
import { createShellFrame } from './frame.js';
import { createGameSoundPlayer } from './game-sound.js';
import { watchHeldPointer } from './held-pointer.js';
import { type CellTint, hexLineText } from './hex-line.js';
import { createEditorHold } from './hold.js';
import {
  CLEAN_VIEW_BINDING,
  handleShellKey,
  SEE_THROUGH_BINDING,
  type ShellKeyActions,
  watchFieldTyping,
  watchMapKeys,
} from './keys.js';
import { watchMapJumps } from './map-jump.js';
import { mapNameOf, shownMapText } from './map-text.js';
import { problemSummary, type StageMark, stageMark } from './marks.js';
import { createEditorMinimap } from './minimap.js';
import type { ToolMouse } from './mouse-line.js';
import { watchFoldedClick } from './panel-fold.js';
import { readPanelWidth, storePanelWidth } from './panel-width.js';
import { createStagePanels } from './panels.js';
import { createPlaceMarker } from './place-marker.js';
import { createPopover, type Popover } from './popover.js';
import type { CursorPosition } from './position.js';
import { createSaveState } from './save-state.js';
import { createPlaceShower, type MapPlace, placeAround } from './show-on-map.js';
import { createStageTabs } from './stage-tabs.js';
import { createStatusBar } from './status-bar.js';
import { createToasts } from './toast.js';
import { createTopBar } from './top-bar.js';
import { createTrail, type TrailEntry } from './trail.js';
import { createViewBar } from './view-bar/bar.js';
import './shell.css';

/** The key a held Space is, as the camera reads it. */
const SPACE_CODE = 'Space';

export type { CursorPosition } from './position.js';

/** A map the editor opens from the game is past every stage's first steps. */
const STARTED: ReadonlySet<StageId> = new Set(STAGES);
/** The checks whose fix is a seat's start: the seat's row opens on it. */
const AT_START: ReadonlySet<CheckId> = new Set<CheckId>([
  'playable.personSeatWithoutUnit',
  'players.computerWithoutUnit',
  'players.noHeadquarters',
  'players.unreachableStart',
]);
/** The node lanes the layers of the map's objects draw, beside the shoals. */
const OBJECT_LANES: ReadonlySet<string> = new Set(['objectType', 'objectLevel']);
/** The room a fitted mark keeps round it, as a share of its size. An editor design value. */
const FIT_MARGIN = 1.2;
/** The rings the Gracze stage draws round its starts, which the legend explains while it is open. */
const START_RINGS: readonly LegendSign[] = ['startRing'];
/** And while a start is being placed, its ghost's ring and the gap round the other starts. */
const PLACING_RINGS: readonly LegendSign[] = ['startRing', 'ghostRing', 'gapRing'];
/** What the shell's keys close of a modal dialog that closes itself on Esc: nothing. */
const LEFT_TO_ITS_DIALOG = { close: () => undefined };
/** The layer the Gracze stage switches on, „Okolice startów”. */
const STARTS_LAYER: ViewLayerId = 'starts';
/** The layer of the game's see-through view, which its key switches. */
const SEE_THROUGH_LAYER: ViewLayerId = 'seeThrough';
/** The layer that marks the map's chests on the minimap, „Skrzynie”. */
const CHESTS_LAYER: ViewLayerId = 'chests';
/** The layer of the game's signpost overlay, „Drogowskazy”. */
const SIGNPOSTS_LAYER: ViewLayerId = 'signposts';
/** The stages without a tool of their own, whose click on an object or a unit opens Obiekty with it. */
const JUMPING_STAGES: ReadonlySet<StageId> = new Set<StageId>(['players', 'rules', 'texts', 'check']);

/** What a view built anew says as its shell opens, and whether „Cofnij” beside it takes back the step
 *  that built it. */
export interface ShellNotice {
  readonly text: string;
  readonly undo: boolean;
}

/** Where a view built anew on another scope takes the author as its shell opens: a rule, or the fix of
 *  a finding of that scope, in the stage open. */
export type ShellLanding =
  | { readonly kind: 'rule'; readonly rule: RuleId }
  | { readonly kind: 'fix'; readonly finding: Finding }
  /** „Pokaż na mapie” of a place on the map shown anew. */
  | { readonly kind: 'place'; readonly place: MapPlace }
  | { readonly kind: 'menu' | 'settings' };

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
  /** The game's vertex colour table „Barwa” paints from, null when the content has none. */
  readonly tintTable: Promise<readonly number[] | null>;
  readonly camera: CameraController;
  readonly history: History;
  /** The map's documents open for editing. */
  readonly model: MapModel;
  /** The main map or the sub-map the view draws, which every stage edits. */
  readonly scope: MapScopeModel;
  /** What a rule's sentence names from the content and the game's catalogues. */
  readonly ruleContent: ContentNames;
  /** What the add-on forms offer from the content. */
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
  /** The objects copied in Obiekty, which another map pastes too. */
  readonly objectClipboard: ObjectClipboard;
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
  /** The world entity of a building, settler, vehicle or signpost drawn front-most under a client point,
   *  `leastPx` px or more on the screen; null for none. */
  readonly unitEntityAt: (clientX: number, clientY: number, leastPx?: number) => number | null;
  /** The world box of the landscape object drawn on a node of the half-cell lattice; undefined for none. */
  readonly objectBounds: (node: number) => EntityBounds | undefined;
  /** The saves of the open map. */
  readonly saver: MapSaver;
  /** What the open map is a copy of, for the copy notice. */
  readonly copyOf: CopyOf;
  /** A new identity for the map saved as a new one; null where the build cannot make one. */
  readonly copyStamp: () => CopyStamp | null;
  /** What „Moje mapy” reads and writes through. */
  readonly library: Pick<
    LibraryDeps,
    'store' | 'gameMapName' | 'worker' | 'kept' | 'revision' | 'now' | 'takenTitles'
  >;
  /** What the shell says as it opens, as a toast: why the view was built anew; null for nothing. */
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
}

/** The editor world and its facts of every node, which the hex layers and the hex line read. */
export interface ShellWorld {
  readonly snapshot: WorldSnapshot;
  readonly hexes: NodeFactsAnswer;
  /** Each node's open `HEX_EDGE` bits: the ground lattice the world's walks step along. */
  readonly groundEdges: Uint8Array;
  readonly hexNames: HexNames;
  /** The starts of the players in the match, which „Okolice startów” rings. */
  readonly starts: readonly WorldStart[];
}

/** The frame around the map view: stages, panels, bars, layers, minimap, help and the keys. */
export interface EditorShell {
  /** The cursor's position; past the map's edge, `beyond` is the node it would be on. */
  showPosition(position: CursorPosition, beyond: Tile | null): void;
  /** The ground's lanes changed and are drawn: the layers over the ground follow. */
  groundDrawn(): void;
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
  /** „Zagraj” on the open map. */
  play(): void;
  /** Opens Sprawdzenie with its first row that blocks play marked, the keyboard on the row's fix. */
  showFix(): void;
  /** The shown terrain as the game's lists show a map without a picture of its own; null once the
   *  shell is gone. */
  preview(): Promise<RgbaImage | null>;
  dispose(): void;
}

export function mountEditorShell(deps: EditorShellDeps): EditorShell {
  const { root, words, camera, history } = deps;
  const shell = words.shell;
  const lifetime = new AbortController();
  const plane = root.element;
  plane.classList.add('editor');
  const chip = createTooltip();
  const tips = attachTipLayer(plane, chip);
  const stageName = (stage: StageId): string => words[stage].name;
  /** The key of the clean view, as the player bound the game's own key that hides its interface. */
  const cleanBinding = readStoredSettings().keyBindings.hudToggle ?? CLEAN_VIEW_BINDING;
  const cleanKey = keyDisplayLabel(cleanBinding);
  /** The key of the see-through view, as the player bound the game's own. */
  const seeThroughBinding = readStoredSettings().keyBindings.revealToggle ?? SEE_THROUGH_BINDING;
  const seeThroughKey = keyDisplayLabel(seeThroughBinding);

  // The opening stage is entered from the editor's first, as a switch to it would be.
  let stage: StageId = OPENING_STAGE;

  // The open stage's tab pressed again folds its panel away; pressed while folded, it shows the panel.
  const tabs = createStageTabs(words, (next) => {
    if (next === stage && !frame.collapsed()) frame.setCollapsed(true);
    else openStage(next);
  });
  const top = createTopBar(shell, tabs.element, (name) => texts.renameMap(name));
  // Closed, the trail hands the keyboard to the first control of the stage open now, else its tab. The
  // trail never shows on its origin, Sprawdzenie.
  const trail = createTrail(
    shell,
    stageName,
    (next) => openStage(next),
    () => {
      if (!panels.focusFirst(stage)) tabs.focusSelected();
    },
  );
  const cells = {
    width: deps.terrain.width,
    height: deps.terrain.height,
    liftAt: (col: number, row: number) => deps.elevation.liftAt(col, row),
  };
  const seats = editorSeats(deps.model);
  const sentence = (row: ProblemRow): string => rowSentence(words, row, seats);
  // The ring at a place the view moved to, from „Pokaż na mapie” or a step of Sprawdzenie.
  const placeMarker = createPlaceMarker(camera);
  const showPlace = createPlaceShower({
    giveMap: () => frame.giveMap(),
    worldBox: (box) => worldBoxOf(box),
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
    openStage: (next) => openStage(next),
    show: (finding) => showFix(finding),
    showProblems: () => showProblems(),
  });
  // The rules' places and group members, over every sprite, shown on the Reguły stage alone.
  const marks = createMarksLayer(cells, deps.elevation);
  deps.renderer.addViewMarks(marks.container);
  // The places a computer plan names, shown on the Gracze stage while its plan is open.
  const planMarks = createMarksLayer(cells, deps.elevation);
  deps.renderer.addViewMarks(planMarks.container);
  /** The map a stage draws places on and picks them from, over its own layer of marks. */
  const mapOver = (layer: MarksLayer): RulesMap => ({
    show: (shown) => layer.show(shown),
    preview: (mark) => layer.preview(mark),
    reveal: (hx, hy) => revealNode(hx, hy),
    fit: (box) => fitNodes(box),
    keepView() {
      const held = camera.camera();
      return () => camera.jumpTo(held);
    },
    showPlace,
    shows(box) {
      const shown = worldBoxOf(box);
      const view = camera.uncoveredView();
      return (
        shown.maxX >= view.minX &&
        shown.minX <= view.maxX &&
        shown.maxY >= view.minY &&
        shown.minY <= view.maxY
      );
    },
    arm: (pick) => armed.arm(pick),
    cancel: () => armed.cancel(),
    release: () => armed.release(),
    objectAt: deps.objectAt,
    ownerColour: deps.ownerColour,
  });
  /** What the left button does for the armed map and for the open stage's tool, the armed map's first. */
  let armedMouse: string | null = null;
  let toolMouse: ToolMouse | null = null;
  /** Whether a held Space grabs the map, so the left button moves the view whatever the tool. */
  let grabbing = false;
  /** The wheel's hint follows the tool; it waits for the stages and the view bar, made after this. */
  let showWheel = (): void => {};
  const showMouse = (): void => {
    showWheel();
    status.setMouse(
      grabbing ? shell.mouse.moves : (armedMouse ?? toolMouse?.left ?? null),
      // While the map is armed, the right button and Esc cancel it.
      grabbing
        ? []
        : armedMouse !== null
          ? [
              {
                inputs: [{ mouse: 'right' }, { joint: '/' }, { key: shell.mouse.escape }],
                does: shell.mouse.cancels,
              },
            ]
          : toolMouse === null
            ? []
            : [
                ...(toolMouse.right === undefined
                  ? []
                  : [{ inputs: [{ mouse: 'right' } as const], does: toolMouse.right }]),
                ...toolMouse.keys,
              ],
    );
  };
  // The camera decides whether a held Space grabs; the mouse line follows once it has.
  const followSpace = (event: Event): void => {
    if (event instanceof KeyboardEvent && event.code !== SPACE_CODE) return;
    queueMicrotask(() => {
      const next = camera.spaceGrabs();
      if (next === grabbing) return;
      grabbing = next;
      showMouse();
    });
  };
  for (const type of ['keydown', 'keyup', 'blur'] as const)
    window.addEventListener(type, followSpace, { signal: lifetime.signal });
  // The brush's outline, over every sprite.
  const brushOutline = createBrushOutline(cells);
  deps.renderer.addViewMarks(brushOutline.container);
  const weatherOutline = createWeatherOutline(cells);
  deps.renderer.addViewMarks(weatherOutline.container);
  const cellOutline = createCellOutline(cells);
  deps.renderer.addViewMarks(cellOutline.container);
  const roadMarks = createRoadMarks(cells, deps.elevation, deps.model, deps.scope, () => deps.world().hexes);
  deps.renderer.addViewMarks(roadMarks.container);
  const regionOverlay = createRegionOverlay(cells);
  deps.renderer.addViewMarks(regionOverlay.container);
  const terrain = createTerrainStage({
    words,
    model: deps.model,
    scope: deps.scope,
    history,
    rules: deps.groundRules,
    swatches: deps.groundSwatches,
    plays: deps.groundPlays,
    tintTable: deps.tintTable,
    groundArt: deps.groundArt,
    busy: () => keys.openPopover() !== undefined,
    say: (text) => toasts.show(text),
    isHeadquarters: deps.playerChoices.isHeadquarters,
    clipboard: deps.regionClipboard,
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
      weather: (view) => weatherOutline.show(view),
      roads: (shown) => roadMarks.setShown(shown),
      roadBlocker(node) {
        const { hexes, hexNames } = deps.world();
        if (laysRoad(hexes.facts[node.row * hexes.width + node.col] ?? 0)) return null;
        const taker = hexAt(hexes, node.col, node.row)?.taker ?? null;
        return taker === null ? 'other' : hexNames.kind(taker);
      },
      setMouse(mouse) {
        toolMouse = mouse;
        showMouse();
      },
      tool: (name) => status.setArmed(name),
      arm: (pick) => armed.arm(pick),
      materialAt: (node) => deps.world().hexNames.material(node.col, node.row),
      reveal(box) {
        if (!meetsView(box)) fitNodes(box);
      },
      showPlace,
      cellAt: deps.cellAt,
      cells: (view) => cellOutline.show(view),
      region: (view) => regionOverlay.show(view),
    },
  });
  // The players' starts and the ghost of the one being placed, shown on the Gracze stage alone.
  const startMarks = createStartMarks(
    (hx, hy) => marks.worldOf(hx, hy),
    () => coveringWorld(),
  );
  deps.renderer.addViewMarks(startMarks.container);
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
    showUnfilled: () => showUnfilled('rules', () => undefined),
    keyboardBack: () => panels.focusFirst(stage),
  });
  const subMapList = createSubMapList({
    words,
    model: deps.model,
    shown: deps.scope.subMap,
    open: (subMap) => showScope(subMap),
    actions: subMapActions,
  });
  // One player of the game's sounds for every stage, so one sound plays at a time.
  const soundClips = new Map(deps.ruleChoices.sounds.map((sound) => [sound.id, sound.clips]));
  const sounds = createGameSoundPlayer((id) => soundClips.get(id) ?? []);
  const rules = createRulesStage({
    words,
    model: deps.model,
    scope: deps.scope,
    history,
    content: deps.ruleContent,
    choices: deps.ruleChoices,
    equipment: { choices: deps.playerChoices, goodIcons: deps.goodIcons },
    grounds: deps.objects.grounds,
    clothing: deps.clothing,
    maps: deps.ruleMaps,
    frame: () => frame.element,
    toast: (text, actions) => toasts.show(text, actions),
    undo: () => travel('undo'),
    openStage: (next) => openStage(next),
    openPage(page, trail, back) {
      openStage('texts');
      texts.openPage(deps.scope.subMap, page);
      trailBack('rules', trail, back);
    },
    openPlan(use, back) {
      openStage('players');
      players.openPlan(use.seat, use.path);
      trailBack('rules', words.players.plan.trail, back);
    },
    openText(text, trail, back) {
      openStage('texts');
      texts.openText(deps.scope.subMap, text);
      trailBack('rules', trail, back);
    },
    scale: () => root.currentScale(),
    sounds,
    subMaps: subMapList.element,
    trail: (label, back) => trail.show(label, 'rules', { steps: [], back }),
    map: mapOver(marks),
  });
  // The chosen kind under the pointer on the Obiekty stage, over every sprite and layer, and the eraser's
  // marks and the ring of a found object.
  const ghost = createObjectGhost(deps.elevation);
  const objectMarks = createObjectMarks(
    deps.elevation,
    nodeBounds(deps.terrain),
    createRingSizes({
      world: () => deps.world(),
      renderer: deps.renderer,
      objectBounds: deps.objectBounds,
      nodeWidth: () => nodeBounds(deps.terrain).width,
    }),
  );
  const worldUnits = createWorldUnits(() => deps.scope.script.units);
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
    openSeat(seat) {
      openStage('players');
      players.openSeat(seat);
      trailBack('objects', words.objects.hidden.open, () => undefined);
    },
    placeStart(seat) {
      openStage('players');
      players.placeStart(seat);
      trailBack('objects', words.objects.options.placeStart, () => undefined);
    },
    openPlayers() {
      openStage('players');
      trailBack('objects', words.objects.options.openPlayers, () => undefined);
    },
    openGroup(id) {
      openStage('rules');
      rules.openGroup(id);
      trailBack('objects', words.objects.select.linkTrail, () => objects.returned());
    },
    openRule(id) {
      openStage('rules');
      rules.select(id);
      trailBack('objects', words.objects.select.linkTrail, () => objects.returned());
    },
    openText(text) {
      openStage('texts');
      texts.openText(deps.scope.subMap, text);
      trailBack('objects', words.objects.select.linkTrail, () => objects.returned());
    },
    clipboard: deps.objectClipboard,
    map: {
      canvas: deps.canvas,
      spaceGrabs: () => camera.spaceGrabs(),
      armed: () => armed.current() !== null,
      outline: (at, shape, refused) => brushOutline.show(at, shape, refused),
      marks: objectMarks,
      centreOn(hx, hy) {
        const at = marks.worldOf(hx, hy);
        camera.centreOn(at.x, at.y);
      },
      showPlace,
      scale: () => root.currentScale(),
      nodeAt: deps.nodeAt,
      worldAt: deps.worldAt,
      lift: deps.elevation,
      arm: (pick) => armed.arm(pick),
      release: () => armed.release(),
      setMouse(mouse) {
        toolMouse = mouse;
        showMouse();
      },
      tool: (name) => status.setArmed(name),
      reveal(box) {
        if (!meetsView(box)) fitNodes(box);
      },
      shownNodes: () =>
        visibleNodes(camera.uncoveredView(), deps.elevation.maxLift, nodeBounds(deps.terrain)),
      ghost: (view) => ghost.show(view),
      signposts: {
        hold: (held) => holdSignpost(held),
        listen: (listener) => deps.signposts.listen(listener),
      },
      buildingAt(hx, hy) {
        const { hexes, snapshot, hexNames } = deps.world();
        const taker = hexAt(hexes, hx, hy)?.taker;
        const thing = taker?.kind === 'entity' ? entityById(snapshot, taker.id) : undefined;
        if (taker == null || thing === undefined || !isBuilding(thing)) return null;
        return hexNames.thing(taker)?.name ?? null;
      },
      buildingOn(node) {
        const { hexes, snapshot } = deps.world();
        const hex = hexAt(hexes, node % hexes.width, Math.floor(node / hexes.width));
        if (hex?.take !== 'blocks' || hex.taker?.kind !== 'entity') return null;
        const unit = worldUnits.unitOf(snapshot, hex.taker.id);
        return unit?.kind === 'building' ? unit.id : null;
      },
      units: deps.units,
      world: () => deps.world(),
      unitAt(clientX, clientY) {
        const entity = deps.unitEntityAt(clientX, clientY);
        return entity === null ? null : (worldUnits.unitOf(deps.world().snapshot, entity)?.id ?? null);
      },
      unitOfEntity: (id) => worldUnits.unitOf(deps.world().snapshot, id)?.id ?? null,
      objectAt: deps.objectAt,
      walkable(hx, hy) {
        const state = hexAt(deps.world().hexes, hx, hy)?.state;
        return state === 'build' || state === 'walk';
      },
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
    openRule(rule, from) {
      openStage('rules');
      rules.select(rule, from.line);
      trailBack('texts', from.trail, () => texts.returned());
    },
    openRuleIn: (subMap, rule) => showScope(subMap, null, { kind: 'rule', rule }),
    showNodes(subMap, nodes) {
      const place = placeAround(nodes);
      if (place === null) return;
      if (subMap === deps.scope.subMap) showPlace(place);
      else showScope(subMap, null, { kind: 'place', place });
    },
    arm: (pick) => armed.arm(pick),
    release: () => armed.release(),
    openInRules(thing, label) {
      openStage('rules');
      if (thing.kind === 'group') rules.openGroup(thing.group);
      else if (thing.kind === 'addon') rules.openAddon(thing.addon);
      else rules.openRecipe(thing.recipe);
      trailBack('texts', label, () => texts.returned());
    },
    openPlayer(seat, label) {
      openStage('players');
      players.openSeat(seat);
      trailBack('texts', label, () => texts.returned());
    },
    toast: (text, action) => toasts.show(text, action),
    uploads: createUploadConverter(),
    envelopes: workerEnvelopes(),
    sounds,
  });
  /** The world box the nodes of `box` stand in. */
  function worldBoxOf(box: NodeRange): Viewport {
    const corners = [
      marks.worldOf(box.x0, box.y0),
      marks.worldOf(box.x1, box.y0),
      marks.worldOf(box.x0, box.y1),
      marks.worldOf(box.x1, box.y1),
    ];
    const xs = corners.map((at) => at.x);
    const ys = corners.map((at) => at.y);
    return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  }
  /** The world boxes of what lies over the map's top: the armed banner and the legend. */
  function coveringWorld(): WorldBox[] {
    const area = frame.view.getBoundingClientRect();
    const view = camera.uncoveredView();
    if (area.width === 0 || area.height === 0) return [];
    const sx = (view.maxX - view.minX) / area.width;
    const sy = (view.maxY - view.minY) / area.height;
    return [...frame.view.querySelectorAll<HTMLElement>('.editor-armed, .editor-legend')]
      .map((cover) => cover.getBoundingClientRect())
      .filter((box) => box.width > 0 && box.height > 0)
      .map((box) => ({
        minX: view.minX + (box.left - area.left) * sx,
        maxX: view.minX + (box.right - area.left) * sx,
        minY: view.minY + (box.top - area.top) * sy,
        maxY: view.minY + (box.bottom - area.top) * sy,
      }));
  }
  /** The world's starts on the minimap. */
  function showMinimapStarts(): void {
    minimap.showStarts(
      deps.world().starts.map((start) => ({
        ...marks.worldOf(start.hx, start.hy),
        seat: start.seat,
        colour: start.colour,
      })),
    );
  }
  /** The world's chests on the minimap while „Skrzynie” is on. */
  function showMinimapChests(): void {
    minimap.showChests(viewBar.isOn(CHESTS_LAYER) ? deps.world().snapshot : null);
  }
  /** What reads the world's entities and starts follows the world drawn. */
  function followWorld(): void {
    layers.changed('world');
    armed.refresh();
    showMinimapStarts();
    players.worldShown();
  }
  /** Centre the view on node `(hx, hy)` unless it shows already. */
  function revealNode(hx: number, hy: number): void {
    const at = marks.worldOf(hx, hy);
    const view = camera.uncoveredView();
    const inside = at.x >= view.minX && at.x <= view.maxX && at.y >= view.minY && at.y <= view.maxY;
    if (!inside) camera.centreOn(at.x, at.y);
  }
  /** Whether any of the nodes of `box` show in the view. */
  function meetsView(box: NodeRange): boolean {
    const shown = worldBoxOf(box);
    const view = camera.uncoveredView();
    return (
      shown.minX <= view.maxX && shown.maxX >= view.minX && shown.minY <= view.maxY && shown.maxY >= view.minY
    );
  }
  /** Bring the nodes of `box` wholly into view, zooming out as far as the view's range allows when they
   *  do not fit, and centred on them when they did not show whole. */
  function fitNodes(box: NodeRange): void {
    const shown = worldBoxOf(box);
    const view = camera.uncoveredView();
    const inside =
      shown.minX >= view.minX &&
      shown.maxX <= view.maxX &&
      shown.minY >= view.minY &&
      shown.maxY <= view.maxY;
    if (inside) return;
    const room = roomFor(shown, view);
    const scale = camera.camera().scale ?? 1;
    if (room < 1) camera.zoomTo(scale * room);
    camera.centreOn((shown.minX + shown.maxX) / 2, (shown.minY + shown.maxY) / 2);
  }
  /** How many times the world box `shown` with its margin fits into `view` across and down, the lesser. */
  function roomFor(shown: Viewport, view: Viewport): number {
    return Math.min(
      (view.maxX - view.minX) / Math.max(1, (shown.maxX - shown.minX) * FIT_MARGIN),
      (view.maxY - view.minY) / Math.max(1, (shown.maxY - shown.minY) * FIT_MARGIN),
    );
  }
  /** F: the open stage's selection fills the view, else the whole map, zoomed in no closer than 100 %. */
  function frameView(): void {
    const { width, height } = nodeBounds(deps.terrain);
    const selected = stage === 'terrain' ? terrain.framed() : stage === 'objects' ? objects.framed() : null;
    const shown = worldBoxOf(selected ?? { x0: 0, x1: width - 1, y0: 0, y1: height - 1 });
    const scale = (camera.camera().scale ?? 1) * roomFor(shown, camera.uncoveredView());
    camera.zoomTo(Math.min(ACTUAL_SIZE, scale));
    camera.centreOn((shown.minX + shown.maxX) / 2, (shown.minY + shown.maxY) / 2);
  }
  /** The trail `label` that leads back to stage `to`, where `back` gives the keyboard back as the author
   *  left it. */
  /** The rules with an empty field under „Do uzupełnienia”, with the way back to stage `from`. */
  function showUnfilled(from: StageId, back: () => void): void {
    openStage('rules');
    rules.showUnfilled();
    if (from !== 'rules') trailBack(from, words.players.unfilled.trail, back);
  }
  function trailBack(to: StageId, label: string, back: () => void): void {
    const run = (): void => {
      openStage(to);
      back();
    };
    const way = formatMessage(shell.trailBack, { stage: stageName(to) });
    trail.show(label, to, { steps: [], back: { label: way, run } });
  }
  const players = createPlayersStage({
    words,
    model: deps.model,
    scope: deps.scope,
    history,
    choices: deps.playerChoices,
    toast: (text, action) => toasts.show(text, action),
    openEnding() {
      openStage('rules');
      rules.showEnding();
      trailBack('players', words.players.ending.trail, () => players.returned());
    },
    openRule(rule) {
      openStage('rules');
      rules.select(rule);
      trailBack('players', words.players.bans.title, () => players.returned());
    },
    openUnfilled() {
      showUnfilled('players', () => players.returned());
    },
    openUnit(id) {
      openStage('objects');
      objects.showThing({ kind: 'unit', id });
      trailBack('players', words.objects.select.jumpTrail, () => players.returned());
    },
    centreOn(hx, hy) {
      const at = marks.worldOf(hx, hy);
      camera.centreOn(at.x, at.y);
    },
    startsReach: (hexes) => layers.startsReach(hexes),
    showPlace,
    reveal: (hx, hy) => revealNode(hx, hy),
    undo: () => travel('undo'),
    scale: () => root.currentScale(),
    goodIcons: deps.goodIcons,
    ruleContent: deps.ruleContent,
    ruleChoices: deps.ruleChoices,
    planMap: mapOver(planMarks),
    objectMeasure: deps.objects.measure,
    frame: () => frame.element,
    trail: (label, back) => {
      trail.show(label, 'players', { steps: [], back });
    },
    map: {
      arm: (pick) => armed.arm(pick),
      cancel: () => armed.cancel(),
      world: () => deps.world(),
      starts: (shown) => startMarks.show(shown),
      ghost: (ghost) => startMarks.ghost(ghost),
      units: deps.units,
      ownerColour: deps.ownerColour,
    },
  });
  /** The control a finding's fix names, in the stage the Check stage opened for it; a fix of another
   *  scope shows that scope and takes the author to it there. */
  function showFix(finding: Finding): void {
    const elsewhere = scopeToShow(finding.subject, finding.fix, deps.scope.subMap);
    if (elsewhere !== undefined) {
      showScope(elsewhere, null, { kind: 'fix', finding });
      return;
    }
    const to = finding.fix?.to;
    switch (to?.kind) {
      case 'rule':
        rules.select(to.rule, to.line);
        break;
      case 'ending':
        rules.showEnding();
        break;
      case 'addon':
        rules.openAddon(to.addon);
        break;
      case 'group':
        rules.openGroup(to.group);
        break;
      case 'seat':
        players.openSeat(to.seat, AT_START.has(finding.check) ? 'start' : 'name');
        break;
      case 'plan':
        players.openPlan(to.seat, to.path);
        break;
      case 'players':
        players.openRoster();
        break;
      case 'text':
        texts.openText(to.subMap, to.text);
        break;
      case 'page':
        texts.openPage(to.subMap, to.page);
        break;
      case 'missingTexts':
        texts.showMissing(to.language);
        break;
      case 'description':
        texts.openDescription();
        break;
      case 'file':
        texts.openFile(to.asset);
        break;
      // The unit selected in Obiekty, in view.
      case 'unit':
        objects.showThing({ kind: 'unit', id: to.unit });
        break;
      case 'place':
      case 'map':
      case undefined:
        break;
    }
  }
  const markOf = (id: StageId): StageMark => stageMark(id, check.rows(), STARTED.has(id));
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
  const panels = createStagePanels(words, {
    terrain: { body: terrain.element },
    objects: { body: objects.element },
    players: { body: players.element, stretches: true },
    rules: { body: rules.element, head: rules.head, stretches: true },
    texts: { body: texts.element, stretches: true },
    check: { body: check.element, foot: exportFoot.element },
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
      resize: () => openResize(),
    },
  );
  /** „Zmień rozmiar mapy”, while it is open. */
  let resizing: { close(): void } | null = null;
  /** The category the Obiekty catalogue gives each landscape kind, by its name. */
  const categories = new Map(
    deps.objects.catalogue.flatMap((entry) =>
      entry.thing === 'landscape' ? [[entry.kind.name, entry.kind.category] as const] : [],
    ),
  );
  function openResize(): void {
    if (resizing !== null) return;
    for (const popover of popovers) popover.close();
    armed.cancel();
    // The pointer rests by the screen's edge, on the size it pressed: the map holds still under the dialog.
    camera.setSuspended(true);
    resizing = openResizeDialog({
      words,
      model: deps.model,
      scope: deps.scope,
      history,
      rules: deps.groundRules,
      categoryOf: (name) => categories.get(name) ?? 'other',
      isHeadquarters: deps.playerChoices.isHeadquarters,
      scale: root.currentScale(),
      closed: () => {
        resizing = null;
        camera.setSuspended(false);
      },
    });
  }
  /** The map's rows read again, then the list, the summary and the tabs' marks from them alike. */
  const showProblems = (): void => {
    check.refresh();
    const rows = check.rows();
    rules.showProblems(rows);
    status.setSummary(problemSummary(rows, shell.problems, bcp47Tag()));
    tabs.update(stage, markOf);
    exportFoot.show(rows);
  };
  const stopProblems = deps.problems.listen(showProblems);

  /** Set when the uncovered part of the view moved, which a symmetric move does without a camera move. */
  let viewMoved = true;
  /** The rules' marks show on the Reguły stage, the plan's and the starts' on Gracze, and cost nothing
   *  otherwise. */
  const showMarks = (): void => {
    marks.setShown(stage === 'rules');
    planMarks.setShown(stage === 'players');
    startMarks.setShown(stage === 'players');
  };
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
        if (folded && keyboardInside) tabs.focusSelected();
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
    armed(mouse, keepPanel) {
      if (stage === 'players') viewBar.setStageRows(mouse === null ? START_RINGS : PLACING_RINGS);
      frame.setArmed(mouse !== null, keepPanel);
      armedMouse = mouse;
      showMouse();
      terrain.armedChanged();
    },
    hint(mouse) {
      armedMouse = mouse;
      showMouse();
    },
  });
  camera.setEdgeHold(frame.dragging);

  // The flat colours of the dictionary and the page colours they were last made from.
  let flatOf: { readonly patterns: number; readonly colours: number; readonly flat: FlatColours } | null =
    null;
  const flatColours = (): FlatColours => {
    const patterns = deps.terrain.ground?.patterns.length ?? 0;
    const colours = deps.patternColours?.length ?? 0;
    if (flatOf === null || flatOf.patterns !== patterns || flatOf.colours !== colours)
      flatOf = { patterns, colours, flat: flatColoursOf(deps.terrain, deps.patternColours) };
    return flatOf.flat;
  };
  let tintTable: readonly number[] | null = null;
  /** The tint of the cell whose vertex lies nearest a node. */
  const tintAt = (node: Tile): CellTint => {
    const { terrain } = deps.scope;
    const at = vertexOfNode(node.col, node.row, terrain.width, terrain.height);
    const entry = terrain.lanes.tints[at.row * terrain.width + at.column] ?? NO_TINT;
    return { entry, colour: tintTable === null ? null : (tintTable[entry] ?? null) };
  };
  const layers = createViewLayers({
    renderer: deps.renderer,
    terrain: deps.terrain,
    elevation: deps.elevation,
    flatColours,
    hexes: () => deps.world().hexes,
    world: () => deps.world().snapshot,
    ownerColour: deps.ownerColour,
    amounts: (range, visit) => objects.amounts(range, visit),
    starts: () => deps.world().starts,
    tints: { lane: deps.scope.terrain.lanes.tints, table: () => tintTable },
    handFixed: deps.scope.terrain.lanes,
    roughness: deps.scope.terrain.lanes.roughness,
  });
  // „Barwy” follows the tints as a stroke paints them, once the game's table is read.
  void deps.tintTable.then((table) => {
    tintTable = table;
    layers.changed('tints');
  });
  // „Rodzaje podłoża”'s legend says whether a cell of the map is fixed by hand.
  const fixedCount = countFixedByHand(deps.scope.terrain.lanes, deps.scope.terrain.width);
  const showFixedLegend = (): void => viewBar.setLayerRows('flat', fixedCount.any() ? HAND_FIXED_ROWS : null);
  // „Chodzenie i budowa”'s legend says whether a hex of the map walks at a pace the map sets.
  const ringedCount = countRingedHexes(
    deps.scope.terrain.lanes.roughness,
    deps.scope.terrain.width * HALF_CELLS_PER_CELL,
  );
  const showRingedLegend = (): void =>
    viewBar.setLayerRows('walk', ringedCount.any() ? RINGED_WALK_ROWS : null);
  const stopMarkedLanes = deps.model.listen((change) => {
    if (change.subMap !== deps.scope.subMap) return;
    if (change.kind === 'nodes' && change.lane === 'roughness') {
      layers.changed('roughness');
      const before = ringedCount.any();
      ringedCount.changed(change.box);
      if (ringedCount.any() !== before) showRingedLegend();
    }
    if (change.kind !== 'cells') return;
    if (change.lane === 'tints') layers.changed('tints');
    if (change.lane !== 'picks' && change.lane !== 'shade') return;
    layers.changed('picks');
    const before = fixedCount.any();
    fixedCount.changed(change.box);
    if (fixedCount.any() !== before) showFixedLegend();
  });
  deps.renderer.addViewMarks(ghost.container);
  deps.renderer.addViewMarks(objectMarks.container);
  const viewBar = createViewBar({
    words: shell,
    bar: status.view,
    frame: frame.element,
    view: frame.view,
    heights: () => layers.heights,
    onLayer: (layer, on) => {
      layers.set(layer, on);
      if (layer === CHESTS_LAYER) showMinimapChests();
      if (layer === SIGNPOSTS_LAYER) {
        deps.signposts.showAll(on);
        if (signpostHeld) showSignpostRows();
      }
    },
    seeThroughKey,
    wheelSizes: readStoredSettings().editorWheelSizes,
    onWheel: (sizes) => {
      void patchStoredSettings({ editorWheelSizes: sizes });
      showWheel();
    },
  });
  /** Whether a signpost is held, whose rows the legend then shows: the ones of „Drogowskazy” too while
   *  that layer is off. */
  let signpostHeld = false;
  function showSignpostRows(): void {
    viewBar.setStageRows(
      signpostHeld
        ? [...(viewBar.isOn(SIGNPOSTS_LAYER) ? [] : LEGEND_ROWS.signposts), ...HELD_SIGNPOST_ROWS]
        : [],
    );
  }
  function holdSignpost(held: HeldSignpost | null): SignpostSpot | null {
    if ((held !== null) !== signpostHeld) {
      signpostHeld = held !== null;
      showSignpostRows();
    }
    return deps.signposts.hold(held);
  }
  /** The open stage's tool whose brush the wheel may size; null on a stage without one. */
  const brushStage = (): Pick<typeof terrain, 'brushed' | 'resizeBrush'> | null =>
    stage === 'terrain' ? terrain : stage === 'objects' ? objects : null;
  const brushed = (): boolean => brushStage()?.brushed() === true;
  showWheel = () =>
    status.setWheel(
      !brushed() ? shell.mouse.zooms : viewBar.wheelSizes() ? shell.mouse.wheelSizes : shell.mouse.wheelZooms,
    );
  showWheel();
  watchBrushWheel(
    {
      canvas: deps.canvas,
      sizes: () => viewBar.wheelSizes(),
      brushed,
      resize: (direction) => brushStage()?.resizeBrush(direction),
    },
    lifetime.signal,
  );
  showFixedLegend();
  showRingedLegend();
  const minimap = createEditorMinimap({
    words: shell,
    terrain: deps.terrain,
    cellColours: deps.cellColours,
    view: frame.view,
    size: readStoredSettings().editorMinimapSize,
    keepSize: (size) => void patchStoredSettings({ editorMinimapSize: size }),
    controls: status.minimap,
    onJump: (worldX, worldY) => camera.centreOn(worldX, worldY),
  });
  frame.view.append(viewBar.legend, minimap.element);
  showMinimapStarts();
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
    toggle: (popover) => toggle(popover),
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
    exportOpenMap: (toast) => openExport.saved(toast),
    play: (mapId) =>
      mapId === deps.saver.mapId ? play.start() : save.leaveAfterAsking(() => deps.onOpen(mapId, true)),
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
    for (const popover of popovers) popover.close();
    library.show();
  };
  const help = createPopover(frame.element, top.help, 'editor-help', shell.help);
  fillHelp(help.body, words, cleanKey, seeThroughKey);
  const toggleHelp = (): void => toggle(help);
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
      camera: (input) => camera.setInputSettings(input),
    },
    shell.menu.settingsNote,
  );
  const menu = createEditorMenu({
    words: shell.menu,
    hud: root,
    settings: settings.store,
    subset: settings.subset,
    settingsLeft() {
      if (!settings.takeRebuild()) return;
      // After the task that closed the page, which the view built anew takes up where the menu stood.
      const landing = menu.isOpen() ? { kind: 'menu' as const } : null;
      queueMicrotask(() => deps.onSettings(landing));
    },
    help: () => toggleHelp(),
    leave,
    holdMap: (held) => camera.setSuspended(held),
    home: () => top.menu,
  });
  top.menu.addEventListener('click', () => {
    for (const popover of popovers) popover.close();
    menu.open();
  });
  const scopeSwitch = createScopeSwitch(frame.element, top.scope, {
    words,
    model: deps.model,
    shown: deps.scope.subMap,
    choose: (subMap) => showScope(subMap),
    add: () => subMapActions.add(),
  });
  const popovers: readonly Popover[] = [save.popover, help, scopeSwitch.popover, viewBar.list];
  top.library.addEventListener('click', showLibrary);
  viewBar.more.addEventListener('click', () => toggle(viewBar.list));
  top.help.addEventListener('click', toggleHelp);
  top.scope.addEventListener('click', () => toggle(scopeSwitch.popover));
  const toggle = (popover: Popover): void => {
    for (const other of popovers) if (other !== popover) other.close();
    popover.toggle();
  };

  /** The ground layer on before the Gracze stage switched „Okolice startów” on, which leaving it gives
   *  back. */
  let groundBeforePlayers: ViewLayerId | undefined;
  const enterPlayers = (entering: boolean): void => {
    layers.numberStarts(!entering);
    if (!entering) layers.startsReach(START_SURROUNDINGS_HEXES);
    viewBar.setStageRows(entering ? START_RINGS : []);
    if (entering) {
      const washes = [STARTS_LAYER, GROUND_WASH_PARTNER[STARTS_LAYER]];
      groundBeforePlayers = washes.find((layer) => layer !== undefined && viewBar.isOn(layer));
      viewBar.set(STARTS_LAYER, true);
      return;
    }
    viewBar.set(STARTS_LAYER, groundBeforePlayers === STARTS_LAYER);
    if (groundBeforePlayers !== undefined) viewBar.set(groundBeforePlayers, true);
  };

  function openStage(next: StageId): void {
    for (const popover of popovers) popover.close();
    // A stage's tool lets go of the map before a pick of the stage it leaves is cancelled.
    if (next !== 'objects') objects.left();
    // A pick waits for a click of the stage that armed it.
    if (next !== stage) armed.cancel();
    if (next !== stage && (next === 'players' || stage === 'players')) enterPlayers(next === 'players');
    if (next !== 'texts') texts.left();
    if (next !== 'rules') rules.left();
    if (next !== 'players') players.left();
    const entering = next !== stage;
    stage = next;
    terrain.shown(next === 'terrain');
    showMarks();
    frame.setStage(next, panels.stretches(next));
    panels.show(next);
    showProblems();
    trail.stageOpened(next);
    if (next === 'objects') objects.opened();
    if (next === 'rules' && entering) rules.opened();
    if (next === 'players' && entering) players.opened();
    keepKeyboard();
    deps.onStage(next);
  }

  /** A control the stage switch hid, a link of the stage left or the trail's way back, gives the keyboard
   *  to the open stage's tab, so it never drops to the page; a jump then puts it where it leads. */
  function keepKeyboard(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.isConnected && active.closest('[hidden]') !== null)
      tabs.focusSelected();
  }

  /** The trail an undo or redo left on the stage it opened, which a further step of that stage renames. */
  let travelled: { readonly entry: TrailEntry; readonly on: StageId } | null = null;
  /** Undo or redo one step; a step of another stage opens that stage and leaves the way back, and a
   *  step on the stage that trail leads from says what it did there. */
  /** Takes the author where a view built anew on another scope lands. */
  function land(landing: ShellLanding): void {
    switch (landing.kind) {
      case 'rule':
        openStage('rules');
        rules.select(landing.rule);
        return;
      case 'fix': {
        showFix(landing.finding);
        const at = placeOf(landing.finding, deps.scope.subMap, cells, deps.elevation);
        if (at !== null) camera.centreOn(at.x, at.y);
        return;
      }
      case 'place':
        showPlace(landing.place);
        return;
      case 'menu':
        menu.open();
        return;
      case 'settings':
        menu.openSettings();
        return;
    }
  }

  function travel(direction: 'undo' | 'redo'): void {
    // Nothing to step to, or a step still being made, which a history refuses to undo.
    if ((direction === 'undo' ? history.nextUndo : history.nextRedo) === null) return;
    const from = stage;
    const shown = deps.scope.subMap;
    // The scopes whose documents the step changes; the map-wide meta and the list of sub-maps are none.
    const touched = new Set<SubMapId | null>();
    const stopWatching = deps.model.listen((change) => {
      if (change.kind === 'subMap' || (change.kind === 'document' && change.document === 'meta')) return;
      touched.add(change.subMap);
    });
    let step: StepInfo | null;
    try {
      step = direction === 'undo' ? history.undo() : history.redo();
    } finally {
      stopWatching();
    }
    if (step === null) return;
    const own = words.subMaps;
    if (shown !== null && !deps.model.subMaps.has(shown)) {
      // The step took the sub-map shown away: the main map shows and names the step.
      const text = formatMessage(direction === 'undo' ? own.undone : own.redone, {
        step: editorText(words, step.name),
        scope: own.scopeMain,
      });
      showScope(null, { text, undo: false });
      return;
    }
    const [elsewhere] = touched;
    if (elsewhere !== undefined && !touched.has(deps.scope.subMap)) {
      // A step of another scope shows that scope, on the step's stage, and says so as it opens.
      deps.onStage(step.stage);
      const scope =
        elsewhere === null
          ? own.scopeMain
          : formatMessage(own.scopeSub, { title: scopeSwitch.nameOf(elsewhere) });
      const said = formatMessage(direction === 'undo' ? own.undone : own.redone, {
        step: editorText(words, step.name),
        scope,
      });
      showScope(elsewhere, { text: said, undo: false });
      return;
    }
    const where = stageName(step.stage);
    const said = formatMessage(direction === 'undo' ? shell.trailUndone : shell.trailRedone, {
      stage: where,
    });
    if (step.stage !== from) {
      // The way back gives the keyboard back to the control the step was pressed on.
      const left = document.activeElement;
      openStage(step.stage);
      const back = (): void => {
        openStage(from);
        if (left instanceof HTMLElement && left.isConnected && left.closest('[hidden]') === null)
          left.focus({ preventScroll: true });
      };
      const way = formatMessage(shell.trailBack, { stage: stageName(from) });
      travelled = {
        entry: trail.show(said, from, { steps: [], back: { label: way, run: back } }),
        on: step.stage,
      };
    } else if (travelled?.on === step.stage && travelled.entry.current) travelled.entry.relabel(said);
    if (step.stage === 'terrain') terrain.travelled();
    if (step.stage === 'objects') objects.travelled();
    if (step.stage === 'players') players.travelled(step.name);
    if (step.stage === 'rules') rules.travelled();
    if (step.stage === 'texts') texts.travelled(step.name);
    // The stage is named only where the step took the author to it.
    const here = step.stage === from;
    const template =
      direction === 'undo'
        ? here
          ? shell.toastUndoneHere
          : shell.toastUndone
        : here
          ? shell.toastRedoneHere
          : shell.toastRedone;
    toasts.show(formatMessage(template, { step: editorText(words, step.name), stage: where }));
  }

  const keys: ShellKeyActions = {
    openPopover: () =>
      (menu.isOpen() ? LEFT_TO_ITS_DIALOG : undefined) ??
      popovers.find((popover) => popover.open) ??
      // The library takes the keys; Esc closes its innermost dialog through that dialog alone.
      (library.shown || subMapActions.dialogOpen() ? LEFT_TO_ITS_DIALOG : undefined) ??
      rules.openPopover() ??
      players.openPopover() ??
      texts.openPopover(),
    armed: () => armed.current(),
    escape(target) {
      // A text field and a dialog answer Esc themselves, and a popover of the page's own closes on it.
      const own =
        target instanceof HTMLElement && (isTypingTarget(target) || target.closest('dialog') !== null);
      if (own || hold.held || popoverShown()) return;
      if (!putToolDown()) menu.open();
    },
    help: toggleHelp,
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
    search: () => panels.focusSearch(stage),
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
      thingAt(x, y, leastPx): Thing | null {
        const entity = deps.unitEntityAt(x, y, leastPx);
        const unit = entity === null ? null : worldUnits.unitOf(deps.world().snapshot, entity);
        if (unit !== null) return { kind: 'unit', id: unit.id };
        const node = deps.objectAt(x, y, leastPx);
        return node === null
          ? null
          : { kind: 'landscape', node: node.row * nodeBounds(deps.terrain).width + node.col };
      },
      jump(thing) {
        const from = stage;
        // The way back gives the keyboard back to the control that held it.
        const left = document.activeElement;
        openStage('objects');
        objects.showThing(thing);
        toasts.show(formatMessage(words.objects.select.jumped, { thing: objects.nameOf(thing) }));
        trailBack(from, words.objects.select.jumpTrail, () => {
          if (left instanceof HTMLElement && left.isConnected && left.closest('[hidden]') === null)
            left.focus({ preventScroll: true });
        });
      },
    },
    lifetime.signal,
  );
  // The clean view lets go of the map as leaving the stage would, and takes it up again as it ends.
  const cleanView = createCleanView(
    {
      canvas: deps.canvas,
      showHint: (hint) => frame.setClean(hint),
      hint: formatMessage(shell.cleanHint, { key: cleanKey }),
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

  /** The node box the map's objects changed in since the layers last heard, told them once a task. */
  let changedObjects: NodeRange | null = null;
  const objectsChanged = (box: NodeBox): void => {
    const told = changedObjects;
    changedObjects = {
      x0: Math.min(told?.x0 ?? box.minHx, box.minHx),
      x1: Math.max(told?.x1 ?? box.maxHx, box.maxHx),
      y0: Math.min(told?.y0 ?? box.minHy, box.minHy),
      y1: Math.max(told?.y1 ?? box.maxHy, box.maxHy),
    };
    if (told !== null) return;
    queueMicrotask(() => {
      const box = changedObjects;
      changedObjects = null;
      if (box !== null) layers.objectsChanged(box);
    });
  };
  // The open map's name is „Nazwa mapy” of Teksty i pliki, in the map's required language.
  const { model } = deps;
  const showMapName = (meta: MetaDocument): void => top.setMapName(mapNameOf(meta) ?? deps.mapId);
  const unlistenName = model.listen((change) => {
    if (change.kind === 'document' && change.document === 'meta') showMapName(model.meta);
    const objects = change.kind === 'fish' || (change.kind === 'nodes' && OBJECT_LANES.has(change.lane));
    if (objects && change.subMap === deps.scope.subMap) objectsChanged(change.box);
  });
  showMapName(model.meta);
  openStage(deps.openingStage);
  // The keyboard starts in the open stage, never on the page, or where a view built anew lands.
  // A stage with no control yet, as Sprawdzenie while it lists nothing, gives it to its tab.
  if (deps.landing !== null) land(deps.landing);
  else if (!panels.focusFirst(deps.openingStage)) tabs.focusSelected();
  if (deps.notice !== null) {
    // Beside it „Cofnij” for the step that built the view, and the rules left to fill in, one click away.
    const unfilled = deps.scope.script.folders.reduce(
      (sum, folder) => sum + folder.rules.filter(hasEmptyField).length,
      0,
    );
    const toFill = {
      label: formatMessage(words.players.unfilled.link, { count: unfilled }),
      run: () => showUnfilled(stage, () => undefined),
    };
    toasts.show(deps.notice.text, [
      ...(deps.notice.undo ? [{ label: shell.undo, run: () => travel('undo') }] : []),
      ...(unfilled > 0 ? [toFill] : []),
    ]);
  }

  let shownCamera: Camera | null = null;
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
              tintAt(node),
              roughnessExceptionAt(deps.scope.terrain, deps.groundRules, node.col, node.row),
            ),
      );
    },
    groundDrawn() {
      layers.changed('ground');
      brushOutline.groundDrawn();
      weatherOutline.groundDrawn();
      cellOutline.groundDrawn();
      regionOverlay.groundDrawn();
    },
    groundSettled(box) {
      layers.changed('ground');
      if (layers.groundSettled(box)) viewBar.heightsMoved();
      minimap.redraw(box);
    },
    preview: () => minimap.preview(),
    worldStale: () => status.setWorldStale(true),
    worldShown() {
      status.setWorldStale(false);
      followWorld();
      // A world built anew is where a chest placed or taken away shows; drawn units move none.
      showMinimapChests();
    },
    unitsShown: followWorld,
    play: () => play.start(),
    showFix: () => void check.markFirstBlocking(),
    // The clean view shows the world whole, as the game's hidden interface does.
    seesThrough: () => viewBar.isOn(SEE_THROUGH_LAYER) && !cleanView.shown(),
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
        marks.frame(shown, scale);
        planMarks.frame(shown, scale);
        ghost.frame(shown, scale);
        startMarks.frame(shown, scale);
        deps.units.frame(shown, scale);
        objectMarks.frame(shown, scale);
        minimap.showView(shown);
        status.setZoom(scale);
        viewBar.setZoom(scale);
        brushOutline.setScale(scale);
        cellOutline.setScale(scale);
        weatherOutline.frame(shown, scale);
        regionOverlay.frame(shown, scale);
      }
      roadMarks.frame(camera.uncoveredView());
      if (history.nextUndo !== shownUndo || history.nextRedo !== shownRedo) {
        shownUndo = history.nextUndo;
        shownRedo = history.nextRedo;
        status.setHistory(stepName(shownUndo), stepName(shownRedo));
        // Every change of the map is a step, so the rows are read again after one.
        showProblems();
      }
    },
    dispose() {
      resizing?.close();
      lifetime.abort();
      unlistenName();
      camera.setEdgeHold(null);
      play.dispose();
      save.dispose();
      library.dispose();
      help.dispose();
      menu.dispose();
      scopeSwitch.dispose();
      subMapList.dispose();
      placeMarker.dispose();
      stopProblems();
      terrain.dispose();
      stopMarkedLanes();
      rules.dispose();
      texts.dispose();
      objects.dispose();
      ghost.dispose();
      objectMarks.dispose();
      sounds.dispose();
      players.dispose();
      armed.dispose();
      // Last of what draws on the map: a stage or an armed tool ending a stroke draws its outline.
      brushOutline.dispose();
      weatherOutline.dispose();
      cellOutline.dispose();
      regionOverlay.dispose();
      roadMarks.dispose();
      minimap.dispose();
      viewBar.dispose();
      layers.dispose();
      marks.dispose();
      planMarks.dispose();
      startMarks.dispose();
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
