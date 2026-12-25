import { asksToFix, matchStartEntry } from '@open-northland/client-shell/address/editor-address';
import type { BootProgress } from '@open-northland/client-shell/boot/progress';
import { replaceEntryUrl } from '@open-northland/client-shell/page/navigation-guard';
import { createEntryExit, type SwapEntry } from '@open-northland/client-shell/runtime/entry-exit';
import { readStoredSettings, windowBacking } from '@open-northland/client-shell/settings/store';
import { targetSearch } from '@open-northland/client-shell/target-search';
import type { ContentIr } from '@open-northland/content/ir/rows';
import { installedMapStore } from '@open-northland/content/map-source/index';
import type { MapText, NodeBox, SubMapId } from '@open-northland/data';
import { type MapModel, scopeOf } from '@open-northland/editor/model';
import { bcp47Tag, currentLocale, mapTextLanguage } from '@open-northland/i18n';
import { loweringNames, loweringRowsOf } from '@open-northland/map-format';
import { carriedParams, menuSearch } from '@open-northland/platform/url-params';
import { createWindowPixiApp } from '@open-northland/render';
import { displayViewOf, uiScaleFor } from '@open-northland/ui/layout/ui-scale';
import { mountHudDomRoot } from '@open-northland/ui/root';
import { createGoodIconPainter, registerCustomItemIcons } from '@open-northland/world-view/art/good-art';
import { linkWorldPrograms } from '@open-northland/world-view/graphics/night-shaders';
import { graphicsShaderWarmup } from '@open-northland/world-view/graphics/shader-warmup';
import { nodeBounds } from '@open-northland/world-view/picking';
import { makeGhostPlotAt } from '@open-northland/world-view/placement/ghost-plot';
import type { PresentationPackOf } from '@open-northland/world-view/presentation-pack';
import { type Application, TexturePool } from 'pixi.js';
import {
  addressedStage,
  asksToPlay,
  cameBack,
  newMapSearch,
  openingSearch,
  restoredSearch,
  restoredVersion,
  withoutAsking,
  withStage,
} from '../address.js';
import { mountMapBootCard, REBUILT_VIEW_BOOT_PHASES } from '../boot-card.js';
import { editorSeats } from '../check/sentence.js';
import { createStartDialogs } from '../first-screen/start.js';
import type { EditorMessages } from '../i18n/index.js';
import type { CellGrid } from '../layers/cells.js';
import { type NodeRange, visibleNodes } from '../layers/range.js';
import { shownMapsFolder } from '../library/maps-folder.js';
import { openConvertedDialog, wholeConversionText } from '../map-file/converted-dialog.js';
import { type ConvertedNote, takeConvertedNote } from '../map-file/converted-note.js';
import { contentChoices } from '../reading/choices.js';
import { type ContentNames, contentNames } from '../reading/content-names.js';
import type { MapChoice } from '../reading/map-choices.js';
import { copyStamp } from '../save/open.js';
import { libraryKept } from '../save/persist.js';
import { mountEditorShell } from '../shell/index.js';
import type { MinimapKeep } from '../shell/minimap/minimap.js';
import type { CatalogueEntry } from '../stages/objects/catalogue/entries.js';
import { objectsContent } from '../stages/objects/content.js';
import { playerChoices } from '../units/choices.js';
import { createClothing } from '../units/clothing.js';
import { buildingSetNames, stageLabel } from '../units/names.js';
import { loweredPerson } from '../units/played.js';
import { type BridgeDeps, bindModelToView, type ModelBridge } from './bridge.js';
import { createMapCamera } from './camera.js';
import type { ShownWorld } from './drawn-world.js';
import type { KeptScope, KeptScopes } from './kept-scopes.js';
import { startMapViewLoop } from './loop.js';
import { watchMapPointer } from './pointer.js';
import { followViewRebuilds, type ViewEnd } from './rebuilds.js';
import type { Reopening } from './reopen.js';
import { buildMapScene, type MapScene } from './scene.js';
import type { EditorSession } from './session.js';
import { shellWorldOf } from './shell-world.js';
import { createSignpostAids } from './signposts.js';
import { createUnitPreview } from './unit-preview.js';
import { dropParkedWorld } from './world/start.js';
import { unitEntitiesAt } from './world-units.js';

