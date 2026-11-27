import { IN_SET, NO_SHADE_EXCEPTION, OUT_OF_SET } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { countFixedByHand, createPicksLayer } from '../../../../src/entries/editor/layers/picks.js';

const WIDTH = 10;
const SET_SHADE = 40;
const FLAT = { width: WIDTH, height: WIDTH, liftAt: () => 0 };

/** Hand-fixed lanes of a 10 x 10 map: cell (2, 3) picked, cell (7, 7) with its shade set. */
function lanes() {
  const picks = new Uint8Array(WIDTH * WIDTH);
  const shade = new Uint16Array(WIDTH * WIDTH).fill(NO_SHADE_EXCEPTION);
  picks[3 * WIDTH + 2] = IN_SET;
  shade[7 * WIDTH + 7] = SET_SHADE;
  return { picks, shade };
}

describe('the hand-fixed cells of „Rodzaje podłoża”', () => {
  it('dots only the cells of the range a pick or a shade fixed, in the middle of each, sized for the zoom', () => {
    const layer = createPicksLayer(FLAT, lanes());
    const dots = () => {
      const bounds = layer.container.getLocalBounds();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, width: bounds.width };
    };
    layer.draw({ c0: 0, c1: 4, r0: 0, r1: 4 }, 1);
    // The middle of the cell (2, 3), an odd row: its vertex at (2 * 68 + 34, 3 * 38), half a cell east
    // and half a row down.
    expect(dots().x).toBeCloseTo(2 * 68 + 34 + 17);
    expect(dots().y).toBeCloseTo(3 * 38 + 19);
    const near = dots().width;
    layer.draw({ c0: 0, c1: 4, r0: 0, r1: 4 }, 2);
    expect(dots().width).toBeCloseTo(near / 2);
    layer.draw({ c0: 5, c1: 9, r0: 5, r1: 9 }, 1);
    expect(dots().x).toBeCloseTo(7 * 68 + 34 + 17);
    layer.draw({ c0: 0, c1: 1, r0: 0, r1: 1 }, 1);
    expect(layer.container.getLocalBounds().width).toBe(0);
    layer.dispose();
  });

  it('counts the cells fixed by hand from the changes it is told, not a pass over the map', () => {
    const fixed = lanes();
    const count = countFixedByHand(fixed, WIDTH);
    expect(count.any()).toBe(true);
    fixed.picks[3 * WIDTH + 2] = OUT_OF_SET;
    count.changed({ minCol: 2, maxCol: 2, minRow: 3, maxRow: 3 });
    expect(count.any()).toBe(true);
    fixed.shade[7 * WIDTH + 7] = NO_SHADE_EXCEPTION;
    // A change told elsewhere leaves the cell's count as it was.
    count.changed({ minCol: 0, maxCol: 1, minRow: 0, maxRow: 1 });
    expect(count.any()).toBe(true);
    count.changed({ minCol: 6, maxCol: 8, minRow: 6, maxRow: 8 });
    expect(count.any()).toBe(false);
    fixed.picks[0] = IN_SET;
    count.changed({ minCol: 0, maxCol: 0, minRow: 0, maxRow: 0 });
    expect(count.any()).toBe(true);
  });
});
