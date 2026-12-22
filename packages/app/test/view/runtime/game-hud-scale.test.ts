import { describe, expect, it, vi } from 'vitest';
import { createGameHudScaleCoordinator } from '../../../src/view/runtime/game-hud-scale.js';

function target(apply: (scale: number) => Promise<void> = async () => undefined) {
  return { setUiScale: vi.fn(apply) };
}

describe('createGameHudScaleCoordinator', () => {
  it('moves every HUD target to the new scale', async () => {
    const targets = [target(), target(), target()];
    const coordinator = createGameHudScaleCoordinator({
      initialScale: 1,
      targets,
      onError: vi.fn(),
    });

    await expect(coordinator.request(1.25)).resolves.toBe(true);

    for (const item of targets) expect(item.setUiScale).toHaveBeenCalledWith(1.25);
    expect(coordinator.currentScale()).toBe(1.25);
  });

  it('rolls every target back when one replacement fails', async () => {
    const first = target();
    const failing = target(async (scale) => {
      if (scale === 1.25) throw new Error('GPU allocation failed');
    });
    const last = target();
    const onError = vi.fn();
    const coordinator = createGameHudScaleCoordinator({
      initialScale: 1,
      targets: [first, failing, last],
      onError,
    });

    await expect(coordinator.request(1.25)).resolves.toBe(false);

    // Fail-fast forward pass: the target after the failure is never moved; every target rolls back.
    expect(first.setUiScale.mock.calls.map(([scale]) => scale)).toEqual([1.25, 1]);
    expect(failing.setUiScale.mock.calls.map(([scale]) => scale)).toEqual([1.25, 1]);
    expect(last.setUiScale.mock.calls.map(([scale]) => scale)).toEqual([1]);
    expect(coordinator.currentScale()).toBe(1);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('applies targets one at a time in mount order, so stage stacking survives a rebuild', async () => {
    const order: string[] = [];
    let inFlight = 0;
    const tracked = (name: string) =>
      target(async () => {
        expect(inFlight).toBe(0); // sequential: no target starts while another is mid-remount
        inFlight++;
        await Promise.resolve();
        inFlight--;
        order.push(name);
      });
    const coordinator = createGameHudScaleCoordinator({
      initialScale: 1,
      targets: [tracked('toolPanel'), tracked('minimap'), tracked('controls')],
      onError: vi.fn(),
    });

    await expect(coordinator.request(1.25)).resolves.toBe(true);

    expect(order).toEqual(['toolPanel', 'minimap', 'controls']);
  });
});
