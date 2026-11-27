import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY } from '@open-northland/data';
import type { Seat } from '@open-northland/data/map-format';
import type { StartNode } from '../placing.js';

/** The largest visit stamp before the walk's marks are cleared. */
const MAX_STAMP = 0xffff_ffff;

/** The ground a settler walks, node by node of the half-cell lattice, row-major. */
export interface WalkingGround {
  readonly width: number;
  readonly height: number;
  /** Each node's open `HEX_EDGE` bits: the ground lattice's edges, the steps the ground allows. */
  readonly edges: ArrayLike<number>;
  /** Whether a walk may step onto the node, as what stands on the map lets it. */
  enters(node: number): boolean;
}

/** A place a walk looks for: the seat it is of and one of its nodes. */
export interface WalkGoal extends StartNode {
  readonly seat: Seat;
}

/** The goal a walk reached first and its steps from where it began, each step one hex. */
export interface WalkRoute {
  readonly seat: Seat;
  readonly hexes: number;
}

/** Walks over a ground, its scratch, 12 bytes a node, kept from one walk to the next until released. */
export interface WalkFlood {
  /**
   * The nearest of `goals` from `from` along the walking route over `ground`, the six steps of the
   * lattice the ground's edges open; null where the ground joins none of them. A goal's node is reached
   * whatever `enters` says of it; give `enters` the nodes of the buildings the route starts and ends in.
   * Its cost is the ground the walk covers before it reaches the nearest goal.
   */
  nearest(ground: WalkingGround, from: StartNode, goals: readonly WalkGoal[]): WalkRoute | null;
  /** Let go of the scratch; the next walk takes it anew. */
  release(): void;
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
    release() {
      seen = new Uint32Array(0);
      goalMarks = new Uint32Array(0);
      queue = new Int32Array(0);
      stamp = 0;
    },
  };
}
