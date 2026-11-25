import type { WorldRenderer } from '@open-northland/render';
import { TICKS_PER_SECOND, type WorldSnapshot } from '@open-northland/sim';
import type { Application } from 'pixi.js';
import { type CameraController, cameraForViewportResize } from '../../../view/camera/index.js';
import { frameFailed } from '../../../view/runtime/frame-failure.js';
import { type RafLoop, startRafLoop } from '../../../view/runtime/raf-loop.js';
import { readStoredSettings } from '../../../view/settings/store.js';

const MS_PER_SECOND = 1000;

/** The view draws no world: every landscape object is the map object layer's own static quad. */
const NO_WORLD: WorldSnapshot = { tick: 0, entities: [], events: [] };

/** The part of a frame running when it threw, named as the match's frame loop names its parts. */
type FrameStage = 'viewport' | 'render' | 'overlays';

export interface MapViewLoopDeps {
  readonly app: Application;
  readonly renderer: WorldRenderer;
  readonly camera: CameraController;
  /** After each drawn frame. */
  readonly afterFrame: () => void;
}

/**
 * Draw the map every animation frame. Real time runs as match ticks at normal speed, so the decor, the
 * water and the weather move as in a match while no simulation steps; a window resize keeps the world
 * point at the centre of the view. A frame that throws stops the loop and is reported as a match's is.
 */
export function startMapViewLoop({ app, renderer, camera, afterFrame }: MapViewLoopDeps): RafLoop {
  let width = app.screen.width;
  let height = app.screen.height;
  // The first frame starts the clock, as a match starts at its first tick.
  let startMs: number | null = null;
  let lastMs = 0;
  let stage: FrameStage = 'viewport';
  return startRafLoop(
    (nowMs) => {
      stage = 'viewport';
      if (app.screen.width !== width || app.screen.height !== height) {
        camera.jumpTo(
          cameraForViewportResize(camera.camera(), width, height, app.screen.width, app.screen.height),
        );
        width = app.screen.width;
        height = app.screen.height;
      }
      if (startMs === null) {
        startMs = nowMs;
        lastMs = nowMs;
      }
      camera.update(nowMs - lastMs);
      lastMs = nowMs;
      stage = 'render';
      const ticks = ((nowMs - startMs) / MS_PER_SECOND) * TICKS_PER_SECOND;
      const tick = Math.floor(ticks);
      renderer.update({
        snapshot: NO_WORLD,
        camera: camera.camera(),
        tick,
        alpha: ticks - tick,
        selectionTime: nowMs / MS_PER_SECOND,
      });
      stage = 'overlays';
      afterFrame();
    },
    { fpsLimit: readStoredSettings().fpsLimit, onFrameError: (error) => frameFailed(error, stage) },
  );
}
