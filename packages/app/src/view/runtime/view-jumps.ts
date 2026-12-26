import type { ElevationField } from '@open-northland/render';
import { projectNode } from '@open-northland/render';
import type { WorldSnapshot } from '@open-northland/sim';
import {
  type CameraController,
  cameraCenteredOnWorld,
  cameraWithWorldAt,
  clientToScreen,
} from '@open-northland/world-view/camera/index';
import type { Application } from 'pixi.js';
import type { ScreenPoint } from '../../hud/statistics/window.js';
import { entityAnchor } from '../projections/index.js';

/** Cuts of the camera to a place the HUD names. `on` is the client point the place lands under; without
 *  one it takes the screen's centre. */
export interface ViewJumps {
  /** Centre a world point; without a `zoom` the view keeps its own. */
  toWorld(wx: number, wy: number, zoom?: number): void;
  toNode(node: { readonly hx: number; readonly hy: number }, on?: ScreenPoint | null): void;
  /** Does nothing for an entity that stands nowhere. */
  toEntity(ref: number, on?: ScreenPoint | null): void;
  /** A client point in the screen pixels the camera works in. */
  readonly clientToScreen: (clientX: number, clientY: number) => { x: number; y: number };
}

export function createViewJumps(deps: {
  readonly app: Application;
  readonly canvas: HTMLCanvasElement;
  readonly cameraCtl: Pick<CameraController, 'camera' | 'jumpTo'>;
  readonly elevation: ElevationField | undefined;
  readonly snapshot: () => WorldSnapshot;
}): ViewJumps {
  const { app, canvas, cameraCtl, elevation, snapshot } = deps;
  const toScreen = (clientX: number, clientY: number) =>
    clientToScreen(canvas, app.renderer.resolution, clientX, clientY);
  const ownZoom = (): number => cameraCtl.camera().scale ?? 1;
  const toWorld = (wx: number, wy: number, zoom = ownZoom()): void =>
    cameraCtl.jumpTo(cameraCenteredOnWorld(wx, wy, zoom, app.screen.width, app.screen.height));
  const bringUnder = (wx: number, wy: number, on: ScreenPoint | null | undefined): void => {
    if (on === null || on === undefined) {
      toWorld(wx, wy);
      return;
    }
    const at = toScreen(on.x, on.y);
    cameraCtl.jumpTo(cameraWithWorldAt(wx, wy, ownZoom(), at.x, at.y));
  };
  return {
    toWorld,
    toNode(node, on) {
      const at = projectNode(elevation, node.hx, node.hy);
      bringUnder(at.x, at.y, on);
    },
    toEntity(ref, on) {
      const at = entityAnchor(snapshot(), ref, elevation);
      if (at !== null) bringUnder(at.x, at.y, on);
    },
    clientToScreen: toScreen,
  };
}
