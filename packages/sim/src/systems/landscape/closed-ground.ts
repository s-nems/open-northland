import type { World } from '../../ecs/world.js';
import type { BlockOverlay } from '../../nav/block-overlay.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { evictCarcassesFromCells } from '../economy/carcasses.js';
import { evictLooseGoodsFromCells } from '../economy/goods-evict.js';
import { evictWorkFlagsFromCells } from '../economy/work-flag.js';
import { dynamicBlockOverlay } from '../footprint/blocked.js';
import { evictSettlersFromCells, type WalkerEviction } from '../movement/evict.js';
import { evictVehiclesFromCells } from '../vehicles/evict.js';
import { anyRouteFollowed, invalidateRoutesThrough } from './routes.js';

/**
 * Settle `closed`, ground that just began to block walking under a wall, a gate, a tree or a script's
 * landscape object: every walker whose route runs through it stops and searches again, and the settlers,
 * vehicles, loose goods, work flags and carcasses on it move to the nearest free ground, so none is left
 * on a node no route leaves or reaches. A house settles its footprint itself
 * (`economy/construction.ts`), since it clears its door and reserved ground too.
 */
export function settleClosedGround(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  closed: ReadonlySet<NodeId>,
  walkers: WalkerEviction,
): void {
  if (closed.size === 0) return;
  // A map's authored walls stand before anyone walks, so its load skips the route scan.
  if (anyRouteFollowed(world)) invalidateRoutesThrough(world, terrain, closed);
  evictSettlersFromCells(world, ctx, terrain, closed, walkers);
  evictVehiclesFromCells(world, ctx, terrain, closed);
  evictLooseGoodsFromCells(world, ctx, terrain, closed);
  // Built only when a flag is enclosed: a map's load places every wall before any flag stands.
  let blocked: BlockOverlay | null = null;
  evictWorkFlagsFromCells(world, ctx, terrain, closed, (node) => {
    blocked ??= dynamicBlockOverlay(world, ctx, terrain);
    return !blocked.has(node);
  });
  evictCarcassesFromCells(world, ctx, terrain, closed);
}
