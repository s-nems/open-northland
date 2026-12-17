import { frameFailed } from '@open-northland/client-shell/runtime/frame-failure';
import { type RafLoop, startRafLoop } from '@open-northland/client-shell/runtime/raf-loop';
import { readStoredSettings } from '@open-northland/client-shell/settings/store';
import type { WorldRenderer } from '@open-northland/render';
import { TICKS_PER_SECOND, type WorldSnapshot } from '@open-northland/sim';
import { type CameraController, cameraForViewportResize } from '@open-northland/world-view/camera/index';
import { holdWorldOnContextLoss } from '@open-northland/world-view/graphics/context-restore';
import type { Application } from 'pixi.js';

const MS_PER_SECOND = 1000;

/** The part of a frame running when it threw, named as the match's frame loop names its parts. */
type FrameStage = 'viewport' | 'render' | 'overlays';

export interface MapViewLoopDeps {
  readonly app: Application;
  readonly renderer: WorldRenderer;
  readonly camera: CameraController;
  /** The world drawn every frame, never stepped: the one the view shows now. */
  readonly world: () => WorldSnapshot;
  /** Ends the loop's listeners on the canvas; the loop itself ends with `stop`. */
  readonly signal: AbortSignal;
  /** After each frame. */
  readonly afterFrame: () => void;
  /** Whether the frame fades the buildings and trees, as the game's see-through view does. */
  readonly seesThrough: () => boolean;
  /** Whether the interface hides the whole map: the frame draws nothing, the last one staying shown. */
  readonly covered: () => boolean;
}

/**
 * Draw the map every animation frame the interface leaves it in sight. Real time runs as match ticks at normal speed, so the people, the
 * decor, the water and the weather move as in a match while no simulation steps; a window resize keeps
 * the world point at the centre of the view. After the canvas gets its WebGL context back the world
 * waits, as a match's does, until its programs are linked again. A frame that throws stops the loop and
 * is reported as a match's is.
 */
export function startMapViewLoop({
  app,
  renderer,
  camera,
  world,
  signal,
  afterFrame,
  seesThrough,
  covered,
}: MapViewLoopDeps): RafLoop {
  let width = app.screen.width;
  let height = app.screen.height;
  // The first frame starts the clock, as a match starts at its first tick.
  let startMs: number | null = null;
  let lastMs = 0;
  let tick = 0;
  let stage: FrameStage = 'viewport';
  const worldHeld = holdWorldOnContextLoss(app.canvas, app, () => tick, signal);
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
      tick = Math.floor(ticks);
      if (!worldHeld() && !covered())
        renderer.update({
          snapshot: world(),
          camera: camera.camera(),
          tick,
          alpha: ticks - tick,
          selectionTime: nowMs / MS_PER_SECOND,
          fadeOccluders: seesThrough(),
        });
      stage = 'overlays';
      afterFrame();
    },
    { fpsLimit: readStoredSettings().fpsLimit, onFrameError: (error) => frameFailed(error, stage) },
  );
}
