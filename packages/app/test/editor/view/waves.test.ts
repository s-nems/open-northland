import type { GroundWaveRows, Viewport } from '@open-northland/render';
import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render';
import { describe, expect, it } from 'vitest';
import { createDrawnWaves } from '../../../src/editor/view/waves.js';

/** Six cells across: twelve nodes a row. */
const NODE_WIDTH = 12;

interface DrawnWave {
  readonly x: number;
  readonly y: number;
  lift: number;
}

const inside = (box: Viewport, wave: DrawnWave): boolean =>
  wave.x >= box.minX && wave.x <= box.maxX && wave.y >= box.minY && wave.y <= box.maxY;

/** The anchor of node `(hx, hy)`. */
const at = (hx: number, hy: number) => ({ x: halfCellToScreenX(hx, hy), y: halfCellToScreenY(hy) });

/** Waves on the nodes (2, 2) and (9, 6) of a map whose node lifts are `lifts`, by node, and a tree on
 *  (5, 5); `types` holds what stands on each node now. The loader makes a wave of each placement of
 *  type `wave` and counts the placements it is asked for; the surface keeps the waves in draw order, as
 *  the renderer's wave layer does. */
async function waves(
  lifts: Map<number, number>,
  types = new Map<number, string>(),
  failing = { changes: 0 },
) {
  const drawn: DrawnWave[] = [];
  const writes: string[] = [];
  const asked: number[] = [];
  const push = (rows: GroundWaveRows): void => {
    for (let i = 0; i < rows.count; i++)
      drawn.push({ x: rows.x[i] ?? 0, y: rows.y[i] ?? 0, lift: rows.lift[i] ?? 0 });
  };
  const liftAt = (hx: number, hy: number): number => lifts.get(hy * NODE_WIDTH + hx) ?? 0;
  const view = createDrawnWaves(
    {
      setGroundWaveRows: (lists) => {
        writes.push('set');
        drawn.length = 0;
        for (const rows of lists) push(rows);
      },
      changeGroundWaves: (box, added) => {
        if (failing.changes-- > 0) throw new Error('the surface lost its waves');
        writes.push('change');
        const kept = drawn.filter((wave) => !inside(box, wave));
        drawn.length = 0;
        drawn.push(...kept);
        push(added);
      },
      reliftGroundWaves: (box, lift) => {
        writes.push('relift');
        for (const wave of drawn) if (inside(box, wave)) wave.lift = lift(wave.x, wave.y);
      },
    },
    async (objects, keep) => {
      asked.push(objects.placements.length / 3);
      // The art loads before the waves are made.
      await Promise.resolve();
      const rows = { x: [] as number[], y: [] as number[], lift: [] as number[] };
      for (let placement = 0; placement * 3 < objects.placements.length; placement++) {
        const [hx = 0, hy = 0, type = -1] = objects.placements.slice(placement * 3, placement * 3 + 3);
        if (objects.types[type] !== 'wave' || keep?.(placement) === false) continue;
        const anchor = at(hx, hy);
        rows.x.push(anchor.x);
        rows.y.push(anchor.y);
        rows.lift.push(liftAt(hx, hy));
      }
      const count = rows.x.length;
      return { count, ...rows, phase: rows.x.map(() => 0), look: rows.x.map(() => 0), looks: [] };
    },
    { liftAtNode: liftAt },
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
  return { view, drawn, writes, asked };
}

describe('the drawn shore waves', () => {
  it('draws the waves of the landscape', async () => {
    const { drawn } = await waves(new Map());
    expect(drawn).toEqual([
      { ...at(2, 2), lift: 0 },
      { ...at(9, 6), lift: 0 },
    ]);
  });

  it('gives the waves on changed ground their new lift and leaves the others', async () => {
    const lifts = new Map<number, number>();
    const { view, drawn } = await waves(lifts);
    lifts.set(2 * NODE_WIDTH + 2, 7);
    lifts.set(6 * NODE_WIDTH + 9, 3);
    // The cell (1, 1) holds the nodes (2..3, 2..3).
    view.groundChanged({ minCol: 1, maxCol: 1, minRow: 1, maxRow: 1 });
    expect(drawn.map((wave) => wave.lift)).toEqual([7, 0]);
  });

  it("lifts the waves a quad's reach from the changed cells and no further", async () => {
    const lifts = new Map<number, number>();
    const { view, drawn } = await waves(lifts);
    lifts.set(2 * NODE_WIDTH + 2, 7);
    lifts.set(6 * NODE_WIDTH + 9, 3);
    view.groundChanged({ minCol: 0, maxCol: 4, minRow: 0, maxRow: 5 });
    expect(drawn.map((wave) => wave.lift)).toEqual([7, 3]);
    // A wave's quad reaches one cell: the columns 0 to 2 end at the node 7, short of the wave at 9.
    lifts.set(6 * NODE_WIDTH + 9, 5);
    view.groundChanged({ minCol: 0, maxCol: 2, minRow: 0, maxRow: 5 });
    expect(drawn.map((wave) => wave.lift)).toEqual([7, 3]);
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
    expect([drawn.length, asked]).toEqual([2, [2, 1]]);
    // A wave placed: the loader makes it alone, drawn after the others.
    types.set(1 * NODE_WIDTH + 1, 'wave');
    view.objectsChanged({ minHx: 1, maxHx: 1, minHy: 1, maxHy: 1 });
    await new Promise((resolve) => setTimeout(resolve));
    expect([drawn.at(-1), asked]).toEqual([{ ...at(1, 1), lift: 0 }, [2, 1, 1]]);
    // A wave taken away goes at once.
    types.delete(6 * NODE_WIDTH + 9);
    view.objectsChanged({ minHx: 9, maxHx: 9, minHy: 6, maxHy: 6 });
    expect([drawn, asked]).toEqual([
      [
        { ...at(2, 2), lift: 0 },
        { ...at(1, 1), lift: 0 },
      ],
      [2, 1, 1],
    ]);
  });

  it('draws a later edit over the nodes of one whose draw threw', async () => {
    const types = new Map([[2 * NODE_WIDTH + 2, 'wave']]);
    const failing = { changes: 0 };
    const { view, drawn } = await waves(new Map(), types, failing);
    types.set(1 * NODE_WIDTH + 1, 'wave');
    failing.changes = 1;
    view.objectsChanged({ minHx: 1, maxHx: 1, minHy: 1, maxHy: 1 });
    await new Promise((resolve) => setTimeout(resolve));
    expect(drawn).not.toContainEqual({ ...at(1, 1), lift: 0 });
    view.objectsChanged({ minHx: 1, maxHx: 1, minHy: 1, maxHy: 1 });
    await new Promise((resolve) => setTimeout(resolve));
    expect(drawn).toContainEqual({ ...at(1, 1), lift: 0 });
  });

  it('ends as the final landscape draws it, whatever order the art of the edits loads in', async () => {
    /** Nodes down the map, and the edits and turns of a run. */
    const NODE_HEIGHT = 10;
    const STEPS = 40;
    const RUNS = 100;
    const KINDS = ['wave', 'foam', 'tree', undefined] as const;
    for (let seed = 1; seed <= RUNS; seed++) {
      let state = seed;
      /** A seeded integer below `below` (mulberry32). */
      const random = (below: number): number => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) % below;
      };
      const types = new Map<number, string>();
      const lifts = new Map<number, number>();
      const liftAt = (hx: number, hy: number): number => lifts.get(hy * NODE_WIDTH + hx) ?? 0;
      const drawn: { readonly x: number; readonly y: number; lift: number; readonly look: number }[] = [];
      /** The loads whose art has not come yet, each making its rows once it comes. */
      const waiting: (() => void)[] = [];
      const view = createDrawnWaves(
        {
          setGroundWaveRows: () => {},
          changeGroundWaves: (box, added) => {
            const kept = drawn.filter((wave) => !inside(box, wave));
            drawn.length = 0;
            drawn.push(...kept);
            for (let i = 0; i < added.count; i++)
              drawn.push({
                x: added.x[i] ?? 0,
                y: added.y[i] ?? 0,
                lift: added.lift[i] ?? 0,
                look: added.look[i] ?? -1,
              });
          },
          reliftGroundWaves: (box, lift) => {
            for (const wave of drawn) if (inside(box, wave)) wave.lift = lift(wave.x, wave.y);
          },
        },
        (objects, keep) =>
          new Promise((resolve) =>
            waiting.push(() => {
              const rows = {
                x: [] as number[],
                y: [] as number[],
                lift: [] as number[],
                look: [] as number[],
              };
              for (let placement = 0; placement * 3 < objects.placements.length; placement++) {
                const [hx = 0, hy = 0, type = -1] = objects.placements.slice(
                  placement * 3,
                  placement * 3 + 3,
                );
                if (keep?.(placement) === false) continue;
                const anchor = at(hx, hy);
                rows.x.push(anchor.x);
                rows.y.push(anchor.y);
                rows.lift.push(liftAt(hx, hy));
                rows.look.push(KINDS.indexOf(objects.types[type] as (typeof KINDS)[number]));
              }
              resolve({ count: rows.x.length, ...rows, phase: rows.x.map(() => 0), looks: [] });
            }),
          ),
        { liftAtNode: liftAt },
        NODE_WIDTH,
        { typeAt: (node) => types.get(node), levelAt: () => 0, isWave: (type) => type !== 'tree' },
      );
      const settle = () => new Promise((resolve) => setTimeout(resolve));
      for (let step = 0; step < STEPS; step++) {
        const turn = random(3);
        if (turn === 0 && waiting.length > 0) {
          // The art of one waiting load comes.
          waiting.splice(random(waiting.length), 1)[0]?.();
          await settle();
        } else if (turn === 1) {
          // The heights of a cell change.
          const col = random(NODE_WIDTH / 2);
          const row = random(NODE_HEIGHT / 2);
          for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ] as const)
            lifts.set((2 * row + dy) * NODE_WIDTH + 2 * col + dx, random(9));
          view.groundChanged({ minCol: col, maxCol: col, minRow: row, maxRow: row });
        } else {
          // Objects change in a box of up to three nodes a side.
          const minHx = random(NODE_WIDTH - 2);
          const minHy = random(NODE_HEIGHT - 2);
          const box = { minHx, minHy, maxHx: minHx + random(3), maxHy: minHy + random(3) };
          for (let hy = box.minHy; hy <= box.maxHy; hy++)
            for (let hx = box.minHx; hx <= box.maxHx; hx++) {
              const kind = KINDS[random(KINDS.length)];
              if (kind === undefined) types.delete(hy * NODE_WIDTH + hx);
              else types.set(hy * NODE_WIDTH + hx, kind);
            }
          view.objectsChanged(box);
        }
      }
      while (waiting.length > 0) {
        waiting.splice(random(waiting.length), 1)[0]?.();
        await settle();
      }
      const whole = [...types]
        .filter(([, type]) => type !== 'tree')
        .map(([node, type]) => {
          const [hx, hy] = [node % NODE_WIDTH, Math.floor(node / NODE_WIDTH)];
          return { ...at(hx, hy), lift: liftAt(hx, hy), look: KINDS.indexOf(type as (typeof KINDS)[number]) };
        });
      const order = (a: { x: number; y: number }, b: { x: number; y: number }) => a.y - b.y || a.x - b.x;
      expect([seed, [...drawn].sort(order)]).toEqual([seed, whole.sort(order)]);
    }
  });

  it('leaves out a wave whose node changed again while its art loaded', async () => {
    const types = new Map([[2 * NODE_WIDTH + 2, 'wave']]);
    const { view, drawn } = await waves(new Map(), types);
    types.set(3 * NODE_WIDTH + 3, 'wave');
    view.objectsChanged({ minHx: 3, maxHx: 3, minHy: 3, maxHy: 3 });
    types.set(3 * NODE_WIDTH + 3, 'tree');
    await new Promise((resolve) => setTimeout(resolve));
    expect(drawn).toEqual([
      { ...at(2, 2), lift: 0 },
      { ...at(9, 6), lift: 0 },
    ]);
  });
});
