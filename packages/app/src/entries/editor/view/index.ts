import { buildingFootprintFor, type MapText } from '@open-northland/data';
import type { SubMapId } from '@open-northland/data/map-format';
import type { StepInfo } from '@open-northland/editor/history';
import { type CellShift, scopeOf } from '@open-northland/editor/model';
import { headquartersOf } from '@open-northland/editor/players';
import { type Camera, createWindowPixiApp, type DrawItem, tileToScreen } from '@open-northland/render';
import type { Application } from 'pixi.js';
import { loadIr } from '../../../content/ir/load.js';
import type { ContentIr } from '../../../content/ir/rows.js';
import { mapContentNamesOf, mapGroundRows } from '../../../content/map/loader.js';
import { installedMapStore, loadMapSources } from '../../../content/map-source/index.js';
import { loadVertexPalette } from '../../../content/vertex-palette.js';
import { diag } from '../../../diag/index.js';
import { localizedMapText } from '../../../game/map/strings.js';
import { createGoodIconPainter } from '../../../hud/dom/good-art.js';
import { mountHudDomRoot } from '../../../hud/dom/root.js';
import { displayViewOf, uiScaleFor } from '../../../hud/ui-scale.js';
import { type EditorMessages, loadEditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, currentLocale, formatMessage, mapTextLanguage } from '../../../i18n/index.js';
import { presentationPack } from '../../../presentation/pack.js';
import { type BootProgress, dismissBootProgress } from '../../../view/boot/progress.js';
import { type CameraController, clientToScreen } from '../../../view/camera/index.js';
import { asksToFix, matchStartEntry } from '../../../view/editor-address.js';
import { linkWorldPrograms } from '../../../view/graphics/night-shaders.js';
import { graphicsShaderWarmup } from '../../../view/graphics/shader-warmup.js';
import { carriedParams, menuSearch } from '../../../view/params.js';
import {
  clientToTile,
  isHitTarget,
  nodeBounds,
  type Pickable,
  screenToWorld,
  type Tile,
  topTargetAt,
  worldToTile,
} from '../../../view/picking.js';
import { makeGhostPlotAt } from '../../../view/placement/ghost-plot.js';
import { webglAvailable } from '../../../view/platform/browser-support.js';
import { desktopMapsPort } from '../../../view/platform/desktop-bridge.js';
import { replaceEntryUrl } from '../../../view/platform/navigation-guard.js';
import { createEntryExit } from '../../../view/runtime/entry-exit.js';
import { haltOnMissingContent, haltOnMissingGraphics } from '../../../view/runtime/world-bootstrap.js';
import { createWorldTeardown } from '../../../view/runtime/world-teardown.js';
import { readStoredSettings, windowBacking } from '../../../view/settings/store.js';
import { targetSearch } from '../../../view/target-search.js';
import {
  addressedStage,
  addressedSubMap,
  asksToPlay,
  cameBack,
  newMapSearch,
  openingSearch,
  withoutAsking,
  withStage,
  withSubMap,
} from '../address.js';
import { mountMapBootCard, REBUILT_VIEW_BOOT_PHASES } from '../boot-card.js';
import { editorSeats } from '../check/sentence.js';
import type { NewMapRequest } from '../first-screen/request.js';
import { createStartDialogs } from '../first-screen/start.js';
import { type CellGrid, cellUnder } from '../layers/cells.js';
import { createLibraryClient, workerLibraryLink } from '../library/client.js';
import { openConvertedDialog, wholeConversionText } from '../map-file/converted-dialog.js';
import { type ConvertedNote, takeConvertedNote } from '../map-file/converted-note.js';
import { LANGUAGE_PARAM } from '../menu/settings.js';
import { showEditorNotice } from '../notice.js';
import { loweringRowsOf } from '../save/lowering-rows.js';
import {
  copyStamp,
  type OpenedMap,
  openBlankMap,
  openMapForEditing,
  servedMap,
  type Unopened,
} from '../save/open.js';
import { libraryKept } from '../save/persist.js';
import {
  type CursorPosition,
  mountEditorShell,
  type ShellLanding,
  type ShellNotice,
  type ShellWorld,
} from '../shell/index.js';
import { shownMapText } from '../shell/map-text.js';
import { objectsContent } from '../stages/objects/content.js';
import { playerChoices } from '../stages/players/choices.js';
import { contentChoices, type MapChoice, mapChoices } from '../stages/rules/addons/choices.js';
import { contentNames } from '../stages/rules/content-names.js';
import { createClothing } from '../units/clothing.js';
import { bindModelToView } from './bridge.js';
import { createMapCamera, type MapCentre } from './camera.js';
import type { ShownWorld } from './drawn-world.js';
import { createHexNames } from './hex-names.js';
import { startMapViewLoop } from './loop.js';
import { type Reopening, reopenView, scopeRequests } from './reopen.js';
import { buildMapScene, groundRulesOf, type MapScene } from './scene.js';
import { type EditorSession, openEditorSession } from './session.js';
import { createSignpostAids } from './signposts.js';
import { createUnitPreview } from './unit-preview.js';
import { unitEntitiesAt } from './world-units.js';

