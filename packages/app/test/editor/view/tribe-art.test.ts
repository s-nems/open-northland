import { describe, expect, it } from 'vitest';
import { createTribeArt, createWorldGate } from '../../../src/editor/view/tribe-art.js';

const VIKING = 1;
const FRANK = 2;
const SARACEN = 4;

/** A grow per people that resolves when the test says so. */
function heldGrows() {
  const waiting = new Map<number, () => void>();
  return {
    grow: (tribe: number) =>
      new Promise<void>((resolve) => {
        waiting.set(tribe, resolve);
      }),
    growLooks: async () => false,
    finish(tribe: number) {
      waiting.get(tribe)?.();
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the view's art of the peoples", () => {
  it('loads a people the sheet lacks once however often it is asked, and asks again after a failure', async () => {
    const grown: number[] = [];
    let saracenFails = true;
    const art = createTribeArt(
      {
        grow: async (tribe) => {
          grown.push(tribe);
          if (tribe === SARACEN && saracenFails) throw new Error('no pages');
        },
        growLooks: async () => false,
      },
      [VIKING],
      () => {},
    );
    await Promise.all([art.ready([VIKING, FRANK]), art.ready([FRANK])]);
    // A people whose art fails still lets the world show, and is tried at the next ask.
    await art.ready([SARACEN]);
    saracenFails = false;
    await art.ready([FRANK, SARACEN]);
    await art.ready([SARACEN]);
    expect(grown).toEqual([FRANK, SARACEN, SARACEN]);
  });

  it('shows the newest world only, once its art is ready, and none after the view is gone', async () => {
    const grows = heldGrows();
    const shown: string[] = [];
    const gate = createWorldGate(
      createTribeArt(grows, [VIKING], () => {}),
      (world: string) => shown.push(world),
    );
    gate.arrive('with franks', [VIKING, FRANK], []);
    gate.arrive('later', [VIKING], []);
    await settled();
    grows.finish(FRANK);
    await settled();
    expect(shown).toEqual(['later']);

    gate.arrive('with saracens', [SARACEN], []);
    gate.close();
    grows.finish(SARACEN);
    await settled();
    expect(shown).toEqual(['later']);
  });

  it('keeps a world that fails to show from escaping as an unhandled rejection', async () => {
    const gate = createWorldGate(
      createTribeArt({ grow: async () => {}, growLooks: async () => false }, [VIKING], () => {}),
      () => {
        throw new Error('the view is gone');
      },
    );
    gate.arrive('world', [VIKING], []);
    await settled();
  });

  it('loads the building looks a world stands, and tells the renderer only when the sheet took new ones', async () => {
    const HALL_LOOK = 37;
    const asked: number[][] = [];
    let grew = 0;
    let fresh = true;
    const art = createTribeArt(
      {
        grow: async () => {},
        growLooks: async (looks) => {
          asked.push([...looks]);
          const bound = fresh;
          fresh = false;
          return bound;
        },
      },
      [VIKING],
      () => grew++,
    );
    await art.ready([VIKING], [HALL_LOOK]);
    await art.ready([VIKING], [HALL_LOOK]);
    expect(asked).toEqual([[HALL_LOOK], [HALL_LOOK]]);
    expect(grew).toBe(1);
  });
});
