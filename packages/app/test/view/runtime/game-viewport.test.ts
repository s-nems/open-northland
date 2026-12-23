import type { Camera } from '@open-northland/render';
import { uiScaleFor } from '@open-northland/ui/layout/ui-scale';
import { describe, expect, it } from 'vitest';
import {
  createGameViewportCoordinator,
  HUD_RESIZE_SETTLE_MS,
} from '../../../src/view/runtime/game-viewport.js';

/** A 4K display, tall enough that every test viewport below bounds the scale by itself. */
const DISPLAY_HEIGHT = 2160;
const scaleAt = (viewportWidth: number, viewportHeight: number, factor?: number) =>
  uiScaleFor({ displayHeight: DISPLAY_HEIGHT, viewportWidth, viewportHeight }, factor);

function harness(
  pinnedUiScale: number | null = null,
  applyScale: (scale: number) => Promise<boolean> = async () => true,
) {
  let camera: Camera = { offsetX: 100, offsetY: 50, scale: 2 };
  let activeScale = pinnedUiScale ?? scaleAt(800, 600);
  const cameras: Camera[] = [];
  const scales: number[] = [];
  const viewport = createGameViewportCoordinator({
    initialWidth: 800,
    initialHeight: 600,
    initialDisplayHeight: DISPLAY_HEIGHT,
    initialUiScaleFactor: 1,
    pinnedUiScale,
    camera: () => camera,
    setCamera: (next) => {
      camera = next;
      cameras.push(next);
    },
    currentUiScale: () => activeScale,
    requestUiScale: async (scale) => {
      scales.push(scale);
      const applied = await applyScale(scale);
      if (applied) activeScale = scale;
      return applied;
    },
  });
  return { viewport, cameras, scales };
}

describe('createGameViewportCoordinator', () => {
  it('recentres the camera and requests a changed responsive scale', () => {
    const { viewport, cameras, scales } = harness();
    expect(viewport.effectiveUiScale()).toBe(scaleAt(800, 600));

    viewport.sync(1200, 900, DISPLAY_HEIGHT, 0);

    expect(cameras).toEqual([{ offsetX: 300, offsetY: 200, scale: 2 }]);
    expect(scales).toHaveLength(0);
    viewport.sync(1200, 900, DISPLAY_HEIGHT, HUD_RESIZE_SETTLE_MS);
    expect(scales).toEqual([scaleAt(1200, 900)]);
    expect(viewport.effectiveUiScale()).toBe(scaleAt(1200, 900));
  });

  it('settles a resize burst into one HUD scale request while reframing every size', () => {
    const { viewport, cameras, scales } = harness();

    viewport.sync(810, 610, DISPLAY_HEIGHT, 0);
    viewport.sync(810, 610, DISPLAY_HEIGHT, 30);
    viewport.sync(820, 620, DISPLAY_HEIGHT, 60);
    viewport.sync(820, 620, DISPLAY_HEIGHT, 90);
    viewport.sync(830, 630, DISPLAY_HEIGHT, 120);

    expect(cameras).toHaveLength(3);
    expect(scales).toHaveLength(0);

    viewport.sync(830, 630, DISPLAY_HEIGHT, 120 + HUD_RESIZE_SETTLE_MS - 1);
    expect(scales).toHaveLength(0);
    viewport.sync(830, 630, DISPLAY_HEIGHT, 120 + HUD_RESIZE_SETTLE_MS);

    expect(scales).toEqual([scaleAt(830, 630)]);
  });

  it('restores the current scale when a newer resize reverses an active request', async () => {
    let finishFirst: ((applied: boolean) => void) | undefined;
    const { viewport, scales } = harness(null, () => {
      if (finishFirst !== undefined) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => {
        finishFirst = resolve;
      });
    });

    viewport.sync(1200, 900, DISPLAY_HEIGHT, 0);
    viewport.sync(1200, 900, DISPLAY_HEIGHT, HUD_RESIZE_SETTLE_MS);
    viewport.sync(800, 600, DISPLAY_HEIGHT, HUD_RESIZE_SETTLE_MS + 1);
    viewport.sync(800, 600, DISPLAY_HEIGHT, HUD_RESIZE_SETTLE_MS * 2 + 1);

    expect(scales).toEqual([scaleAt(1200, 900), scaleAt(800, 600)]);
    finishFirst?.(true);
    await Promise.resolve();
  });

  it('rolls back the factor when an explicit scale request rejects', async () => {
    const { viewport } = harness(null, async () => {
      throw new Error('context lost');
    });

    await expect(viewport.setUiScaleFactor(1.2)).resolves.toBe(false);
    expect(viewport.uiScaleFactor()).toBe(1);
  });
});