interface ClientPoint {
  readonly x: number;
  readonly y: number;
}

/** The most missing files the notice names; a hostile meta can list 256 sub-maps of four files. */
const MISSING_FILES_SHOWN = 4;

/** The missing files as the notice names them: the first few, then how many more. */
export function missingFilesText(missing: readonly string[], words: EditorMessages): string {
  const shown = missing.slice(0, MISSING_FILES_SHOWN).join(words.shell.listJoiner);
  const more = missing.length - MISSING_FILES_SHOWN;
  const files = more > 0 ? `${shown} ${formatMessage(words.shell.mapFilesMore, { count: more })}` : shown;
  return formatMessage(words.shell.mapFilesMissing, { files });
}

/** What every view of one open map is made from. */
interface MapViewSetup {
  readonly params: URLSearchParams;
  readonly mapId: string;
  readonly words: EditorMessages;
  readonly ir: ContentIr;
  readonly session: EditorSession;
  /** The game's maps, read while the map loads. */
  readonly listed: Promise<ListedMaps>;
}

/** What the view knows of the game's maps beside the open map. */
interface ListedMaps {
  /** The maps the mode form offers. */
  readonly ruleMaps: readonly MapChoice[];
  /** The name of a map the game lists. */
  readonly gameMapName: (mapId: string) => MapText | undefined;
}

/** What the view opens: a map the game or the library holds, by its id, or a new map. */
export type MapViewTarget = { readonly mapId: string } | { readonly request: NewMapRequest };

/**
 * Open `target` in the editor's view: drawn as a match draws it, its authored units and weather
 * included, panned and zoomed by the editor's mouse and keys, with the cursor's position in
 * the script's units. The loading card's tip says how to move the map, and its steps show a large new
 * map's progress. A map the editor cannot open shows a notice with the way back to the menu.
 */
