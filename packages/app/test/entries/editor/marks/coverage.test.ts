import { hexDistanceBetween } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { areaRuns, type NodeRun, squareRuns } from '../../../../src/entries/editor/marks/coverage.js';

const NODES = { width: 40, height: 30 };

/** Every node of `runs`, as `hx,hy`. */
const nodesOf = (runs: readonly NodeRun[]) =>
  runs.flatMap(({ hy, from, to }) => Array.from({ length: to - from + 1 }, (_, at) => `${from + at},${hy}`));
/** Every node of the lattice within `range` hexes of the centre. */
function within(hx: number, hy: number, range: number): string[] {
  const found: string[] = [];
  for (let y = 0; y < NODES.height; y++)
    for (let x = 0; x < NODES.width; x++)
      if (hexDistanceBetween(hx, hy, x, y) <= range) found.push(`${x},${y}`);
  return found;
}

describe('the nodes a place covers', () => {
  it('covers exactly the nodes a rule range takes, round centres on even and odd rows', () => {
    for (const [hx, hy] of [
      [20, 14],
      [20, 15],
    ] as const)
      for (const range of [0, 1, 2, 5])
        expect(nodesOf(areaRuns({ hx, hy }, range, NODES))).toEqual(within(hx, hy, range));
  });

  it('cuts an area at the edge of the map', () => {
    const runs = areaRuns({ hx: 1, hy: 0 }, 3, NODES);
    expect(runs[0]).toEqual({ hy: 0, from: 0, to: 4 });
    expect(nodesOf(runs)).toEqual(within(1, 0, 3));
  });

  it('covers a square of half side h as the 2h + 1 nodes either way the weather takes, cut at the edge', () => {
    expect(squareRuns({ hx: 10, hy: 10 }, 2, NODES)).toEqual(
      [8, 9, 10, 11, 12].map((hy) => ({ hy, from: 8, to: 12 })),
    );
    expect(squareRuns({ hx: 0, hy: 29 }, 1, NODES)).toEqual([
      { hy: 28, from: 0, to: 1 },
      { hy: 29, from: 0, to: 1 },
    ]);
  });
});
