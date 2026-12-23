import { describe, expect, it } from 'vitest';
import { snapshotOf } from '../../../../world/test/support/snapshot.js';
import { createDotReplotGate, REPLOT_MIN_MS } from '../../../src/hud/minimap/replot-gate.js';

/**
 * A gate over a hand-cranked clock, driven the way the minimap drives it: one call per rendered frame,
 * against whatever snapshot the sim handed out that frame.
 */
function gateOver() {
  let clock = 1000;
  const claim = createDotReplotGate(() => clock);
  return {
    frame: (
      snapshot: ReturnType<typeof snapshotOf>,
      advanceMs = 0,
      viewer: number | null = null,
    ): boolean => {
      clock += advanceMs;
      return claim(snapshot, viewer);
    },
  };
}

describe('createDotReplotGate', () => {
  it('re-plots a held snapshot for another viewer seat, after the window', () => {
    const g = gateOver();
    const held = snapshotOf([]);
    expect(g.frame(held, 0, 0)).toBe(true);
    expect(g.frame(held, REPLOT_MIN_MS, 0)).toBe(false); // same seat: already plotted, however long held
    expect(g.frame(held, 0, 1)).toBe(true); // another seat: its dots differ
    expect(g.frame(held, REPLOT_MIN_MS / 2, 0)).toBe(false); // back inside the window: refused for now
    expect(g.frame(held, REPLOT_MIN_MS / 2, 0)).toBe(true); // and landed once it passed
  });

  it('refuses the rest of the window even though every frame brings a new snapshot', () => {
    const g = gateOver();
    g.frame(snapshotOf([]));
    const refused = [30, 30, 30].map((ms) => g.frame(snapshotOf([]), ms));
    expect(refused).toEqual([false, false, false]);
    expect(g.frame(snapshotOf([]), REPLOT_MIN_MS)).toBe(true);
  });
});