export async function openMapView(
  canvas: HTMLCanvasElement,
  params: URLSearchParams,
  target: MapViewTarget,
  words: EditorMessages,
  boot: BootProgress,
): Promise<void> {
  await boot.begin('map');
  const maps = loadMapSources();
  const ir = await loadIr();
  const names = ir === null ? null : mapContentNamesOf(ir);
  if (ir === null || names === null) {
    haltOnMissingContent(new Error('the editor needs content/ir.json with its ground rows'));
    return;
  }
  const loweringRows = loweringRowsOf(ir);
  const revision = (): string => crypto.randomUUID();
  // Started with the map, which a map of the library opens through; it makes the library's copies after.
  const library = createLibraryClient({
    connect: workerLibraryLink,
    content: loweringRows,
    names,
    desktopPort: desktopMapsPort,
    revision,
  });
  // A worker that fails leaves the map to the page's own thread, so the author's map always opens.
  const opened =
    'request' in target
      ? newMap(target.request, ir, words)
      : await openMapForEditing(target.mapId, names, copyStamp, (id) =>
          library.load(id).catch((error: unknown) => {
            diag.warn('content', `map ${id} opens on the page's thread: the library worker failed`, {
              error: String(error),
            });
            return servedMap(id, names);
          }),
        );
  if (opened.model === null) {
    library.dispose();
    dismissBootProgress();
    const reason =
      opened.why === 'unstamped'
        ? words.shell.save.noDataPack
        : opened.why === 'language'
          ? formatMessage(words.mapFile.refusal.language, { language: opened.language })
          : opened.missing.length === 0
            ? words.shell.mapUnavailableReason
            : missingFilesText(opened.missing, words);
    const map = 'request' in target ? words.shell.blankMap : target.mapId;
    showEditorNotice(canvas, words, [
      { kind: 'note', text: formatMessage(words.shell.mapUnavailable, { map }) },
      { kind: 'note', text: reason },
    ]);
    return;
  }
  const mapId = opened.model.meta.header.map;
  await boot.begin('graphics');
  if (!webglAvailable()) {
    haltOnMissingGraphics();
    return;
  }
  const listed = maps.then((sources): ListedMaps => {
    const known = sources.map((source) => source.entry);
    const gameNames = new Map(known.map((entry) => [entry.id, entry.name]));
    return {
      ruleMaps: mapChoices(known, mapTextLanguage(currentLocale())),
      gameMapName: (id) => gameNames.get(id),
    };
  });
  const session = openEditorSession(opened, {
    loweringRows,
    names,
    ground: mapGroundRows(ir),
    library,
    revision,
  });
  const addressed = new URLSearchParams(window.location.search);
  const { subMap, missing } = addressedSubMap(addressed, opened.model.subMaps.keys());
  if (missing) replaceEntryUrl(withSubMap(window.location.href, null));
  const notice = missing ? { text: words.subMaps.missing, undo: false } : null;
  let shown = false;
  try {
    const setup = { params, mapId, words, ir, session, listed };
    const showing = showMapView(setup, canvas, boot, { subMap, camera: null, notice, landing: null }, true);
    session.waitFor(showing.then(() => undefined));
    shown = await showing;
  } finally {
    if (!shown) session.dispose();
  }
}

/** The new map `request` asks for, titled in the editor's language with the name it gives or the
 *  default one, or why it does not open: a build that stamps no map, or a ground the content lacks. */
function newMap(request: NewMapRequest, ir: ContentIr, words: EditorMessages): OpenedMap | Unopened {
  const language = mapTextLanguage(currentLocale());
  const title = { [language]: request.name === '' ? words.shell.blankMap : request.name };
  try {
    return (
      openBlankMap({ ...request, title }, groundRulesOf(ir), language) ?? { model: null, why: 'unstamped' }
    );
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return { model: null, why: 'missing', missing: [] };
  }
}

/**
 * Draws the main map or sub-map of the open map of `setup` that `opening` names on `canvas` and mounts
 * the editor over it, opening where `opening` says; `first` is the map's first view, a view built anew
 * is not. False when missing or stale content halted the boot with the game's notice.
 */
async function showMapView(
  setup: MapViewSetup,
  canvas: HTMLCanvasElement,
  boot: BootProgress,
  opening: Reopening,
  first: boolean,
): Promise<boolean> {
  // Before the renderer starts, so the programs compile through the loading steps.
  const shaders = graphicsShaderWarmup();
  const app = await createWindowPixiApp(canvas, windowBacking(readStoredSettings(), window.devicePixelRatio));
  let mounted: MapView | null = null;
  try {
    const { model } = setup.session.opened;
    const scene = await buildMapScene(app, setup.params, model, opening.subMap, setup.ir, boot);
    if (scene === null) return false;
    await boot.begin('shaders');
    await linkWorldPrograms(app.renderer, shaders, scene.world.canShowNight, () =>
      boot.begin('nightShaders'),
    );
    // The map's first view says once what its conversion from the original format carried over.
    const converted = first ? takeConvertedNote(setup.mapId) : null;
    mounted = mountMapView(setup, canvas, app, scene, await setup.listed, opening, converted);
  } finally {
    if (mounted === null) app.destroy(false, { children: true });
  }
  await boot.finish();
  // A draft's „Otwórz w edytorze” marks its first row that blocks play, and „Zagraj” on a library card
  // asks about the match start; a reload asks neither again.
  const address = new URLSearchParams(window.location.search);
  replaceEntryUrl(withoutAsking(window.location.href));
  mounted.showConverted();
  if (asksToFix(address)) mounted.fix();
  if (asksToPlay(address)) mounted.play();
  return true;
}

