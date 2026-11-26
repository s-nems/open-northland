import type { GroundWave } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { createDrawnWaves } from '../../../../src/entries/editor/view/waves.js';

/** Six cells across: twelve nodes a row. */
const NODE_WIDTH = 12;

/** Waves on the nodes (2, 2) and (9, 6) of a map whose node lifts are `lifts`, by node. */
async function waves(lifts: Map<number, number>) {
  const wave = (lift: number): GroundWave => ({
    x: 0,
    y: 0,
    lift,
    frames: [],
    phase: 0,
    source: {} as never,
  });
  const drawn: (readonly GroundWave[])[] = [];
  const view = createDrawnWaves(
    { setGroundWaves: (set) => drawn.push(set) },
    async () => ({
      waves: [],
      byPlacement: new Map([
        [0, wave(0)],
        [2, wave(0)],
      ]),
    }),
    { liftAtNode: (hx, hy) => lifts.get(hy * NODE_WIDTH + hx) ?? 0 },
    NODE_WIDTH,
  );
  // Placements as `hx, hy, type`: the second is no wave.
  await view.load({ types: ['wave', 'tree'], placements: [2, 2, 0, 5, 5, 1, 9, 6, 0] });
  return { view, drawn };
}

describe('the drawn shore waves', () => {
  it('draws the waves of the landscape', async () => {
    const { drawn } = await waves(new Map());
    expect(drawn.map((set) => set.length)).toEqual([2]);
  });

  it('gives the waves on changed ground their new lift and leaves the others', async () => {
    const lifts = new Map<number, number>();
    const { view, drawn } = await waves(lifts);
    lifts.set(2 * NODE_WIDTH + 2, 7);
    lifts.set(6 * NODE_WIDTH + 9, 3);
    // The cell (1, 1) holds the nodes (2..3, 2..3).
    view.groundChanged({ minCol: 1, maxCol: 1, minRow: 1, maxRow: 1 });
    expect(drawn[1]?.map((wave) => wave.lift)).toEqual([7, 0]);
  });

  it('follows a box of more nodes than the map has waves the same way', async () => {
    const lifts = new Map<number, number>();
    const { view, drawn } = await waves(lifts);
    lifts.set(2 * NODE_WIDTH + 2, 7);
    lifts.set(6 * NODE_WIDTH + 9, 3);
    view.groundChanged({ minCol: 0, maxCol: 4, minRow: 0, maxRow: 5 });
    expect(drawn[1]?.map((wave) => wave.lift)).toEqual([7, 3]);
    // A wave's quad reaches one cell: the columns 0 to 2 end at the node 7, short of the wave at 9.
    lifts.set(6 * NODE_WIDTH + 9, 5);
    view.groundChanged({ minCol: 0, maxCol: 2, minRow: 0, maxRow: 5 });
    expect(drawn).toHaveLength(2);
  });

  it('writes nothing where no wave stands or none moved', async () => {
    const { view, drawn } = await waves(new Map());
    view.groundChanged({ minCol: 0, maxCol: 5, minRow: 0, maxRow: 5 });
    expect(drawn).toHaveLength(1);
  });
});