/** `range` as a box of nodes; null for none. */
const nodeBoxOf = (range: NodeRange | null): NodeBox | null =>
  range === null ? null : { minHx: range.x0, maxHx: range.x1, minHy: range.y0, maxHy: range.y1 };

/**
 * A landscape graphic's label as the Obiekty catalogue gives it, by which a rule names it. Made apart
 * from the view: the map's check, which outlives every view, keeps the names that read it, and a lookup
 * made inside the view would keep the whole first view with them.
 */
function landscapeLabels(catalogue: readonly CatalogueEntry[]): (graphic: string) => string | undefined {
  const labels = new Map(
    catalogue.flatMap((entry) =>
      entry.thing === 'landscape' ? [[entry.kind.name, entry.label] as const] : [],
    ),
  );
  return (graphic) => labels.get(graphic);
}

/** What every view of one open map is made from. */
export interface MapViewSetup {
  readonly params: URLSearchParams;
  readonly mapId: string;
  readonly words: EditorMessages;
  readonly ir: ContentIr;
  readonly session: EditorSession;
  /** The game's maps, read while the map loads. */
  readonly listed: Promise<ListedMaps>;
  /** The scope the view last left for another, which the way back shows again. */
  readonly scopes: KeptScopes<DrawnScope>;
  readonly swap: SwapEntry;
  /** The world art that draws the map for `params`, the original game's when null. */
  readonly presentationPack: PresentationPackOf;
}

/** What the shell over a drawn scope hears of its bridge. */
type ScopeListener = Pick<
  BridgeDeps,
  'onWorldStale' | 'onGroundDrawn' | 'onGroundSettled' | 'onTerrainReplaced' | 'onScopeGone'
>;

/** The main map or a sub-map drawn on its own renderer, with the bridge that keeps the drawing to the
 *  documents: what outlasts a view that leaves the scope for another. */
export interface DrawnScope extends KeptScope {
  readonly app: Application;
  readonly canvas: HTMLCanvasElement;
  readonly scene: MapScene;
  readonly bridge: ModelBridge;
  readonly minimap: MinimapKeep;
  /** The shell that hears the bridge from now on; null while no view shows the scope. */
  listen(listener: ScopeListener | null): void;
  /** Ends the scope's drawing as `dispose` does for a view of it built anew: its world's worker waits
   *  for that view's world. */
  disposeForRebuild(): void;
}

function drawScope(
  model: MapModel,
  subMap: SubMapId | null,
  canvas: HTMLCanvasElement,
  app: Application,
  scene: MapScene,
): DrawnScope {
  let listener: ScopeListener | null = null;
  let contextLost = false;
  const watching = new AbortController();
  canvas.addEventListener('webglcontextlost', () => (contextLost = true), { signal: watching.signal });
  canvas.addEventListener('webglcontextrestored', () => (contextLost = false), { signal: watching.signal });
  const bridge = bindModelToView({
    model,
    subMap,
    renderer: scene.renderer,
    ground: scene.ground,
    landscape: scene.landscape,
    waves: scene.waves,
    colours: scene.colours,
    world: scene.worldHost,
    nextFrame: (step) => requestAnimationFrame(step),
    drawn: scene.world,
    onWorldStale: () => listener?.onWorldStale(),
    onGroundDrawn: (box) => listener?.onGroundDrawn(box),
    onGroundSettled: (box) => listener?.onGroundSettled(box),
    onTerrainReplaced: (moved) => listener?.onTerrainReplaced(moved),
    onScopeGone: () => listener?.onScopeGone(),
  });
  return {
    subMap,
    app,
    canvas,
    scene,
    bridge,
    minimap: { picture: null },
    listen(next) {
      listener = next;
    },
    contextLost: () => contextLost,
    dispose: () => dispose(false),
    disposeForRebuild: () => dispose(true),
  };
  function dispose(rebuilt: boolean): void {
    watching.abort();
    bridge.dispose();
    scene.landscape.dispose();
    if (rebuilt) scene.worldHost.park();
    else scene.worldHost.dispose();
    scene.world.dispose();
    scene.renderer.dispose();
    // The filter system still binds its last pooled target when the destroyed view prunes the pool,
    // which Pixi warns about; the pool forgets its idle targets first.
    TexturePool.clear(false);
    app.destroy(false, { children: true });
  }
}