/** The open map's view, for what its address asks once it shows. */
interface MapView {
  /** „Mapa wczytana” for a map converted from the original format whose conversion has more to say
   *  than the opening toast. */
  showConverted(): void;
  /** Marks Sprawdzenie's first row that blocks play. */
  fix(): void;
  /** „Zagraj” on the open map. */
  play(): void;
}

/** A canvas in place of `canvas`, whose WebGL context a failed build destroyed. */
function freshCanvas(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  return fresh;
}

/** The pick box of a drawn kind a building, a person, a vehicle or a signpost of the documents stands
 *  as; null for any other kind. */
function unitKindOf(kind: DrawItem['kind']): 'building' | 'settler' | 'vehicle' | 'signpost' | null {
  return kind === 'building' || kind === 'settler' || kind === 'vehicle' || kind === 'signpost' ? kind : null;
}

/** The world point at the middle of the uncovered view, and its zoom. */
function centreOf(camera: CameraController): MapCentre {
  const view = camera.uncoveredView();
  return {
    x: (view.minX + view.maxX) / 2,
    y: (view.minY + view.maxY) / 2,
    scale: camera.camera().scale ?? 1,
  };
}

/** `centre` moved on with the cells by `moved`. */
function movedCentre(centre: MapCentre, moved: CellShift): MapCentre {
  const shift = tileToScreen(moved.columns, moved.rows);
  return { ...centre, x: centre.x + shift.x, y: centre.y + shift.y };
}

/**
 * The camera and the editor's shell over the drawn main map or sub-map `opening` names, until the author
 * leaves, a new terrain is put in place or another scope is shown, after which the view is built anew
 * over the same session.
 */
