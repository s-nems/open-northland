import {
  HALF_CELLS_PER_CELL,
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
} from '@open-northland/data';
import type { Seat } from '@open-northland/data/map-format';
import { type EditorTerrain, NO_OBJECT } from '../model/index.js';
import { START_SURROUNDINGS_HEXES } from './kits.js';
import { nodesWithin, type StartNode } from './placing.js';
import type { Start } from './start-units.js';

/** How far round its headquarters „Porównanie startów” measures a start, in hexes: the start's
 *  surroundings, which „Okolice startów” rings. An editor design value. */
export const COMPARISON_RADIUS_HEXES = START_SURROUNDINGS_HEXES;

/** The nodes of the half-cell lattice one cell covers. */
const NODES_PER_CELL = HALF_CELLS_PER_CELL * HALF_CELLS_PER_CELL;
/** The largest visit stamp before the walk's marks are cleared. */
const MAX_STAMP = 0xffff_ffff;

/** What a start holds: its people, its buildings, the headquarters among them, and the goods their
 *  stock holds. */
export interface StartContents {
  readonly people: number;
  readonly buildings: number;
  readonly goods: number;
}

/** What `start` holds, as its detail lists it. */
export function startContents(start: Start): StartContents {
  let people = 0;
  let buildings = 0;
  let goods = 0;
  for (const unit of start.units) {
    if (unit.kind === 'person') people++;
    if (unit.kind !== 'building') continue;
    buildings++;
    for (const row of unit.stock ?? []) goods += row.count;
  }
  return { people, buildings, goods };
}

/** What a landscape object is to the comparison: a tree, or so many units of stone or of a deposit's
 *  good. */
export type MeasuredObject =
  | { readonly column: 'trees' }
  | { readonly column: 'stone'; readonly units: number }
  | { readonly column: 'deposits'; readonly good: string; readonly units: number };

/** What the landscape object named `name` at `level` is to the comparison; undefined for one it leaves
 *  out. */
export type ObjectMeasure = (name: string, level: number) => MeasuredObject | undefined;

/** What lies within {@link COMPARISON_RADIUS_HEXES} of a start. */
export interface Surroundings {
  /** The ground a building's walls may stand on, in cells. */
  readonly room: number;
  readonly trees: number;
  readonly stone: number;
  /** The units of every deposit, and of each deposit's good apart. */
  readonly deposits: number;
  readonly depositGoods: ReadonlyMap<string, number>;
  /** The fish of the shoals. */
  readonly fish: number;
}

/**
 * What lies within {@link COMPARISON_RADIUS_HEXES} of `centre` on `terrain`: the nodes where `builds`
 * lets a building's walls stand, counted as cells, the trees, the stone and the deposits `measure` makes
 * of its landscape objects, and the fish of its shoals. Its cost is the surroundings, never the map.
 */
export function surroundingsOf(
  terrain: EditorTerrain,
  centre: StartNode,
  builds: (node: number) => boolean,
  measure: ObjectMeasure,
): Surroundings {
  const width = terrain.width * HALF_CELLS_PER_CELL;
  const within = nodesWithin(centre, COMPARISON_RADIUS_HEXES, width, terrain.height * HALF_CELLS_PER_CELL);
  const { objectType, objectLevel } = terrain.lanes;
  let buildable = 0;
  let trees = 0;
  let stone = 0;
  let deposits = 0;
  const depositGoods = new Map<string, number>();
  for (const node of within) {
    if (builds(node)) buildable++;
    const type = objectType[node] ?? NO_OBJECT;
    if (type === NO_OBJECT) continue;
    const measured = measure(terrain.names.objects[type] ?? '', objectLevel[node] ?? 0);
    if (measured === undefined) continue;
    if (measured.column === 'trees') trees++;
    else if (measured.column === 'stone') stone += measured.units;
    else {
      deposits += measured.units;
      depositGoods.set(measured.good, (depositGoods.get(measured.good) ?? 0) + measured.units);
    }
  }
  let fish = 0;
  for (const shoal of terrain.fish) if (within.has(shoal.hy * width + shoal.hx)) fish += shoal.count;
  return { room: Math.floor(buildable / NODES_PER_CELL), trees, stone, deposits, depositGoods, fish };
}

