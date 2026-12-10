import { PathFollow, PathRoute, Position } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import { type NodeBounds, routeBoundsOf } from '../movement/route-bounds.js';

/** Block edge in nodes. Only the cost of a lookup depends on it, never which walkers it answers. */
const BLOCK_NODES = 64;
/** A route whose bounds span more blocks than this sits in the list every lookup reads, so one long
 *  route costs one entry rather than one per block. */
const MOST_BLOCKS_PER_ROUTE = 16;

/** What a lookup saw of the route stores: the index stays valid while none of it moves. */
interface RouteGenerations {
  readonly terrain: TerrainGraph;
  readonly followGeneration: number;
  readonly routeGeneration: number;
  readonly routeWrites: number;
}

/** The followed routes bucketed by the blocks their bounds touch. Built over the walkers in the order a
 *  `query(PathFollow, PathRoute, Position)` visits them, which only a change of the two route stores'
 *  membership can reorder. */
interface RouteIndex {
  /** The walkers by ordinal, in query order, with their route bounds. */
  readonly walkers: readonly Entity[];
  readonly bounds: readonly NodeBounds[];
  /** Ordinals by block key; {@link wide} holds the routes too wide to bucket. */
  readonly blocks: ReadonlyMap<number, readonly number[]>;
  readonly wide: readonly number[];
  readonly blockColumns: number;
}

/** Per world, the generations the last lookup saw and, once a second lookup saw them too, their index.
 *  Derived, never hashed. */
const held = new WeakMap<World, { readonly seen: RouteGenerations; index: RouteIndex | undefined }>();

/**
 * The index while the routes stood still since the previous lookup, else undefined. In a match nearly
 * every closing finds a route changed since the last one, and bucketing all routes then costs more than
 * one scan; only a run of closings over unchanged routes, such as a map's load, repays the build.
 */
function settledIndex(world: World, terrain: TerrainGraph): RouteIndex | undefined {
  const seen: RouteGenerations = {
    terrain,
    followGeneration: world.componentGeneration(PathFollow),
    routeGeneration: world.componentGeneration(PathRoute),
    routeWrites: world.componentValueGeneration(PathRoute),
  };
  const last = held.get(world);
  if (
    last === undefined ||
    last.seen.terrain !== seen.terrain ||
    last.seen.followGeneration !== seen.followGeneration ||
    last.seen.routeGeneration !== seen.routeGeneration ||
    last.seen.routeWrites !== seen.routeWrites
  ) {
    held.set(world, { seen, index: undefined });
    return undefined;
  }
  last.index ??= buildIndex(world, terrain);
  return last.index;
}

function buildIndex(world: World, terrain: TerrainGraph): RouteIndex {
  const walkers: Entity[] = [];
  const bounds: NodeBounds[] = [];
  const blocks = new Map<number, number[]>();
  const wide: number[] = [];
  const blockColumns = Math.ceil(terrain.width / BLOCK_NODES);
  for (const e of world.query(PathFollow, PathRoute)) {
    const ordinal = walkers.length;
    const box = routeBoundsOf(terrain, world.get(e, PathRoute).waypoints);
    walkers.push(e);
    bounds.push(box);
    // An empty route meets nothing.
    if (box.minX > box.maxX) continue;
    const minBx = Math.floor(box.minX / BLOCK_NODES);
    const maxBx = Math.floor(box.maxX / BLOCK_NODES);
    const minBy = Math.floor(box.minY / BLOCK_NODES);
    const maxBy = Math.floor(box.maxY / BLOCK_NODES);
    if ((maxBx - minBx + 1) * (maxBy - minBy + 1) > MOST_BLOCKS_PER_ROUTE) {
      wide.push(ordinal);
      continue;
    }
    for (let by = minBy; by <= maxBy; by++) {
      for (let bx = minBx; bx <= maxBx; bx++) {
        const key = by * blockColumns + bx;
        const list = blocks.get(key);
        if (list === undefined) blocks.set(key, [ordinal]);
        else list.push(ordinal);
      }
    }
  }
  return { walkers, bounds, blocks, wide, blockColumns };
}

function boundsMeet(a: NodeBounds, b: NodeBounds): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}

function scanWalkers(world: World, terrain: TerrainGraph, closed: NodeBounds): Entity[] {
  const met: Entity[] = [];
  for (const e of world.query(PathFollow, PathRoute, Position))
    if (boundsMeet(routeBoundsOf(terrain, world.get(e, PathRoute).waypoints), closed)) met.push(e);
  return met;
}

/**
 * The walkers of `query(PathFollow, PathRoute, Position)` whose route bounds meet `closed`, in the order
 * that query visits them. Costs one bounds test per walker, or only the routes near `closed` from the
 * second of a run of calls with no route changed in between.
 */
export function walkersWhoseRoutesMeet(world: World, terrain: TerrainGraph, closed: NodeBounds): Entity[] {
  // The query walks its smallest store: the index follows the same walk while that is a route store.
  if (world.count(Position) < Math.min(world.count(PathFollow), world.count(PathRoute)))
    return scanWalkers(world, terrain, closed);
  const index = settledIndex(world, terrain);
  if (index === undefined) return scanWalkers(world, terrain, closed);
  const ordinals = [...index.wide];
  const minBx = Math.max(0, Math.floor(closed.minX / BLOCK_NODES));
  const maxBx = Math.min(index.blockColumns - 1, Math.floor(closed.maxX / BLOCK_NODES));
  const minBy = Math.max(0, Math.floor(closed.minY / BLOCK_NODES));
  const maxBy = Math.floor(closed.maxY / BLOCK_NODES);
  for (let by = minBy; by <= maxBy; by++) {
    for (let bx = minBx; bx <= maxBx; bx++) {
      const list = index.blocks.get(by * index.blockColumns + bx);
      if (list !== undefined) for (const ordinal of list) ordinals.push(ordinal);
    }
  }
  ordinals.sort((a, b) => a - b);
  const met: Entity[] = [];
  let last = -1;
  for (const ordinal of ordinals) {
    if (ordinal === last) continue;
    last = ordinal;
    const e = index.walkers[ordinal] as Entity;
    const box = index.bounds[ordinal] as NodeBounds;
    if (boundsMeet(box, closed) && world.has(e, Position)) met.push(e);
  }
  return met;
}
