import { createHistory } from '@open-northland/editor/history';
import { type Camera, createWindowPixiApp } from '@open-northland/render';
import type { Application } from 'pixi.js';
import { loadPatternColours } from '../../../content/map/minimap-ground.js';
import { loadMapSources } from '../../../content/map-source/index.js';
import { mountHudDomRoot } from '../../../hud/dom/root.js';
import { displayViewOf, uiScaleFor } from '../../../hud/ui-scale.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { currentLocale, formatMessage, mapTextLanguage } from '../../../i18n/index.js';
import { presentationPack } from '../../../presentation/pack.js';
import { tipPanel } from '../../../view/boot/loading-tips.js';
import { type BootPhase, dismissBootProgress, mountBootProgress } from '../../../view/boot/progress.js';
import { linkWorldPrograms } from '../../../view/graphics/night-shaders.js';
import { graphicsShaderWarmup } from '../../../view/graphics/shader-warmup.js';
import { menuSearch } from '../../../view/params.js';
import { clientToTile } from '../../../view/picking.js';
import { webglAvailable } from '../../../view/platform/browser-support.js';
import { createEntryExit } from '../../../view/runtime/entry-exit.js';
import { haltOnMissingGraphics } from '../../../view/runtime/world-bootstrap.js';
import { createWorldTeardown } from '../../../view/runtime/world-teardown.js';
import { readStoredSettings, windowBacking } from '../../../view/settings/store.js';
import { showEditorNotice } from '../notice.js';
import { type CursorPosition, mountEditorShell } from '../shell/index.js';
import { contentChoices, type MapChoice, mapChoices } from '../stages/rules/addons/choices.js';
import { contentNames } from '../stages/rules/content-names.js';
import { createMapCamera } from './camera.js';
import { createHexNames } from './hex-names.js';
import { startMapViewLoop } from './loop.js';
import { buildMapScene, loadMapDocuments, type MapScene } from './scene.js';

interface ClientPoint {
  readonly x: number;
  readonly y: number;
}

const MAP_VIEW_BOOT_PHASES = [
  'map',
  'graphics',
  'content',
  'sprites',
  'terrain',
  'world',
  'objects',
  'shaders',
  'nightShaders',
] as const satisfies readonly BootPhase[];

/**
 * Open map `mapId` in the editor's view: drawn as a match draws it, its authored units and weather
 * included, panned and zoomed as UI.md's mouse and keyboard tables say, with the cursor's position in
 * the script's units. The loading card's tip says how to move the map. A map the editor cannot open
 * shows a notice with the way back to the menu.
 */
export async function openMapView(
  canvas: HTMLCanvasElement,
  params: URLSearchParams,
  mapId: string,
  words: EditorMessages,
): Promise<void> {
  const boot = mountBootProgress(MAP_VIEW_BOOT_PHASES, undefined, tipPanel(words.shell.loadingTip));
  await boot.begin('map');
  // The maps the mode form offers, read while the map loads.
  const maps = loadMapSources();
  const documents = await loadMapDocuments(mapId);
  if (documents === null) {
    dismissBootProgress();
    showEditorNotice(canvas, words, [
      { kind: 'note', text: formatMessage(words.shell.mapUnavailable, { map: mapId }) },
      { kind: 'note', text: words.shell.mapUnavailableReason },
    ]);
    return;
  }
  await boot.begin('graphics');
  if (!webglAvailable()) {
    haltOnMissingGraphics();
    return;
  }
  // Before the renderer starts, so the programs compile through the loading steps.
  const shaders = graphicsShaderWarmup();
  const app = await createWindowPixiApp(canvas, windowBacking(readStoredSettings(), window.devicePixelRatio));
  let mounted = false;
  try {
    const scene = await buildMapScene(app, params, documents, boot);
    if (scene === null) return;
    await boot.begin('shaders');
    await linkWorldPrograms(app.renderer, shaders, scene.canShowNight, () => boot.begin('nightShaders'));
    // The ground's colours for the shell's flat layer and minimap, read from the original pages as the
    // match's minimap reads them.
    const patternColours =
      presentationPack(params) === null ? await loadPatternColours(scene.terrainGrid, scene.textures) : null;
    const ruleMaps = mapChoices(
      (await maps).map((source) => source.entry),
      mapTextLanguage(currentLocale()),
    );
    mountMapView(canvas, app, params, scene, words, mapId, patternColours, ruleMaps);
    mounted = true;
  } finally {
    if (!mounted) app.destroy(false, { children: true });
  }
  await boot.finish();
}

/** The camera and the editor's shell over the drawn map, until the author leaves. */
function mountMapView(
  canvas: HTMLCanvasElement,
  app: Application,
  params: URLSearchParams,
  { renderer, terrainGrid, elevation, world, tints, hexes, hexNaming, ownerColour }: MapScene,
  words: EditorMessages,
  mapId: string,
  patternColours: readonly (number | undefined)[] | null,
  ruleMaps: readonly MapChoice[],
): void {
  const lifetime = new AbortController();
  const root = mountHudDomRoot(
    uiScaleFor(displayViewOf(window.innerWidth, window.innerHeight), readStoredSettings().uiScaleFactor),
  );
  const camera = createMapCamera(canvas, app, params, terrainGrid, lifetime.signal);
  const ruleContent = contentNames(hexNaming.content, hexNaming.uiString);
  // Over the interface the wheel and a drag stay its own, and edge scrolling narrows as over the HUD.
  camera.setPointerGuard(root.claims);
  const shell = mountEditorShell({
    root,
    canvas,
    words,
    mapId,
    renderer,
    terrain: terrainGrid,
    elevation,
    patternColours,
    camera,
    history: createHistory(),
    // The editor reads no documents of a map yet, only the world the served map builds, so no stage
    // edits a model and no check runs on one.
    model: null,
    ruleContent,
    ruleChoices: contentChoices(hexNaming.content, ruleContent),
    ruleMaps,
    problems: null,
    world,
    hexes,
    hexNames: createHexNames({ ...hexNaming, words }),
    ownerColour,
    nodeAt(x, y) {
      const position = cursorPosition({ x, y });
      return position === null || position === 'offMap' ? null : position;
    },
    onLeave: () => leave(menuSearch()),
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
  const cursorPosition = (at: ClientPoint | null): CursorPosition => {
    if (at === null || root.claims(at.x, at.y)) return null;
    const mapView = {
      canvas,
      resolution: app.renderer.resolution,
      camera: camera.camera(),
      elevation,
      mapSize: terrainGrid,
    };
    return clientToTile(mapView, at.x, at.y) ?? 'offMap';
  };
  // The position is read again only when the pointer or the camera moved.
  let readAt: ClientPoint | null | undefined;
  let readView: Camera | undefined;
  const loop = startMapViewLoop({
    app,
    renderer,
    camera,
    world,
    signal: lifetime.signal,
    drawn: shell.mapShown,
    afterFrame: () => {
      shell.afterFrame();
      const view = camera.camera();
      if (pointer === readAt && view === readView) return;
      readAt = pointer;
      readView = view;
      shell.showPosition(cursorPosition(pointer));
    },
  });

  const leave = createEntryExit({
    teardown: createWorldTeardown({
      app,
      canvas,
      renderer,
      cameraCtl: camera,
      disposeSession: () => {
        loop.stop();
        tints.dispose();
        lifetime.abort();
        shell.dispose();
        root.dispose();
      },
    }),
  });
}
