import { PathFollow, PathRoute, Position } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import { type NodeBounds, routeBoundsOf } from '../movement/route-bounds.js';

/** Block edge in nodes. Only the cost of a lookup depends on it, never which walkers it answers. */
const BLOCK_NODES = 64;
/** A route whose bounds span more blocks than this sits in the list every lookup reads, so one long
 *  route costs one entry rather than one per block. */
const MOST_BLOCKS_PER_ROUTE = 16;

/** The followed routes bucketed by the blocks their bounds touch, valid while no route was set or
 *  dropped. Built over the walkers in the order a `query(PathFollow, PathRoute, Position)` visits them,
 *  which only a change of the two route stores' membership can reorder. */
interface RouteIndex {
  readonly terrain: TerrainGraph;
  readonly followGeneration: number;
  readonly routeGeneration: number;
  readonly routeWrites: number;
  /** The walkers by ordinal, in query order, with their route bounds. */
  readonly walkers: readonly Entity[];
  readonly bounds: readonly NodeBounds[];
  /** Ordinals by block key; {@link wide} holds the routes too wide to bucket. */
  readonly blocks: ReadonlyMap<number, readonly number[]>;
  readonly wide: readonly number[];
  readonly blockColumns: number;
}

const indexes = new WeakMap<World, RouteIndex>();

function current(world: World, terrain: TerrainGraph): RouteIndex {
  const held = indexes.get(world);
  const followGeneration = world.componentGeneration(PathFollow);
  const routeGeneration = world.componentGeneration(PathRoute);
  const routeWrites = world.componentValueGeneration(PathRoute);
  if (
    held !== undefined &&
    held.terrain === terrain &&
    held.followGeneration === followGeneration &&
    held.routeGeneration === routeGeneration &&
    held.routeWrites === routeWrites
  )
    return held;
  const walkers: Entity[] = [];
  const bounds: NodeBounds[] = [];
  const blocks = new Map<number, number[]>();
  const wide: number[] = [];
  const blockColumns = Math.ceil(terrain.width / BLOCK_NODES) + 1;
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
  const index = {
    terrain,
    followGeneration,
    routeGeneration,
    routeWrites,
    walkers,
    bounds,
    blocks,
    wide,
    blockColumns,
  };
  indexes.set(world, index);
  return index;
}

function boundsMeet(a: NodeBounds, b: NodeBounds): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}

/**
 * The walkers of `query(PathFollow, PathRoute, Position)` whose route bounds meet `closed`, in the order
 * that query visits them. Costs the routes near `closed` while no route changed since the last call, so a
 * run of walls closing in one tick reads the walkers once.
 */
export function walkersWhoseRoutesMeet(world: World, terrain: TerrainGraph, closed: NodeBounds): Entity[] {
  // The query walks its smallest store: the index follows the same walk while that is a route store.
  if (world.count(Position) < Math.min(world.count(PathFollow), world.count(PathRoute))) {
    const met: Entity[] = [];
    for (const e of world.query(PathFollow, PathRoute, Position))
      if (boundsMeet(routeBoundsOf(terrain, world.get(e, PathRoute).waypoints), closed)) met.push(e);
    return met;
  }
  const index = current(world, terrain);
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
