import { describe, expect, it } from 'vitest';
import { createSurroundingsLayer } from '../../../../src/entries/editor/layers/surroundings.js';

describe('„Okolice startów”', () => {
  it('draws the starts whose ground reaches the box, and keeps their numbers for the next draw', () => {
    const layer = createSurroundingsLayer((hx, hy) => ({ x: hx * 10, y: hy * 10 }));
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
});