/** The scope `subMap` of the open map drawn on `canvas`; null when missing or stale content halted the
 *  boot with the game's notice. */
async function buildDrawnScope(
  setup: MapViewSetup,
  canvas: HTMLCanvasElement,
  boot: BootProgress,
  subMap: SubMapId | null,
): Promise<DrawnScope | null> {
  // Before the renderer starts, so the programs compile through the loading steps.
  const shaders = graphicsShaderWarmup();
  let built: (scene: MapScene | null) => void = () => undefined;
  const sceneBuilt = new Promise<MapScene | null>((resolve) => {
    built = resolve;
  });
  let app: Application | null = null;
  let drawn: DrawnScope | null = null;
  try {
    app = await createWindowPixiApp(canvas, windowBacking(readStoredSettings(), window.devicePixelRatio));
    // The renderer links its programs a task at a time while the scene loads, mostly waiting on
    // decodes; the night's wait for the scene's world.
    const linking = linkWorldPrograms(
      app.renderer,
      shaders,
      async () => (await sceneBuilt)?.world.canShowNight() ?? false,
      () => boot.begin('nightShaders'),
    );
    // A scene that does not stand destroys the renderer under the links.
    linking.catch(() => undefined);
    const { model } = setup.session.opened;
    const scene = await buildMapScene(
      app,
      setup.params,
      setup.presentationPack,
      model,
      subMap,
      setup.ir,
      boot,
    );
    built(scene);
    if (scene === null) return null;
    await boot.begin('shaders');
    await linking;
    // The view mounts in a task, as after a link, never inside the frame the step painted: there the
    // shell's first layout would move the camera before the map's first frame, whose order of visits
    // decides which spot's ground the grounded feet that share a bake take their colours from.
    await new Promise((resolve) => setTimeout(resolve));
    drawn = drawScope(model, subMap, canvas, app, scene);
    return drawn;
  } finally {
    built(null);
    // A worker the view before parked waits for no other view.
    dropParkedWorld();
    if (drawn === null) app?.destroy(false, { children: true });
  }
}

/** What the view knows of the game's maps beside the open map. */
export interface ListedMaps {
  /** The maps the mode form offers. */
  readonly ruleMaps: readonly MapChoice[];
  /** The name of a map the game lists. */
  readonly gameMapName: (mapId: string) => MapText | undefined;
}

/**
 * Draws the main map or sub-map of the open map of `setup` that `opening` names on `canvas` and mounts
 * the editor over it, opening where `opening` says; `first` is the map's first view, a view built anew
 * is not. False when missing or stale content halted the boot with the game's notice.
 */
export async function showMapView(
  setup: MapViewSetup,
  canvas: HTMLCanvasElement,
  boot: BootProgress,
  opening: Reopening,
  first: boolean,
): Promise<boolean> {
  // The scope the view left for this one shows again as it was kept, its documents followed meanwhile.
  const kept = setup.scopes.take(opening.subMap);
  if (kept !== null) canvas.replaceWith(kept.canvas);
  const drawn = kept ?? (await buildDrawnScope(setup, canvas, boot, opening.subMap));
  if (drawn === null) return false;
  let mounted: MapView | null = null;
  try {
    // The map's first view says once what its conversion from the original format carried over.
    const converted = first ? takeConvertedNote(setup.mapId) : null;
    mounted = mountMapView(setup, drawn, await setup.listed, opening, converted, kept !== null);
  } finally {
    if (mounted === null) {
      if (kept !== null) kept.canvas.replaceWith(canvas);
      drawn.dispose();
    }
  }
  await boot.finish();
  mounted.shown();
  // A draft's „Otwórz w edytorze” marks its first row that blocks play, and „Zagraj” on a library card
  // asks about the match start; a reload asks neither again.
  const address = new URLSearchParams(window.location.search);
  replaceEntryUrl(withoutAsking(window.location.href));
  mounted.showConverted();
  if (asksToFix(address)) mounted.fix();
  if (asksToPlay(address)) mounted.play();
  const restored = restoredVersion(address);
  if (first && restored !== null) mounted.showRestored(restored);
  return true;
}

