import { describe, expect, it } from 'vitest';
import { createSurroundingsLayer } from '../../../../src/entries/editor/layers/surroundings.js';

describe('„Okolice startów”', () => {
  it('draws the starts whose ground reaches the box, and keeps their numbers for the next draw', () => {
    const map = { minX: 0, maxX: 16 * 1000, minY: 0, maxY: 1000 };
    const layer = createSurroundingsLayer((hx, hy) => ({ x: hx * 10, y: hy * 10 }), map);
    const starts = Array.from({ length: 16 }, (_, seat) => ({
      seat,
      hx: 100 * seat,
      hy: 50,
      colour: 0xff0000,
    }));
    const badges = layer.marks.children[1];
    layer.draw(starts, 1, { minX: 0, maxX: 16 * 1000, minY: 0, maxY: 1000 });
    const made = [...(badges?.children ?? [])];
    expect(made.filter((badge) => badge.visible)).toHaveLength(16);
    layer.draw(starts, 2, { minX: 0, maxX: 10, minY: 490, maxY: 510 });
    expect(badges?.children).toEqual(made);
    expect(made.filter((badge) => badge.visible)).toHaveLength(1);
  });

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

  it("numbers a start once, in its middle, and leaves the number to the Gracze stage's own mark", () => {
    const map = { minX: 0, maxX: 2000, minY: 0, maxY: 2000 };
    const layer = createSurroundingsLayer((hx, hy) => ({ x: hx * 10, y: hy * 10 }), map);
    layer.draw([{ seat: 3, hx: 100, hy: 100, colour: 0xff0000 }], 1, map);
    const badges = layer.marks.children[1];
    const badge = badges?.children[0];
    expect([badge?.position.x, badge?.position.y]).toEqual([1000, 1000]);
    layer.numbered(false);
    expect(badges?.visible).toBe(false);
  });
});
