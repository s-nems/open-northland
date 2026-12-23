import { describe, expect, it } from 'vitest';
import { createSurroundingsLayer } from '../../src/layers/surroundings.js';

describe('„Okolice startów”', () => {
  it("ends the wash and the line at the map's edge for a start near it", () => {
    const map = { minX: 0, maxX: 1000, minY: 0, maxY: 1000 };
    const layer = createSurroundingsLayer((hx, hy) => ({ x: hx * 10, y: hy * 10 }), map);
    layer.draw([{ seat: 0, hx: 5, hy: 5, colour: 0xff0000 }], 1, {
      minX: -500,
      maxX: 1500,
      minY: -500,
      maxY: 1500,
    });
    // The line's stroke reaches half its width past where it is cut, a fraction more on a diagonal.
    const STROKE_HALF = 3;
    const inside = (bounds: { minX: number; minY: number }) =>
      bounds.minX >= map.minX - STROKE_HALF && bounds.minY >= map.minY - STROKE_HALF;
    expect(inside(layer.wash.getLocalBounds())).toBe(true);
    expect(inside(layer.marks.children[0]?.getLocalBounds() ?? { minX: -1, minY: -1 })).toBe(true);
  });
});
