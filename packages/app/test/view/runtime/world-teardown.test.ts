// @vitest-environment jsdom
import type { WorldRenderer } from '@open-northland/render';
import type { Application } from 'pixi.js';
import { expect, it } from 'vitest';
import type { CameraController } from '../../../src/view/camera/index.js';
import { createWorldTeardown } from '../../../src/view/runtime/world-teardown.js';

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
