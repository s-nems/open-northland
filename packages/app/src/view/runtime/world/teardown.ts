import type { WorldRenderer } from '@open-northland/render';
import type { CameraController } from '@open-northland/world-view/camera/index';
import { type Application, TexturePool } from 'pixi.js';

/**
 * Frees a world's renderer and the Pixi app under it. The app alone frees no more than the GPU: the
 * world's shaders would stay subscribed to the textures every world of the page shares, and keep the
 * map's own textures with them.
 */
export function freeWorldRenderer(app: Application, renderer: WorldRenderer): void {
  renderer.dispose();
  // The filter system still binds its last pooled target when the destroyed view prunes the pool, which
  // Pixi warns about; the pool forgets its idle targets first, and the renderer frees their GPU copies.
  TexturePool.clear(false);
  app.destroy(false, { children: true });
}

export function createWorldTeardown(deps: {
  readonly app: Application;
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WorldRenderer;
  readonly cameraCtl: CameraController;
  readonly disposeSession: () => void;
}): () => HTMLCanvasElement {
  let fresh: HTMLCanvasElement | null = null;
  // Answers the canvas that took the destroyed one's place, for the next renderer.
  return () => {
    if (fresh !== null) return fresh;
    deps.disposeSession();
    deps.cameraCtl.dispose();
    freeWorldRenderer(deps.app, deps.renderer);
    // The next renderer needs a fresh canvas after this one's WebGL context is destroyed.
    fresh = deps.canvas.cloneNode(false) as HTMLCanvasElement;
    deps.canvas.replaceWith(fresh);
    return fresh;
  };
}
