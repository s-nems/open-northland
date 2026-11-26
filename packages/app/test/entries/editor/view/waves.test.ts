import type { GroundWave } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { createDrawnWaves } from '../../../../src/entries/editor/view/waves.js';

/** Six cells across: twelve nodes a row. */
const NODE_WIDTH = 12;

/** Waves on the nodes (2, 2) and (9, 6) of a map whose node lifts are `lifts`, by node, and a tree on
 *  (5, 5); `types` holds what stands on each node now. */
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
  const lists: number[] = [];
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
    {
      typeAt: (node) => types.get(node),
      isWave: (type) => type === 'wave',
      list: () => {
        lists.push(types.size);
        return { types: ['wave', 'tree'], placements: [2, 2, 0, 5, 5, 1, 9, 6, 0] };
      },
    },
  );
  // Placements as `hx, hy, type`: the second is no wave.
  await view.load({ types: ['wave', 'tree'], placements: [2, 2, 0, 5, 5, 1, 9, 6, 0] });
  return { view, drawn, lists };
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

  it('draws the landscape’s waves again where a wave came or went, and only there', async () => {
    const types = new Map([[5 * NODE_WIDTH + 5, 'tree']]);
    const { view, drawn, lists } = await waves(new Map(), types);
    // The tree's node, and a node holding nothing.
    view.objectsChanged({ minHx: 5, maxHx: 5, minHy: 5, maxHy: 5 });
    view.objectsChanged({ minHx: 0, maxHx: 1, minHy: 0, maxHy: 1 });
    expect(lists).toEqual([]);
    // A wave placed, and a drawn wave taken away.
    types.set(1 * NODE_WIDTH + 1, 'wave');
    view.objectsChanged({ minHx: 1, maxHx: 1, minHy: 1, maxHy: 1 });
    view.objectsChanged({ minHx: 9, maxHx: 9, minHy: 6, maxHy: 6 });
    expect(lists).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve));
    expect(drawn).toHaveLength(2);
  });
});
