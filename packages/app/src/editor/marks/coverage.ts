import type { MapNode } from '@open-northland/data';
import { rowReachLeft, rowReachRight } from '@open-northland/sim';
import type { NodeGrid, NodeRange } from '../layers/range.js';

/** The nodes of one row from column `from` to column `to`. */
export interface NodeRun {
  readonly hy: number;
  readonly from: number;
  readonly to: number;
}

/**
 * The nodes of the `nodes` lattice within `range` hexes of `centre`, row by row: the hexagon every rule
 * range tests, its edge included (the sim's `hexDistance`). A row the map cuts away has no run.
 */
export function areaRuns(centre: MapNode, range: number, nodes: NodeGrid): NodeRun[] {
  const runs: NodeRun[] = [];
  const last = Math.min(nodes.height - 1, centre.hy + range);
  for (let hy = Math.max(0, centre.hy - range); hy <= last; hy++) {
    const from = Math.max(0, rowReachLeft(centre, hy, range));
    const to = Math.min(nodes.width - 1, rowReachRight(centre, hy, range));
    if (from <= to) runs.push({ hy, from, to });
  }
  return runs;
}

/**
 * The nodes of the `nodes` lattice a square of half side `half` round `centre` covers: `half` nodes
 * either way on both axes, as the game lays a `setWeather` rectangle.
 */
export function squareRuns(centre: MapNode, half: number, nodes: NodeGrid): NodeRun[] {
  const from = Math.max(0, centre.hx - half);
  const to = Math.min(nodes.width - 1, centre.hx + half);
  if (from > to) return [];
  const runs: NodeRun[] = [];
  const last = Math.min(nodes.height - 1, centre.hy + half);
  for (let hy = Math.max(0, centre.hy - half); hy <= last; hy++) runs.push({ hy, from, to });
  return runs;
}

/** Whether node `(hx, hy)` lies in `runs`, which hold at most one run a row, keyed by row. */
export function covers(runs: ReadonlyMap<number, NodeRun>, hx: number, hy: number): boolean {
  const run = runs.get(hy);
  return run !== undefined && hx >= run.from && hx <= run.to;
}

/** The box of the nodes `runs` hold; null for none. */
export function runsBox(runs: readonly NodeRun[]): NodeRange | null {
  const first = runs[0];
  const last = runs.at(-1);
  if (first === undefined || last === undefined) return null;
  let x0 = first.from;
  let x1 = first.to;
  for (const run of runs) {
    x0 = Math.min(x0, run.from);
    x1 = Math.max(x1, run.to);
  }
  return { x0, x1, y0: first.hy, y1: last.hy };
}
