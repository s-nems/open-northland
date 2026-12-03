import {
  HEX_EDGE_COUNT,
  hexEdgeNeighbourX,
  hexEdgeNeighbourY,
  type MapNode,
  type Seat,
} from '@open-northland/data';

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
export interface WalkGoal extends MapNode {
  readonly seat: Seat;
}

/** The goal a walk reached first and its steps from where it began, each step one hex. */
interface WalkRoute {
  readonly seat: Seat;
  readonly hexes: number;
}

/** The steps {@link WalkFlood.steps} gives a node no walk from its start comes to. */
export const UNREACHED = -1;

/** Walks over a ground, its scratch, 12 bytes a node, kept from one walk to the next until released. */
export interface WalkFlood {
  /**
   * The nearest of `goals` from `from` along the walking route over `ground`, the six steps of the
   * lattice the ground's edges open; null where the ground joins none of them. A goal's node is reached
   * whatever `enters` says of it; give `enters` the nodes of the buildings the route starts and ends in.
   * Its cost is the ground the walk covers before it reaches the nearest goal.
   */
  nearest(ground: WalkingGround, from: MapNode, goals: readonly WalkGoal[]): WalkRoute | null;
  /**
   * The fewest steps from `from` to each node of `ground`, row-major, {@link UNREACHED} where no walk
   * comes. A node `enters` refuses gets the steps of the walk that comes to it, as a goal would, and
   * leads nowhere. Its cost is all the ground the walk covers.
   */
  steps(ground: WalkingGround, from: MapNode): Int32Array;
  /** Let go of the scratch; the next walk takes it anew. */
  release(): void;
}

export function createWalkFlood(): WalkFlood {
  let seen = new Uint32Array(0);
  let goalMarks = new Uint32Array(0);
  let queue = new Int32Array(0);
  let stamp = 0;
  /** Takes the scratch for a walk over `ground`, with a stamp no node holds yet. */
  const begin = ({ width, height }: WalkingGround): void => {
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
  };
  /** Walks breadth first from node `start`, one level of steps at a time, telling `met` of each node
   *  the walk comes to by its fewest steps until `met` says it is done. */
  const spread = (
    ground: WalkingGround,
    start: number,
    met: (node: number, level: number) => boolean,
  ): void => {
    const { width, height, edges } = ground;
    queue[0] = start;
    seen[start] = stamp;
    let head = 0;
    let tail = 1;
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
          if (x < 0 || y < 0 || x >= width || y >= height) continue;
          const next = y * width + x;
          if (seen[next] === stamp) continue;
          seen[next] = stamp;
          if (met(next, level)) return;
          if (ground.enters(next)) queue[tail++] = next;
        }
      }
    }
  };
  const inside = ({ width, height }: WalkingGround, { hx, hy }: MapNode) =>
    hx >= 0 && hy >= 0 && hx < width && hy < height;
  return {
    nearest(ground, from, goals) {
      begin(ground);
      const seats = new Map<number, Seat>();
      for (const goal of goals) {
        if (!inside(ground, goal)) continue;
        const node = goal.hy * ground.width + goal.hx;
        if (!seats.has(node)) seats.set(node, goal.seat);
        goalMarks[node] = stamp;
      }
      if (seats.size === 0 || !inside(ground, from)) return null;
      const start = from.hy * ground.width + from.hx;
      const there = seats.get(start);
      if (there !== undefined) return { seat: there, hexes: 0 };
      const found: { route: WalkRoute | null } = { route: null };
      spread(ground, start, (node, level) => {
        const seat = goalMarks[node] === stamp ? seats.get(node) : undefined;
        if (seat === undefined) return false;
        found.route = { seat, hexes: level };
        return true;
      });
      return found.route;
    },
    steps(ground, from) {
      const steps = new Int32Array(ground.width * ground.height).fill(UNREACHED);
      if (!inside(ground, from)) return steps;
      begin(ground);
      const start = from.hy * ground.width + from.hx;
      steps[start] = 0;
      spread(ground, start, (node, level) => {
        steps[node] = level;
        return false;
      });
      return steps;
    },
    release() {
      seen = new Uint32Array(0);
      goalMarks = new Uint32Array(0);
      queue = new Int32Array(0);
      stamp = 0;
    },
  };
}
