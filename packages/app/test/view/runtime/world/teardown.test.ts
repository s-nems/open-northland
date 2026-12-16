// @vitest-environment jsdom
import type { WorldRenderer } from '@open-northland/render';
import type { CameraController } from '@open-northland/world-view/camera/index';
import type { Application } from 'pixi.js';
import { expect, it } from 'vitest';
import { createEditorHold } from '../../../../../editor-ui/src/shell/hold.js';
import { createWorldTeardown } from '../../../../src/view/runtime/world/teardown.js';

it('tears a world down once and answers the canvas that took its place', () => {
  const canvas = document.createElement('canvas');
  canvas.id = 'game';
  document.body.append(canvas);
  const told: string[] = [];
  const teardown = createWorldTeardown({
    app: { destroy: () => told.push('app') } as unknown as Application,
    canvas,
    renderer: { dispose: () => told.push('renderer') } as unknown as WorldRenderer,
    cameraCtl: { dispose: () => told.push('camera') } as unknown as CameraController,
    disposeSession: () => told.push('session'),
  });
  const fresh = teardown();
  expect([fresh.isConnected, fresh === canvas, fresh.id, canvas.isConnected]).toEqual([
    true,
    false,
    'game',
    false,
  ]);
  expect(teardown()).toBe(fresh);
  expect(told).toEqual(['session', 'camera', 'renderer', 'app']);
});

it('hands the next entry a canvas the editor held only when the session lets the hold go first', () => {
  const tearDown = (release: boolean): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const hold = createEditorHold([document.createElement('div'), canvas]);
    // A handover holds the editor still until its world is torn down.
    hold.set(true);
    return createWorldTeardown({
      app: { destroy: () => {} } as unknown as Application,
      canvas,
      renderer: { dispose: () => {} } as unknown as WorldRenderer,
      cameraCtl: { dispose: () => {} } as unknown as CameraController,
      disposeSession: () => {
        if (release) hold.set(false);
      },
    })();
  };
  // The fresh canvas is a copy of the held one, so it would carry the hold on.
  expect([false, true].map((release) => tearDown(release).hasAttribute('inert'))).toEqual([true, false]);
});