/** The ground a settler walks, node by node of the half-cell lattice, row-major. */
export interface WalkingGround {
  readonly width: number;
  readonly height: number;
  /** Each node's open `HEX_EDGE` bits: the ground lattice's edges, the steps the ground allows. */
  readonly edges: ArrayLike<number>;
  /** Whether a walk may step onto the node, as what stands on the map lets it. */
  enters(node: number): boolean;
}

/** A start a walk looks for: its seat and its headquarters' node. */
export interface WalkGoal extends StartNode {
  readonly seat: Seat;
}

/** The goal a walk reached first and its steps from where it began, each step one hex. */
export interface WalkRoute {
  readonly seat: Seat;
  readonly hexes: number;
}

/** Walks over a ground, its scratch kept from one walk to the next. */
export interface WalkFlood {
  /**
   * The nearest of `goals` from `from` along the walking route over `ground`, the six steps of the
   * lattice the ground's edges open; null where the ground joins none of them. A goal's node is reached
   * whatever `enters` says of it; give `enters` the nodes of the buildings the route starts and ends in.
   * Its cost is the ground the walk covers before it reaches the nearest goal.
   */
  nearest(ground: WalkingGround, from: StartNode, goals: readonly WalkGoal[]): WalkRoute | null;
}

export function createWalkFlood(): WalkFlood {
  let seen = new Uint32Array(0);
  let goalMarks = new Uint32Array(0);
  let queue = new Int32Array(0);
  let stamp = 0;
  return {
    nearest(ground, from, goals) {
      const { width, height, edges } = ground;
      const inside = (hx: number, hy: number) => hx >= 0 && hy >= 0 && hx < width && hy < height;
      if (seen.length !== width * height) {
        seen = new Uint32Array(width * height);
        goalMarks = new Uint32Array(width * height);
        queue = new Int32Array(width * height);
        stamp = 0;
      }
      if (stamp === MAX_STAMP) {
        seen.fill(0);
        goalMarks.fill(0);
        stamp = 0;
      }
      stamp++;
      const seats = new Map<number, Seat>();
      for (const goal of goals) {
        if (!inside(goal.hx, goal.hy)) continue;
        const node = goal.hy * width + goal.hx;
        if (!seats.has(node)) seats.set(node, goal.seat);
        goalMarks[node] = stamp;
      }
      if (seats.size === 0 || !inside(from.hx, from.hy)) return null;
      const start = from.hy * width + from.hx;
      const there = seats.get(start);
      if (there !== undefined) return { seat: there, hexes: 0 };
      queue[0] = start;
      seen[start] = stamp;
      let head = 0;
      let tail = 1;
      // Breadth first, one level of steps at a time: a goal is reached by its fewest steps.
      for (let level = 1; head < tail; level++) {
        const end = tail;
        for (; head < end; head++) {
          const node = queue[head] ?? 0;
          const hx = node % width;
          const hy = (node - hx) / width;
          const open = edges[node] ?? 0;
          for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
            if ((open & (1 << edge)) === 0) continue;
            const x = hexEdgeNeighbourX(hx, hy, edge);
            const y = hexEdgeNeighbourY(hy, edge);
            if (!inside(x, y)) continue;
            const next = y * width + x;
            if (seen[next] === stamp) continue;
            seen[next] = stamp;
            if (goalMarks[next] === stamp) {
              const seat = seats.get(next);
              if (seat !== undefined) return { seat, hexes: level };
            }
            if (ground.enters(next)) queue[tail++] = next;
          }
        }
      }
      return null;
    },
  };
}

/** The value a column of the comparison marks: the lowest of `values` where at least two of them
 *  differ, null where none stands out. A null value takes no part. */
export function lowestOf(values: readonly (number | null)[]): number | null {
  const held = values.filter((value): value is number => value !== null);
  const lowest = Math.min(...held);
  return held.some((value) => value !== lowest) ? lowest : null;
}