function mountMapView(
  setup: MapViewSetup,
  canvas: HTMLCanvasElement,
  app: Application,
  scene: MapScene,
  { ruleMaps, gameMapName }: ListedMaps,
  opening: Reopening,
  converted: ConvertedNote | null,
): MapView {
  const { subMap } = opening;
  const { params, ir, words, mapId, session } = setup;
  const { model, copyOf } = session.opened;
  const scope = scopeOf(model, subMap);
  const { history, saver } = session;
  const { renderer, elevation, world, colours } = scene;
  const terrainGrid = scene.ground.drawn;
  const lifetime = new AbortController();
  const root = mountHudDomRoot(
    uiScaleFor(displayViewOf(window.innerWidth, window.innerHeight), readStoredSettings().uiScaleFactor),
  );
  const language = mapTextLanguage(currentLocale());
  // A conversion that carried everything over says so in the opening toast.
  const wholeConversion = converted === null ? null : wholeConversionText(converted, words, language);
  const camera = createMapCamera(canvas, app, params, terrainGrid, lifetime.signal, opening.camera);
  // Over the interface the wheel and a drag stay its own, and edge scrolling narrows as over the HUD.
  camera.setPointerGuard(root.claims);
  const objects = objectsContent(ir, scene.content, scene.uiString, scene.landscape, words.objects);
  // A rule names a landscape graphic as the Obiekty catalogue labels it.
  const objectLabels = new Map(
    objects.catalogue.flatMap((entry) =>
      entry.thing === 'landscape' ? [[entry.kind.name, entry.label] as const] : [],
    ),
  );
  const ruleContent = contentNames(scene.content, scene.uiString, (graphic) => objectLabels.get(graphic));
  const choices = playerChoices(scene.content, ruleContent);
  const shellWorldOf = (shown: ShownWorld): ShellWorld => {
    const { script } = scope;
    return {
      snapshot: shown.snapshot,
      hexes: shown.world.hexes,
      groundEdges: shown.world.groundEdges,
      hexNames: createHexNames({ ...scene.hexNaming(shown), words, graphicLabel: objects.graphicLabel }),
      // A closed player is not in the match, so its start is not either.
      starts: script.seats.flatMap((entry) => {
        const headquarters = headquartersOf(script.units, entry.seat, choices.isHeadquarters);
        return entry.control === 'none' || headquarters === undefined
          ? []
          : [
              {
                seat: entry.seat,
                hx: headquarters.hx,
                hy: headquarters.hy,
                colour: scene.ownerColour(entry.seat),
              },
            ];
      }),
    };
  };
  const buildings = new Map(scene.content.buildings.map((row) => [row.typeId, row]));
  const cells: CellGrid = {
    width: terrainGrid.width,
    height: terrainGrid.height,
    liftAt: (col, row) => elevation.liftAt(col, row),
  };
  const units = createUnitPreview({
    renderer,
    world,
    units: () => scope.script.units,
    cells,
    elevation,
    houseType: choices.houseType,
    plotAt: makeGhostPlotAt((typeId, tribe, record) => {
      const building = buildings.get(typeId);
      return building === undefined ? undefined : buildingFootprintFor(building, tribe, record);
    }),
    ownerColour: scene.ownerColour,
  });
  // Before the shell, whose marks draw over the signposts'.
  const signposts = createSignpostAids({
    screen: app.screen,
    renderer,
    camera: () => camera.camera(),
    world: () => world.shown(),
    host: scene.worldHost,
    mapSize: terrainGrid,
    elevation,
    ownerColour: scene.ownerColour,
  });
  let shellWorld = shellWorldOf(world.shown());
  const bridge = bindModelToView({
    model,
    subMap,
    renderer,
    ground: scene.ground,
    landscape: scene.landscape,
    waves: scene.waves,
    colours,
    world: scene.worldHost,
    drawn: world,
    onWorldStale: () => shell.worldStale(),
    onGroundDrawn: () => shell.groundDrawn(),
    onGroundSettled: (box) => shell.groundSettled(box),
    onTerrainReplaced: (moved) => rebuild(moved),
    onScopeGone: () =>
      requests.askUnlessAsked({
        subMap: null,
        camera: null,
        notice: {
          text: formatMessage(words.subMaps.gone, { title: shownTitle ?? subMap ?? '' }),
          undo: false,
        },
        landing: null,
      }),
  });
  const shell = mountEditorShell({
    root,
    canvas,
    words,
    mapId,
    renderer,
    terrain: terrainGrid,
    elevation,
    patternColours: colours?.patterns ?? null,
    cellColours: colours?.cells ?? null,
    groundRules: scene.groundRules,
    groundSwatches: scene.groundSwatches,
    groundPlays: scene.groundPlays,
    groundArt: scene.groundArt,
    tintTable: loadVertexPalette(),
    camera,
    history,
    model,
    scope,
    ruleContent,
    ruleChoices: contentChoices(scene.content, ruleContent),
    ruleMaps,
    objects,
    playerChoices: choices,
    clothing: createClothing(ir, scene.content, choices, words.objects.clothing),
    regionClipboard: session.regionClipboard,
    objectClipboard: session.objectClipboard,
    problems: session.problems(
      {
        isHeadquarters: choices.isHeadquarters,
        houseWater: choices.houseWater,
        links: choices.linkRules,
        houseTribe: choices.houseTribe,
        isMonster: choices.isMonster,
      },
      converted?.notes ?? null,
    ),
    world: () => shellWorld,
    units,
    signposts,
    goodIcons: createGoodIconPainter(presentationPack(params), scene.content),
    ownerColour: scene.ownerColour,
    prepareTribe: (tribe) => scene.prepareTribe(tribe),
    nodeAt(x, y) {
      const position = cursorPosition({ x, y });
      return position === null || position === 'offMap' ? null : position;
    },
    worldAt: (x, y) => worldAt({ x, y }),
    cellAt(x, y) {
      if (root.claims(x, y)) return null;
      const at = worldAt({ x, y });
      return cellUnder(at.x, at.y, cells, elevation.maxLift);
    },
    objectAt(x, y, leastPx = 0) {
      if (root.claims(x, y)) return null;
      const at = worldAt({ x, y });
      const node = scene.landscape.objectAt(at.x, at.y, elevation.maxLift, worldPx(leastPx));
      const nodeWidth = nodeBounds(terrainGrid).width;
      return node === null ? null : { col: node % nodeWidth, row: Math.floor(node / nodeWidth) };
    },
    objectBounds: (node) => scene.landscape.boundsAt(node),
    unitEntityAt(x, y, leastPx = 0) {
      if (root.claims(x, y)) return null;
      const at = worldAt({ x, y });
      const least = worldPx(leastPx);
      // The frame's drawn items, which the view bounds, as the game's own click reads them.
      const targets = renderer.drawnItems().flatMap((item): Pickable[] => {
        const kind = unitKindOf(item.kind);
        const box = renderer.entityBounds(item.ref);
        const large =
          least === 0 || (box !== undefined && Math.max(box.maxX - box.minX, box.maxY - box.minY) >= least);
        return kind === null || !isHitTarget(item) || !large
          ? []
          : [{ ref: item.ref, x: item.x, y: item.y, kind, box }];
      });
      return topTargetAt(targets, at.x, at.y)?.ref ?? null;
    },
    saver,
    copyOf,
    copyStamp,
    library: {
      store: installedMapStore,
      gameMapName,
      worker: session.library,
      kept: () => libraryKept(),
      takenTitles: session.takenTitles,
      revision: session.revision,
      now: () => Date.now(),
    },
    // A view built anew says why; one the way back from a match opens, that the map is as saved.
    notice:
      opening.notice ??
      (cameBack(new URLSearchParams(window.location.search))
        ? { text: words.shell.play.returned, undo: false }
        : wholeConversion !== null
          ? { text: wholeConversion, undo: false }
          : session.opened.siegeLeftOut === true
            ? { text: words.rules.addons.siege.leftOut, undo: false }
            : session.opened.editorDropped !== undefined
              ? { text: words.mapFile.editorDropped[session.opened.editorDropped], undo: false }
              : null),
    landing: opening.landing,
    // The address names the open stage, so a reload, a view built anew or the browser's way back opens
    // it again.
    openingStage: addressedStage(new URLSearchParams(window.location.search)),
    onStage: (stage) => replaceEntryUrl(withStage(window.location.href, stage)),
    onOpen: (id, play = false) => leave(openingSearch(id, play, carriedParams())),
    dialogs: createStartDialogs({ words, ir, scale: () => root.currentScale() }),
    onNew: (request) => leave(newMapSearch(request, carriedParams())),
    onLeave: () => leave(menuSearch()),
    onPlay: (back) => leave(targetSearch(matchStartEntry(back))),
    onScope: (next, notice, landing) => showScope(next, notice, landing ?? null),
    onSettings: (landing) => void rebuildForSettings(landing),
  });
  const stopWorld = world.listen((shown, rebuilt) => {
    shellWorld = shellWorldOf(shown);
    if (rebuilt) shell.worldShown();
    else shell.unitsShown();
  });
  // Once the shell is up, the session's edits settle this view.
  session.show({
    settle: bridge.settle,
    idle: bridge.idle,
    drawn: bridge.drawn,
    unitsAt: (hx, hy) => ({
      entities: unitEntitiesAt(world.shown().snapshot, hx, hy),
      held: units.heldAt(hx, hy),
    }),
    preview: async () => {
      if (subMap !== null) return null;
      await bridge.drawn();
      return shell.preview();
    },
  });
  // The view as it stood when a terrain was put in place, before the step's own moves of the camera,
  // and the step an undo was taking back then (null for another step), which tells a failed build
  // which way puts the terrain back.
  let replacedAt: MapCentre | null = null;
  let undoing: StepInfo | null = null;
  // The view of another scope a request asks for, built after the task that asked.
  const requests = scopeRequests((asked: Reopening) => buildScope(asked.subMap, asked.notice, asked.landing));
  // The title of the sub-map shown as the map last listed it, which a notice names once it is gone.
  let shownTitle = subMapTitle();
  const stopHolding = model.listen((change) => {
    if (change.kind === 'document' && change.document === 'meta') shownTitle = subMapTitle() ?? shownTitle;
    if (change.kind !== 'terrain' || change.subMap !== subMap || replacedAt !== null) return;
    replacedAt = centreOf(camera);
    undoing = history.nextUndo;
  });
  // The pointer in client px, null once it left the window; a new object per move.
  let pointer: ClientPoint | null = null;
  window.addEventListener(
    'pointermove',
    (event) => {
      pointer = { x: event.clientX, y: event.clientY };
    },
    { signal: lifetime.signal },
  );
  // A null `relatedTarget` is the pointer leaving the window.
  window.addEventListener(
    'pointerout',
    (event) => {
      if (event.relatedTarget === null) pointer = null;
    },
    { signal: lifetime.signal },
  );
  const mapView = () => ({
    canvas,
    resolution: app.renderer.resolution,
    camera: camera.camera(),
    elevation,
    mapSize: terrainGrid,
  });
  const cursorPosition = (at: ClientPoint | null): CursorPosition => {
    if (at === null || root.claims(at.x, at.y)) return null;
    return clientToTile(mapView(), at.x, at.y) ?? 'offMap';
  };
  /** The world point under a client point. */
  const worldAt = (at: ClientPoint): { readonly x: number; readonly y: number } => {
    const view = mapView();
    const screen = clientToScreen(view.canvas, view.resolution, at.x, at.y);
    return screenToWorld(view.camera, screen.x, screen.y);
  };
  /** World px that `screenPx` px on the screen show at the camera's zoom. */
  const worldPx = (screenPx: number): number => screenPx / (camera.camera().scale ?? 1);
  /** The node a client point past the map's edge would be on. */
  const beyondAt = (at: ClientPoint): Tile => {
    const world = worldAt(at);
    return worldToTile(world.x, world.y, elevation);
  };
  // The position is read again only when the pointer or the camera moved.
  let readAt: ClientPoint | null | undefined;
  let readView: Camera | undefined;
  const loop = startMapViewLoop({
    app,
    renderer,
    camera,
    world: () => world.shown().snapshot,
    signal: lifetime.signal,
    seesThrough: () => shell.seesThrough(),
    afterFrame: () => {
      shell.afterFrame();
      const view = camera.camera();
      if (pointer === readAt && view === readView) return;
      readAt = pointer;
      readView = view;
      const position = cursorPosition(pointer);
      shell.showPosition(position, position === 'offMap' && pointer !== null ? beyondAt(pointer) : null);
    },
  });

  const teardown = createWorldTeardown({
    app,
    canvas,
    renderer,
    cameraCtl: camera,
    disposeSession: () => {
      session.show(null);
      loop.stop();
      stopWorld();
      stopHolding();
      units.dispose();
      signposts.dispose();
      bridge.dispose();
      scene.worldHost.dispose();
      world.dispose();
      lifetime.abort();
      shell.dispose();
      root.dispose();
    },
  });
  const leave = createEntryExit({
    teardown: () => {
      teardown();
      session.dispose();
    },
    // The editor keeps no replay, so nothing waits before the handover.
    before: () => Promise.resolve(),
  });
  return {
    showConverted() {
      if (converted === null || wholeConversion !== null) return;
      const back = document.activeElement;
      openConvertedDialog({
        words,
        scale: root.currentScale(),
        note: converted,
        tag: bcp47Tag(),
        language,
        seats: editorSeats(model),
        showFix: () => shell.showFix(),
        closed: () => {
          if (document.activeElement === document.body && back instanceof HTMLElement) back.focus();
        },
      });
    },
    fix: () => shell.showFix(),
    play: () => shell.play(),
  };

  /**
   * Builds the view anew for the terrain now in place, its camera over the cells it showed. A build that
   * fails takes back the step that put the terrain there and builds the view of the map before it,
   * which says so; one that fails again leaves the notice with the way back to the menu.
   */
  function rebuild(moved: CellShift): void {
    const before = replacedAt ?? centreOf(camera);
    // An undo put the terrain there when the step it was taking back now waits to be redone.
    const back = undoing !== null && history.nextRedo === undoing ? 'redo' : 'undo';
    let canvas = teardown();
    const { width, height } = scope.terrain;
    const text = formatMessage(words.terrain.resize.rebuilt, { width, height });
    const failed = words.terrain.resize.rebuildFailed;
    const shown = reopenView(
      { subMap, camera: movedCentre(before, moved), notice: { text, undo: back === 'undo' }, landing: null },
      { subMap, camera: before, notice: { text: failed, undo: false }, landing: null },
      {
        show: (reopening) =>
          showMapView(setup, canvas, mountMapBootCard(words, REBUILT_VIEW_BOOT_PHASES), reopening, false),
        takeBack() {
          // A view the failed build left half made hears none of it.
          session.show(null);
          history[back]();
          canvas = freshCanvas(canvas);
        },
        halt() {
          dismissBootProgress();
          showEditorNotice(freshCanvas(canvas), words, [{ kind: 'note', text: failed }]);
        },
        warn: (message) => diag.warn('content', message),
      },
    ).then((built) => {
      if (!built) session.dispose();
    });
    session.waitFor(shown);
  }

  /**
   * Builds the view anew on the main map or sub-map `next`, its camera where the address says, on the
   * stage open now; `notice` is what it says as it opens. It waits for the task that asked to end, so
   * what the stages queued on that task's edit is drawn on this view first, and takes the last request
   * of that task. A build that fails builds this scope's view again over the cells it showed, which
   * says so; one that fails again leaves the way back to the menu.
   */
  function showScope(
    next: SubMapId | null,
    notice: ShellNotice | null,
    landing: ShellLanding | null = null,
  ): void {
    requests.ask({ subMap: next, camera: null, notice, landing });
  }

  /**
   * Builds the view anew on the scope shown, its camera where it stood, for the game's settings it takes
   * only so: in the language they name now, with that language's words and the address's.
   */
  async function rebuildForSettings(landing: ShellLanding | null): Promise<void> {
    const words = await loadEditorMessages(currentLocale());
    // The content's own strings are read in the address's language.
    const language = new URLSearchParams(window.location.search).get(LANGUAGE_PARAM);
    if (language === null) params.delete(LANGUAGE_PARAM);
    else params.set(LANGUAGE_PARAM, language);
    const notice = { text: words.shell.menu.applied, undo: false };
    buildScope(subMap, notice, landing, { ...setup, words }, centreOf(camera));
  }

  function buildScope(
    next: SubMapId | null,
    notice: ShellNotice | null,
    landing: ShellLanding | null,
    built: MapViewSetup = setup,
    view: MapCentre | null = null,
  ): void {
    const before = centreOf(camera);
    const { words } = built;
    replaceEntryUrl(withSubMap(window.location.href, next));
    let canvas = teardown();
    const shown = reopenView(
      { subMap: next, camera: view, notice, landing },
      { subMap, camera: before, notice: { text: words.subMaps.failed, undo: false }, landing: null },
      {
        show: (reopening) =>
          showMapView(built, canvas, mountMapBootCard(words, REBUILT_VIEW_BOOT_PHASES), reopening, false),
        takeBack() {
          session.show(null);
          replaceEntryUrl(withSubMap(window.location.href, subMap));
          canvas = freshCanvas(canvas);
        },
        halt() {
          dismissBootProgress();
          showEditorNotice(freshCanvas(canvas), words, [{ kind: 'note', text: words.subMaps.failed }]);
        },
        warn: (message) => diag.warn('content', message),
      },
    ).then((built) => {
      if (!built) session.dispose();
    });
    session.waitFor(shown);
  }

  /** The title the map lists the sub-map shown by, in the editor's language; undefined once it lists it
   *  no more, and for the main map. */
  function subMapTitle(): string | undefined {
    const entry = model.meta.subMaps.find((listed) => listed.id === subMap);
    const title =
      entry === undefined ? undefined : localizedMapText(entry.title, mapTextLanguage(currentLocale()));
    return title === undefined ? undefined : shownMapText(title);
  }
}