/** The open map's view, for what its address asks once it shows. */
interface MapView {
  /** The loading card is gone: the notice the view opens with. */
  shown(): void;
  /** „Mapa wczytana” for a map converted from the original format whose conversion has more to say
   *  than the opening toast. */
  showConverted(): void;
  /** Marks Sprawdzenie's first row that blocks play. */
  fix(): void;
  /** „Zagraj” on the open map. */
  play(): void;
  /** What a restore of version `name` did, with the way back and to the versions panel. */
  showRestored(name: string): void;
}

/**
 * The camera and the editor's shell over the drawn main map or sub-map `opening` names, until the author
 * leaves, a new terrain is put in place or another scope is shown, after which the view is built anew
 * over the same session.
 */
function mountMapView(
  setup: MapViewSetup,
  drawn: DrawnScope,
  { ruleMaps, gameMapName }: ListedMaps,
  opening: Reopening,
  converted: ConvertedNote | null,
  reshown: boolean,
): MapView {
  const { app, canvas, scene, bridge } = drawn;
  const { subMap } = opening;
  const { params, words, mapId, session } = setup;
  const { model, copyOf } = session.opened;
  const ir = scene.ir;
  const scope = scopeOf(model, subMap);
  const { history, saver } = session;
  const { renderer, elevation, world, colours } = scene;
  const terrainGrid = scene.ground.drawn;
  const lifetime = new AbortController();
  if (model.meta.items !== undefined && model.meta.items.length > 0) {
    const urls = new Map<string, string>();
    registerCustomItemIcons(scene.content, model.meta.items, (assetId) => {
      const held = urls.get(assetId);
      if (held !== undefined) return held;
      const file = model.assetFiles.get(assetId);
      if (file === undefined) return null;
      const url = URL.createObjectURL(new Blob([file.bytes.slice()], { type: file.type }));
      urls.set(assetId, url);
      return url;
    });
    lifetime.signal.addEventListener('abort', () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
    });
  }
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
  const catalogue = contentNames(scene.content, scene.uiString, landscapeLabels(objects.catalogue));
  const choices = playerChoices(scene.content, catalogue, words.objects.figures);
  const clothing = createClothing(ir, scene.content, choices, words.objects.clothing);
  const ruleContent: ContentNames = { ...catalogue, clothing: clothing.nameOf };
  const setNames = buildingSetNames(
    choices.buildingSets,
    (tribe) => choices.name('tribe', tribe) ?? tribe,
    words.objects.buildingSets,
  );
  const worldOfShell = {
    scope,
    words,
    hexNaming: (shown: ShownWorld) => scene.hexNaming(shown),
    graphicLabel: objects.graphicLabel,
    isHeadquarters: choices.isHeadquarters,
    ownerColour: scene.ownerColour,
  };
  const cells: CellGrid = {
    width: terrainGrid.width,
    height: terrainGrid.height,
    liftAt: (col, row) => elevation.liftAt(col, row),
  };
  const lowering = loweringNames(loweringRowsOf(ir));
  const units = createUnitPreview({
    renderer,
    world,
    units: () => scope.script.units,
    loweredAs: (unit) => loweredPerson(lowering, scope.script, unit),
    cells,
    elevation,
    houseType: choices.houseType,
    footprintOf: (look) => scene.content.buildingLooks[look]?.footprint,
    plotAt: makeGhostPlotAt(),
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
  let shellWorld = shellWorldOf(world.shown(), worldOfShell);
  const problems = session.problems(
    {
      isHeadquarters: choices.isHeadquarters,
      houseWater: choices.houseWater,
      links: choices.linkRules,
      houseNation: choices.houseNation,
      isMonster: choices.isMonster,
    },
    converted?.notes ?? null,
  );
  drawn.listen({
    onWorldStale: () => shell.worldStale(),
    onGroundDrawn: (box) => shell.groundDrawn(box),
    onGroundSettled: (box) => shell.groundSettled(box),
    onTerrainReplaced: (moved) => rebuilds.terrainReplaced(moved),
    onScopeGone: () => rebuilds.scopeGone(),
  });
  // The session ends with the scope kept for the way back.
  const endSession = (): void => {
    setup.scopes.dispose();
    session.dispose();
  };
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
    tintPalette: scene.content.vertexPalette,
    camera,
    history,
    model,
    scope,
    content: scene.content,
    contentIr: scene.ir,
    ruleContent,
    ruleChoices: contentChoices(scene.content, ruleContent, {
      setName: (set) => setNames.get(set) ?? set,
      stageName: (wonder, stages, stage) => stageLabel(words, wonder, stages, stage),
    }),
    ruleMaps,
    objects,
    playerChoices: choices,
    clothing,
    regionClipboard: session.regionClipboard,
    fragments: session.fragments,
    objectClipboard: session.objectClipboard,
    films: session.films,
    room: session.room,
    problems,
    world: () => shellWorld,
    units,
    signposts,
    goodIcons: createGoodIconPainter(setup.presentationPack(params), scene.content),
    ownerColour: scene.ownerColour,
    minimapRoles: scene.minimapRoles,
    minimapKeep: drawn.minimap,
    prepareTribe: (tribe) => scene.prepareTribe(tribe),
    nodeAt: (x, y) => pointer.nodeAt(x, y),
    worldAt: (x, y) => pointer.worldAt(x, y),
    cellAt: (x, y) => pointer.cellAt(x, y),
    objectAt: (x, y, leastPx) => pointer.objectAt(x, y, leastPx),
    objectBounds: (node) => scene.landscape.boundsAt(node),
    unitEntityAt: (x, y, leastPx, only) => pointer.unitEntityAt(x, y, leastPx, only),
    saver,
    copyOf,
    copyStamp,
    versions: session.versions,
    library: {
      store: installedMapStore,
      gameMapName,
      worker: session.library,
      kept: () => libraryKept(),
      mapsFolder: shownMapsFolder(),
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
          : session.opened.editorDropped !== undefined
            ? { text: words.mapFile.editorDropped[session.opened.editorDropped], undo: false }
            : null),
    landing: opening.landing,
    // The address names the open stage, so a reload, a view built anew or the browser's way back opens
    // it again.
    openingStage: addressedStage(new URLSearchParams(window.location.search)),
    onStage: (stage) => replaceEntryUrl(withStage(window.location.href, stage)),
    onOpen: (id, play = false) => leave(openingSearch(id, play, carriedParams())),
    onRestored: (id, version) => leave(restoredSearch(id, version, carriedParams())),
    dialogs: createStartDialogs({ words, ir, scale: () => root.currentScale() }),
    onNew: (request) => leave(newMapSearch(request, carriedParams())),
    onLeave: () => leave(menuSearch()),
    onPlay: (back) => leave(targetSearch(matchStartEntry(back))),
    onScope: (next, notice, landing) => rebuilds.showScope(next, notice, landing ?? null),
    onSettings: (landing) => {
      // A kept scope draws in the settings and the words before.
      setup.scopes.drop();
      void rebuilds.settingsChanged(landing);
    },
    // A kept scope's renderer draws with the graphics it was parked with.
    onGraphics: () => setup.scopes.drop(),
  });
  const stopWorld = world.listen((shown, rebuilt) => {
    shellWorld = shellWorldOf(shown, worldOfShell);
    if (rebuilt) shell.worldShown();
    else shell.unitsShown();
  });
  // A kept scope draws what an edit's end brings of the edits it followed while no view showed it.
  if (reshown) bridge.settle();
  // The scene read the documents before the bridge listened; an edit between reached no view.
  bridge.catchUp(scene.newestWorld().documents);
  // Once the shell is up, the session's edits settle this view.
  session.show({
    settle: bridge.settle,
    idle: bridge.idle,
    drawn: bridge.drawn,
    unitsAt: (hx, hy) => ({
      entities: unitEntitiesAt(world.shown().snapshot, hx, hy),
      held: units.heldAt(hx, hy),
    }),
    clientAt: (hx, hy) => pointer.clientAt(hx, hy),
    preview: async () => {
      if (subMap !== null) return null;
      await bridge.drawn();
      return shell.preview();
    },
    agent: {
      scope: subMap,
      content: { content: scene.content, choices, world: scene.worldContent },
      visible: () =>
        nodeBoxOf(visibleNodes(camera.uncoveredView(), elevation.maxLift, nodeBounds(terrainGrid))),
      selected: () => shell.selected(),
      held: () => shell.held(),
      newestWorld: () => scene.newestWorld(),
    },
  });
  const rebuilds = followViewRebuilds({
    words,
    swap: setup.swap,
    params,
    subMap,
    model,
    scope,
    history,
    camera,
    session: { show: session.show, waitFor: session.waitFor, dispose: endSession },
    teardown: (end) => teardown(end),
    show: (fresh, reopening, built) =>
      showMapView(
        { ...setup, words: built },
        fresh,
        mountMapBootCard(built, REBUILT_VIEW_BOOT_PHASES),
        reopening,
        false,
      ),
  });
  const pointer = watchMapPointer(
    {
      canvas,
      app,
      renderer,
      camera,
      elevation,
      mapSize: terrainGrid,
      cells,
      landscape: scene.landscape,
      claims: root.claims,
    },
    lifetime.signal,
  );
  /** The last frame found the map covered, its position cleared. */
  let covered = false;
  const loop = startMapViewLoop({
    app,
    renderer,
    camera,
    world: () => world.shown().snapshot,
    signal: lifetime.signal,
    seesThrough: () => shell.seesThrough(),
    covered: () => shell.mapCovered(),
    afterFrame: () => {
      // Under a window over the whole map the pointer is never on it; reading so costs a hit test. The
      // hit test goes before the shell's writes, which it would otherwise lay out a second time a frame.
      const mapCovered = shell.mapCovered();
      const moved = mapCovered ? undefined : pointer.moved();
      shell.afterFrame();
      if (mapCovered) {
        if (!covered) shell.showPosition(null, null);
        covered = true;
        return;
      }
      covered = false;
      if (moved !== undefined) shell.showPosition(moved.position, moved.beyond);
    },
  });

  /** The canvas that took this view's place, once it ended. */
  let fresh: HTMLCanvasElement | null = null;
  /** Ends this view for `end` and answers the canvas the next one draws on. */
  const teardown = (end: ViewEnd): HTMLCanvasElement => {
    if (fresh !== null) return fresh;
    // A sub-map taken off the map leaves nothing to come back to.
    const keep = end.kind === 'scope' && (subMap === null || model.subMaps.has(subMap));
    session.show(null);
    loop.stop();
    stopWorld();
    rebuilds.dispose();
    units.dispose();
    signposts.dispose();
    // A scope let go draws nothing the interface's end may still edit.
    if (!keep) bridge.dispose();
    lifetime.abort();
    shell.dispose();
    root.dispose();
    camera.dispose();
    drawn.listen(null);
    fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    canvas.replaceWith(fresh);
    if (keep) {
      renderer.clearViewAids();
      setup.scopes.park(drawn, end.next);
    } else if (end.kind === 'inPlace') drawn.disposeForRebuild();
    else drawn.dispose();
    return fresh;
  };
  const leave = createEntryExit({
    teardown: () => {
      teardown({ kind: 'whole' });
      endSession();
    },
    // The editor keeps no replay, so nothing waits before the handover.
    before: () => Promise.resolve(),
    swap: setup.swap,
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
    shown: () => shell.shown(),
    fix: () => shell.showFix(),
    play: () => shell.play(),
    showRestored: (name) => shell.showRestored(name),
  };
}
