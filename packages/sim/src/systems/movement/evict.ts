import { PathRequest, Position } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { BlockOverlay } from '../../nav/block-overlay.js';
import { nodeOfPosition, positionOfNode } from '../../nav/halfcell.js';
import { hasOpenSide, NEAREST_NODE_SEARCH_CAP, nearestUnblockedNode } from '../../nav/nearest.js';
import { ringCollect, ringSearch, STAND_SEARCH_CAP } from '../../nav/ring-search.js';
import type { NodeId, TerrainGraph, Traversal } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import {
  buildingDoorwayNodes,
  buildingWalkBodyOf,
  clearedGroundOf,
  dynamicBlockOverlay,
} from '../footprint/index.js';
import { anyRouteFollowed, invalidateRoutesThrough } from '../landscape/routes.js';
import { canonicalById, entityNode, type NodeBuckets } from '../spatial/nodes.js';
import { settlersByNode } from './settler-nodes.js';

export { settlersByNode } from './settler-nodes.js';

import { dropPath, isTravelling } from './nav-state.js';
import { settlerTraversal } from './traversal.js';

/**
 * Move every settler standing inside `building`'s walk-blocked footprint, on ground it encloses or in its
 * carved door passage, and every one the stamp just sealed into a one-node nook beside it, walkers
 * included, onto the nearest free cell, and stop every walker whose route runs into the body short of it.
 * The move is instant because an enclosed cell has no walkable route out: the pathfinder exempts only a blocked start node. A walker
 * moved off routes again from where it lands. Approximation: nook eviction and the missing Owner gate
 * (neutral fixtures and animals are displaced too) have no observed original counterpart.
 */
export function evictSettlersFromFootprint(world: World, ctx: SystemContext, building: Entity): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return; // mapless sim: no cells to stand on
  const walk = buildingWalkBodyOf(world, ctx, terrain, building);
  const cleared = clearedGroundOf(world, ctx, terrain, building);
  if (walk === null || cleared === null) return; // nothing impassable
  // The carved passage is ground to cross, never to stand on, so it is cleared with the body; the door
  // node, the passage's start, is spared like every door.
  for (const cell of walk.passage) if (cell !== walk.door) cleared.add(cell);
  evictSettlersFromCells(world, ctx, terrain, cleared, 'move');
  if (anyRouteFollowed(world)) invalidateRoutesThrough(world, terrain, walk.body);
}

/** Whether an eviction also moves settlers on their way off the cells, where a route could leave them
 *  walled in; a wall site instead waits for them to pass. */
export type WalkerEviction = 'move' | 'wait';

/** {@link evictSettlersFromFootprint}'s move over cells nobody may stand on, such as a finished wall's body. */
export function evictSettlersFromCells(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  body: ReadonlySet<NodeId>,
  walkers: WalkerEviction,
): void {
  // Only the settlers on the cells or beside them can be evicted, looked up by node.
  const evictable = (e: Entity): boolean => walkers === 'move' || !isTravelling(world, e);
  const byNode = settlersByNode(world);
  const evicteesUnsorted: Entity[] = [];
  const nookCandidates = new Set<Entity>();
  for (const cell of body) {
    const atCell = byNode.at(terrain.xOf(cell), terrain.yOf(cell));
    for (let j = 0; j < atCell.length; j++) {
      const e = atCell[j] as Entity;
      if (evictable(e)) evicteesUnsorted.push(e);
    }
    const neighbours = terrain.neighbours(cell);
    for (let j = 0; j < neighbours.length; j++) {
      const n = neighbours[j] as NodeId;
      if (body.has(n)) continue;
      const atNeighbour = byNode.at(terrain.xOf(n), terrain.yOf(n));
      for (let k = 0; k < atNeighbour.length; k++) {
        const e = atNeighbour[k] as Entity;
        if (evictable(e)) nookCandidates.add(e);
      }
    }
  }
  if (evicteesUnsorted.length === 0 && nookCandidates.size === 0) return;
  // The membership view, not the owning-set union: every read below is a `.has`.
  const blocked = dynamicBlockOverlay(world, ctx, terrain); // includes this building's own body
  const doors = buildingDoorwayNodes(world, ctx, terrain);
  // A door and the passage behind it are designated ground rather than a nook, so they are spared here as
  // the blocked set spares them.
  for (const e of nookCandidates) {
    const at = entityNode(world, terrain, e);
    if (blocked.has(at) || doors.has(at)) continue;
    if (!hasOpenSide(terrain, at, blocked, settlerTraversal(world, e))) evicteesUnsorted.push(e);
  }
  if (evicteesUnsorted.length === 0) return;
  // Canonical order fixes the Position-write and claim order.
  const evictees = canonicalById(evicteesUnsorted);

  // Travellers count too, since a landing must not stack on anyone.
  const occupancy = byNode;
  const claimed = new Set<NodeId>();
  for (let i = 0; i < evictees.length; i++) {
    const e = evictees[i] as Entity;
    const free = nearestFreeCellOutside(
      terrain,
      entityNode(world, terrain, e),
      body,
      blocked,
      doors,
      occupancy,
      claimed,
      settlerTraversal(world, e),
    );
    if (free === null) continue; // boxed in - nowhere free to stand; the unit stays
    claimed.add(free);
    const c = terrain.coordsOf(free);
    const centre = positionOfNode(c.x, c.y);
    const pos = world.mut(e, Position);
    pos.x = centre.x;
    pos.y = centre.y;
    // The navigation planner routes a walker's goal again from the landing.
    dropPath(world, e);
    world.remove(e, PathRequest);
  }
}

