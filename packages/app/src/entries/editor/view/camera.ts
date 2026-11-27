import { type SceneTerrain, terrainWorldBounds } from '@open-northland/render';
import type { Application } from 'pixi.js';
import { isFieldKey } from '../../../hud/hotkeys.js';
import { DEFAULT_KEY_BINDINGS } from '../../../hud/keybindings.js';
import { displayViewOf, startWorldZoomFor } from '../../../hud/ui-scale.js';
import {
  type CameraController,
  cameraCenteredOnTile,
  cameraCenteredOnWorld,
  createCameraController,
  type ZoomRange,
} from '../../../view/camera/index.js';
import { mapCenterParam, mapZoomParam } from '../../../view/camera/map-params.js';
import { readStoredSettings } from '../../../view/settings/store.js';

/** A world point to put at the middle of the uncovered view, and the zoom. */
export interface MapCentre {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** UI.md "Mouse": the wheel zooms from 20 % to 300 %. Editor design values. */
export const EDITOR_ZOOM_RANGE: ZoomRange = { min: 0.2, max: 3 };
/** 100 %: one art pixel to one screen pixel, where Ctrl+0 returns and the zoom steps halt. */
const ACTUAL_SIZE = 1;

/** Ctrl or Cmd with plus or minus zoom about the view's centre (UI.md "Keyboard"). The keys follow the
 *  layout's characters, as the browser's own zoom does, so `=` is plus without Shift. */
const ZOOM_IN_KEYS: readonly string[] = ['+', '='];
const ZOOM_OUT_KEYS: readonly string[] = ['-'];
const ZOOM_IN_CODE = 'NumpadAdd';
const ZOOM_OUT_CODE = 'NumpadSubtract';
const ACTUAL_SIZE_KEY = '0';

/** What a zoom key asks: a step in or out, or back to 100 %; null for any other key. */
export function zoomKeyOf(event: KeyboardEvent): 1 | -1 | 'actualSize' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || isFieldKey(event)) return null;
  if (ZOOM_IN_KEYS.includes(event.key) || event.code === ZOOM_IN_CODE) return 1;
  if (ZOOM_OUT_KEYS.includes(event.key) || event.code === ZOOM_OUT_CODE) return -1;
  if (event.key === ACTUAL_SIZE_KEY) return 'actualSize';
  return null;
}

/**
 * The game's camera controller over the map with the player's scrolling settings, edge scrolling
 * included, held to the editor's zoom range. The middle button, or Space and the left button, grab the
 * map; the arrows pan whatever the game binds them to; the wheel zooms a step an event, as in a match, and the zoom keys
 * by steps, halting at 100 %. Integer scaling stays off: its levels end at 50 %, above the editor's
 * floor. It opens on `reopened`, the middle and the zoom a view built anew keeps, else on `?center` and
 * `?zoom` when the address pins them, else on the map's middle at the game's opening zoom; the point
 * stays at the middle of the uncovered view as the panels take their room.
 */
export function createMapCamera(
  canvas: HTMLCanvasElement,
  app: Application,
  params: URLSearchParams,
  terrain: SceneTerrain,
  signal: AbortSignal,
  reopened: MapCentre | null = null,
): CameraController {
  const { width, height } = app.screen;
  const zoom = mapZoomParam(params, startWorldZoomFor(displayViewOf(width, height)), EDITOR_ZOOM_RANGE);
  const opening =
    (reopened === null
      ? null
      : cameraCenteredOnWorld(reopened.x, reopened.y, reopened.scale, width, height)) ??
    mapCenterParam(params, width, height, zoom) ??
    cameraCenteredOnTile(terrain.width / 2, terrain.height / 2, zoom, width, height);
  const camera = createCameraController(
    canvas,
    opening,
    () => app.renderer.resolution,
    DEFAULT_KEY_BINDINGS,
    { ...readStoredSettings(), integerScaling: false },
    {
      zoom: EDITOR_ZOOM_RANGE,
      spaceDrag: true,
      grabDrag: true,
      stepStop: ACTUAL_SIZE,
    },
  );
  camera.setMapBounds(terrainWorldBounds(terrain.width, terrain.height));
  window.addEventListener(
    'keydown',
    (event) => {
      const key = zoomKeyOf(event);
      if (key === null) return;
      event.preventDefault(); // the page's own zoom
      if (key !== 'actualSize') camera.zoomStep(key);
      else camera.zoomTo(ACTUAL_SIZE);
    },
    { signal },
  );
  return camera;
}
