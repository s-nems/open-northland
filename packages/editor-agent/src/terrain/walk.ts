import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY, type MapNode } from '@open-northland/data';
import {
  createWalkFlood,
  UNREACHED,
  type WalkFlood,
  type WalkingGround,
} from '@open-northland/editor/players';
import type { PlacementGround } from '../ports/index.js';
import type { AgentSession, MapMemory } from '../session/index.js';
import type { Building } from './view.js';

/** Walking reachability from one node over a walking ground, through the editor's walk flood. */
export interface Reach {
  /** Whether a walk from the start comes to `goal`. */
  reaches(goal: MapNode): boolean;
  /** The steps of the walk from the start to `goal`; null where no walk joins them. */
  walk(goal: MapNode): number | null;
  /** The nodes of one shortest walk from the start to `goal`, both included; null where none joins
   *  them. Of equal walks it takes the one whose last steps come by the lowest edges. */
  path(goal: MapNode): readonly MapNode[] | null;
}

/**
 * Walks from `from` over all the ground it reaches once, on first asking, entering the nodes of
 * `through` too (the building a walk starts inside); every later answer reads those steps. A step joins
 * two nodes both ways on the lattice's edges, so the steps between two nodes are the same either way;
 * two walks differ where they start or end on other nodes, as inside a building or at its door.
 */
export function walksFrom(
  walking: WalkingGround,
  flood: WalkFlood,
  from: MapNode,
  through: ReadonlySet<number>,
): Reach {
  let steps: Int32Array | null = null;
  const ground: WalkingGround = { ...walking, enters: (node) => walking.enters(node) || through.has(node) };
  const stepsOf = (): Int32Array => {
    steps ??= flood.steps(ground, from);
    return steps;
  };
  const at = ({ hx, hy }: MapNode): number => stepsOf()[hy * walking.width + hx] ?? UNREACHED;
  const walk = (goal: MapNode): number | null => {
    const step = at(goal);
    return step === UNREACHED ? null : step;
  };
  /** A node the walk went on from at `step`, one step before `node`, with an edge open to it. */
  const before = (node: MapNode, step: number): MapNode | null => {
    for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
      const hx = hexEdgeNeighbourX(node.hx, node.hy, edge);
      const hy = hexEdgeNeighbourY(node.hy, edge);
      if (hx < 0 || hy < 0 || hx >= walking.width || hy >= walking.height) continue;
      const index = hy * walking.width + hx;
      if (at({ hx, hy }) !== step || (step > 0 && !ground.enters(index))) continue;
      if (opensTo(walking, { hx, hy }, node)) return { hx, hy };
    }
    return null;
  };
  return {
    reaches: (goal) => walk(goal) !== null,
    walk,
    path(goal) {
      const length = walk(goal);
      if (length === null) return null;
      const nodes: MapNode[] = [goal];
      let node = goal;
      for (let step = length - 1; step >= 0; step--) {
        const next = before(node, step);
        if (next === null) return null;
        nodes.push(next);
        node = next;
      }
      return nodes.reverse();
    },
  };
}

/** Whether `from`'s open edges step onto `to`. */
function opensTo(walking: WalkingGround, from: MapNode, to: MapNode): boolean {
  const open = walking.edges[from.hy * walking.width + from.hx] ?? 0;
  for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
    if ((open & (1 << edge)) === 0) continue;
    if (hexEdgeNeighbourX(from.hx, from.hy, edge) === to.hx && hexEdgeNeighbourY(from.hy, edge) === to.hy)
      return true;
  }
  return false;
}

/** The walk flood a session keeps for the open map, its scratch reused by every search. */
const FLOOD: MapMemory<WalkFlood> = { make: createWalkFlood };

/** A walk kept for the ground it covered and where it started. */
interface KeptReach {
  readonly walking: WalkingGround;
  readonly from: MapNode;
  readonly building: Building | null;
  readonly reach: Reach;
}

/** How many starts' walks a session keeps, newest first: an agent asks again from the same few seats.
 *  An agent design value; a walk over the largest map holds 4 MB. */
const KEPT_REACHES = 4;
const REACHES: MapMemory<KeptReach[]> = { make: () => [] };

/** The walk from `from`, which leaves `building` where it starts inside one; kept while the ground it
 *  covered is the host's ground of the scope. */
export function reachOf(
  ground: PlacementGround,
  session: AgentSession,
  from: MapNode,
  building: Building | null,
): Reach {
  const { walking, start } = ground;
  const kept = session.kept(REACHES);
  const found = kept.find(
    (each) =>
      each.walking === walking &&
      each.building === building &&
      each.from.hx === from.hx &&
      each.from.hy === from.hy,
  );
  if (found !== undefined) return found.reach;
  const through = new Set<number>();
  if (building !== null) {
    const footprint = start.footprint(building.house, building.level, building);
    for (const wall of [building, ...(footprint?.walls ?? [])])
      through.add(wall.hy * walking.width + wall.hx);
  }
  const reach = walksFrom(walking, session.kept(FLOOD), from, through);
  kept.unshift({ walking, from, building, reach });
  kept.length = Math.min(kept.length, KEPT_REACHES);
  return reach;
}

/** The node of `building` a walk comes to first: its door, else its nearest wall; its anchor where it
 *  has no footprint. */
export function buildingGoal(ground: PlacementGround, reach: Reach, building: Building): MapNode {
  const footprint = ground.start.footprint(building.house, building.level, building);
  if (footprint === null) return building;
  const { door } = footprint;
  if (door !== undefined && reach.reaches(door)) return door;
  let best: MapNode = building;
  let fewest = Number.POSITIVE_INFINITY;
  for (const wall of footprint.walls) {
    const steps = reach.walk(wall);
    if (steps !== null && steps < fewest) {
      fewest = steps;
      best = wall;
    }
  }
  return best;
}
