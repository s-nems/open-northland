import { IN_SET, NO_SHADE_EXCEPTION, OUT_OF_SET } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { countFixedByHand } from '../../src/layers/picks.js';

const WIDTH = 10;
const SET_SHADE = 40;

/** Hand-fixed lanes of a 10 x 10 map: cell (2, 3) picked, cell (7, 7) with its shade set. */
function lanes() {
  const picks = new Uint8Array(WIDTH * WIDTH);
  const shade = new Uint16Array(WIDTH * WIDTH).fill(NO_SHADE_EXCEPTION);
  picks[3 * WIDTH + 2] = IN_SET;
  shade[7 * WIDTH + 7] = SET_SHADE;
  return { picks, shade };
}

describe('the hand-fixed cells of „Rodzaje podłoża”', () => {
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
