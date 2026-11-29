import { describe, expect, it } from 'vitest';
import { createTribeArt } from '../../../../src/entries/editor/view/tribe-art.js';

const VIKING = 1;
const FRANK = 2;
const SARACEN = 4;

describe("the view's art of the peoples", () => {
  it('loads a people the sheet lacks once, however often it is asked, and waits for nothing loaded', async () => {
    const grown: number[] = [];
    const art = createTribeArt(
      {
        grow: async (tribe) => {
          grown.push(tribe);
          if (tribe === SARACEN) throw new Error('no pages');
        },
      },
      [VIKING],
    );
    await Promise.all([art.ready([VIKING, FRANK]), art.ready([FRANK])]);
    // A people whose art fails still lets the world show.
    await art.ready([SARACEN]);
    await art.ready([FRANK, SARACEN]);
    expect(grown).toEqual([FRANK, SARACEN]);
  });
});
