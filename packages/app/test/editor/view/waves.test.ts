import type { GroundWave } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { createDrawnWaves } from '../../../src/editor/view/waves.js';

/** Six cells across: twelve nodes a row. */
const NODE_WIDTH = 12;

/** Waves on the nodes (2, 2) and (9, 6) of a map whose node lifts are `lifts`, by node, and a tree on
 *  (5, 5); `types` holds what stands on each node now. The loader makes a wave of each placement of
 *  type `wave` and counts the placements it is asked for. */
async function waves(lifts: Map<number, number>, types = new Map<number, string>()) {
  const wave = (lift: number): GroundWave => ({
    x: 0,
    y: 0,
    lift,
    frames: [],
    phase: 0,
    source: {} as never,
  });
  const drawn: (readonly GroundWave[])[] = [];
  const asked: number[] = [];
  const view = createDrawnWaves(
    {
      setGroundWaves: (set) => drawn.push(set),
      // The renderer draws a moved wave in the place of the one it replaces.
      moveGroundWaves: (moves) => drawn.push((drawn.at(-1) ?? []).map((wave) => moves.get(wave) ?? wave)),
    },
    async (objects) => {
      asked.push(objects.placements.length / 3);
      const byPlacement = new Map<number, GroundWave>();
      for (let at = 0; at * 3 < objects.placements.length; at++)
        if (objects.types[objects.placements[at * 3 + 2] ?? -1] === 'wave') byPlacement.set(at, wave(0));
      return { waves: [], byPlacement };
    },
    { liftAtNode: (hx, hy) => lifts.get(hy * NODE_WIDTH + hx) ?? 0 },
    NODE_WIDTH,
    {
      typeAt: (node) => types.get(node),
      levelAt: () => 0,
      isWave: (type) => type === 'wave',
    },
  );
  // Two bands of the landscape's list, placements as `hx, hy, type`: the second is no wave.
  await view.load([
    { types: ['wave', 'tree'], placements: [2, 2, 0, 5, 5, 1] },
    { types: ['wave'], placements: [9, 6, 0] },
  ]);
  return { view, drawn, asked };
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

  it('makes the wave placed and drops the wave taken away, asking the loader for those nodes alone', async () => {
    const types = new Map([
      [2 * NODE_WIDTH + 2, 'wave'],
      [5 * NODE_WIDTH + 5, 'tree'],
      [6 * NODE_WIDTH + 9, 'wave'],
    ]);
    const { view, drawn, asked } = await waves(new Map(), types);
    // The tree's node and an empty node change nothing.
    view.objectsChanged({ minHx: 5, maxHx: 5, minHy: 5, maxHy: 5 });
    view.objectsChanged({ minHx: 0, maxHx: 1, minHy: 0, maxHy: 1 });
    expect([drawn.length, asked]).toEqual([1, [2, 1]]);
    // A wave placed: the loader makes it alone.
    types.set(1 * NODE_WIDTH + 1, 'wave');
    view.objectsChanged({ minHx: 1, maxHx: 1, minHy: 1, maxHy: 1 });
    await new Promise((resolve) => setTimeout(resolve));
    expect([drawn.at(-1)?.length, asked]).toEqual([3, [2, 1, 1]]);
    // A wave taken away goes at once.
    types.delete(6 * NODE_WIDTH + 9);
    view.objectsChanged({ minHx: 9, maxHx: 9, minHy: 6, maxHy: 6 });
    expect([drawn.at(-1)?.length, asked]).toEqual([2, [2, 1, 1]]);
  });
});
