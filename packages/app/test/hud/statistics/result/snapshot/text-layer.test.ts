import { afterEach, describe, expect, it, vi } from 'vitest';
import { FACE_WAIT_MS, waitUntil } from '../../../../../src/hud/statistics/result/snapshot/text-layer.js';

describe('snapshot text layer', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits through looks that stay unready, and gives up only after its limit', async () => {
    vi.useFakeTimers();
    let looks = 0;
    const late = waitUntil(() => ++looks > 20);
    await vi.runAllTimersAsync();
    expect(await late).toBe(true);
    expect(looks).toBe(21);

    const start = Date.now();
    const never = waitUntil(() => false);
    await vi.runAllTimersAsync();
    expect(await never).toBe(false);
    expect(Date.now() - start).toBeGreaterThanOrEqual(FACE_WAIT_MS);
  });
});
