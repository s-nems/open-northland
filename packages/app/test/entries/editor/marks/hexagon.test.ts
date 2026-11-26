import { describe, expect, it } from 'vitest';
import { type DashTarget, dashedOutline } from '../../../../src/entries/editor/marks/hexagon.js';

/** The dashes laid on it, each as `[x0, y0, x1, y1]`. */
function dashesOf(lay: (target: DashTarget) => void): number[][] {
  const dashes: number[][] = [];
  lay({
    moveTo: (x, y) => dashes.push([x, y]),
    lineTo: (x, y) => dashes.at(-1)?.push(x, y),
  });
  return dashes;
}

describe('a dashed outline', () => {
  const square = [0, 0, 100, 0, 100, 100, 0, 100];
  const DASH = 10;
  const GAP = 5;

  it('lays only what of the dashes lies inside a box, each where the whole outline lays it', () => {
    const whole = dashesOf((target) => dashedOutline(target, square, DASH, GAP));
    const box = { minX: 20, maxX: 50, minY: -1, maxY: 1 };
    const shown = dashesOf((target) => dashedOutline(target, square, DASH, GAP, box));
    // The top edge's dashes that touch x 20 to 50, cut to it, and none of the other edges.
    expect(shown).toEqual([
      [20, 0, 25, 0],
      [30, 0, 40, 0],
      [45, 0, 50, 0],
    ]);
    for (const dash of [
      [15, 0, 25, 0],
      [30, 0, 40, 0],
      [45, 0, 55, 0],
    ])
      expect(whole).toContainEqual(dash);
  });
});