/**
 * Push a settler that spawned on walk-blocked ground, or in a sealed one-node nook, off it. Authored maps
 * enqueue every `placeBuilding` before any `spawnSettler`, so humans land inside bodies the footprint
 * eviction already passed over. This crosses other buildings' bodies but never unwalkable terrain, and
 * skips the occupancy check that would cost O(settlers) per spawn; the optional `claimed` set threads one
 * command's batch so a herd fans out instead of stacking. Approximation: whether the original leaves
 * these humans standing on a body, or in a nook between trees, is unobserved.
 */
export function evictSettlerFromBlockedSpawn(
  world: World,
  ctx: SystemContext,
  settler: Entity,
  claimed?: Set<NodeId>,
): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return; // mapless sim: no cells to stand on
  const p = world.tryMut(settler, Position);
  if (p === undefined) return;
  const n = nodeOfPosition(p.x, p.y);
  // An off-map spawn stays put: clamping would judge standability from a border node it is not on.
  if (!terrain.inBounds(n.hx, n.hy)) return;
  const from = terrain.nodeAt(n.hx, n.hy);
  const landing = spawnLanding(world, ctx, terrain, from, settlerTraversal(world, settler), claimed);
  if (landing === null) return; // boxed in - nowhere free to stand; the settler stays put
  // Even without a push, a later unit in the batch must avoid the node.
  claimed?.add(landing);
  if (landing === from) return;
  const c = terrain.coordsOf(landing);
  const centre = positionOfNode(c.x, c.y);
  p.x = centre.x;
  p.y = centre.y;
}

/**
 * Where {@link evictSettlerFromBlockedSpawn} stands a settler spawned on `from`: `from` itself when it
 * is free, off every doorway and keeps an open side, else the nearest such node, else the nearest free
 * sealed one, or null when boxed in (the settler then stays on `from`).
 */
export function spawnLanding(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  from: NodeId,
  traversal: Traversal,
  claimed?: ReadonlySet<NodeId>,
): NodeId | null {
  const blocked = dynamicBlockOverlay(world, ctx, terrain);
  const doorways = buildingDoorwayNodes(world, ctx, terrain);
  const taken = claimed?.has(from) ?? false;
  if (
    terrain.traversable(from, traversal) &&
    !blocked.has(from) &&
    !taken &&
    !doorways.has(from) &&
    hasOpenSide(terrain, from, blocked, traversal)
  )
    return from;
  return nearestUnblockedNode(terrain, from, blocked, {
    claimed,
    traversal,
    avoid: doorways,
    sealedFallback: true,
  });
}

/** Nodes a crowd's landing search may visit per member beyond the lone search's budget, so ground
 *  where only every fourth node is open still seats the whole crowd. Authored search-cost guard. */
const CROWD_SEARCH_PER_LANDING = 4;

/**
 * Up to `count` distinct landings for a crowd placed on one node, nearest first: the first is
 * {@link spawnLanding}'s, the rest spread from it over unblocked ground only, so a crowd beside a wall
 * stays on its side rather than landing in the enclosure behind it. Fewer than `count` when the ground
 * there runs out; the rest stay on `from`.
 */
export function crowdLandings(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  from: NodeId,
  count: number,
  traversal: Traversal,
): NodeId[] {
  if (count <= 0) return [];
  const first = spawnLanding(world, ctx, terrain, from, traversal);
  if (first === null) return [];
  const blocked = dynamicBlockOverlay(world, ctx, terrain);
  const doorways = buildingDoorwayNodes(world, ctx, terrain);
  const probe = {
    traverse: (n: NodeId) => !blocked.has(n),
    accept: (n: NodeId) => !doorways.has(n) && hasOpenSide(terrain, n, blocked, traversal),
  };
  const cap = NEAREST_NODE_SEARCH_CAP + count * CROWD_SEARCH_PER_LANDING;
  return [first, ...ringCollect(terrain, first, cap, probe, count - 1, traversal)];
}

/**
 * The nearest free node outside every walk-block: the search may cross the evicting building's own `body`
 * but no other blocked cell, and the landing keeps an open side so a push never wedges the settler into
 * the next one-node pocket. Null when nothing free is reachable within the cap. Its traversal rules
 * differ from the spacing drives' `nearestFreeCell`, so only {@link hasOpenSide} is shared.
 */
function nearestFreeCellOutside(
  terrain: TerrainGraph,
  from: NodeId,
  body: ReadonlySet<NodeId>,
  blocked: BlockOverlay,
  doors: ReadonlySet<NodeId>,
  occupancy: NodeBuckets,
  claimed: ReadonlySet<NodeId>,
  traversal: Traversal,
): NodeId | null {
  return ringSearch(
    terrain,
    from,
    // The body's own cells are on top, so a wide one never hides the ground past it.
    STAND_SEARCH_CAP + body.size,
    {
      traverse: (n) => !blocked.has(n) || body.has(n),
      accept: (n) => {
        if (body.has(n) || blocked.has(n) || doors.has(n) || claimed.has(n)) return false;
        if (occupancy.at(terrain.xOf(n), terrain.yOf(n)).length !== 0) return false;
        return hasOpenSide(terrain, n, blocked, traversal);
      },
    },
    traversal,
  );
}
