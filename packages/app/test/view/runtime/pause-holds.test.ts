import { describe, expect, it } from 'vitest';
import { createPauseHolds } from '../../../src/view/runtime/pause-holds.js';

describe('createPauseHolds', () => {
  it('forces the seam on the first hold and releases it on the last, whichever owner leaves', () => {
    const calls: string[] = [];
    const holds = createPauseHolds(
      {
        forcePause: () => calls.push('force'),
        releaseForcedPause: () => calls.push('release'),
      },
      true,
    );
    holds.hold('mission');
    holds.hold('menu');
    holds.release('menu');
    expect(calls).toEqual(['force']);
    holds.release('mission');
    expect(calls).toEqual(['force', 'release']);
  });

  it('never refuses a press over a shared clock, which its holds do not stop', () => {
    const holds = createPauseHolds(
      { forcePause: () => undefined, releaseForcedPause: () => undefined },
      false,
    );
    holds.hold('menu');
    expect(holds.isHeld()).toBe(false);
  });
});
