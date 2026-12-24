import {
  Building,
  GroundDrop,
  HarvestedBy,
  Palisade,
  Position,
  RoadSite,
  Stockpile,
} from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { BlockOverlay } from '../../nav/block-overlay.js';
import { nodeOfPosition, positionOfNode } from '../../nav/halfcell.js';
import { ringSearch, STAND_SEARCH_CAP } from '../../nav/ring-search.js';
import type { NodeId, TerrainGraph } from '../../nav/terrain/index.js';
import type { ContentContext, SystemContext } from '../context.js';
import {
  buildingDoorwayNodes,
  clearedGroundOf,
  dynamicBlockOverlay,
  positionedStanceCells,
  routeRegions,
} from '../footprint/index.js';
import { canonicalById } from '../spatial/nodes.js';
import { stockpilesAtNode } from '../spatial/stockpiles.js';

/**
 * Push every loose ground pile lying inside `building`'s walk-blocked footprint, or on ground it encloses,
 * out onto the nearest free cell. Left buried, a pile stays indexed and geometrically nearest while its stand is unreachable, so every
 * fetcher path-fails against it on a loop. Placement legally lands on piles, so building on a heap of felled
 * wood displaces the wood rather than losing it.
 *
 * A pile is any positioned {@link Stockpile} that is not a persistent store. Each is re-created at its
 * landing node rather than moved in place, since a positioned stockpile never moves in the node index.
 * Buried piles are visited in canonical ascending-id order and each landed pile occupies its node in the
 * index before the next search runs.
 */
export function evictLooseGoodsFromFootprint(world: World, ctx: SystemContext, building: Entity): void {
  const terrain = ctx.terrain;
  if (terrain === undefined) return;
  const body = clearedGroundOf(world, ctx, terrain, building);
  if (body === null) return;
  evictLooseGoodsFromCells(world, ctx, terrain, body);
}

/** {@link evictLooseGoodsFromFootprint} over cells no pile may lie on, such as a finished wall's body. */
export function evictLooseGoodsFromCells(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  body: ReadonlySet<NodeId>,
): void {
  // Snapshot the buried piles before mutating - the landing loop below creates and destroys entities
  // in the very index this scan reads.
  const buriedUnsorted: Entity[] = [];
  for (const cell of body) {
    const { x, y } = terrain.coordsOf(cell);
    for (const e of stockpilesAtNode(world, x, y)) {
      // A persistent store keeps its cell, and a wall's or road site's stock is its own construction hold.
      if (world.has(e, Building) || world.has(e, Palisade) || world.has(e, RoadSite)) continue;
      buriedUnsorted.push(e);
    }
  }
  if (buriedUnsorted.length === 0) return;
  const blocked = dynamicBlockOverlay(world, ctx, terrain); // includes this building's own body
  const doors = buildingDoorwayNodes(world, ctx, terrain);
  for (const pile of canonicalById(buriedUnsorted)) {
    const pos = world.get(pile, Position);
    const n = nodeOfPosition(pos.x, pos.y);
    const landing = nearestPileLanding(
      world,
      terrain,
      terrain.nodeAtClamped(n.hx, n.hy),
      body,
      blocked,
      doors,
    );
    if (landing === null) continue; // boxed in - the pile stays where it lies
    movePile(world, terrain, pile, landing);
  }
}

/**
 * Move the ground drops at `cell` that no walk from `landing` can reach onto `landing`, the stance a
 * harvester worked a just-removed node from. A node's neighbours can keep its cell covered, or leave only
 * a sealed pocket beside it, after it goes, and a drop left there is a source every fetcher path-fails
 * on. Drops are visited in ascending id order.
 */
export function landStrandedDrops(
  world: World,
  ctx: ContentContext,
  terrain: TerrainGraph,
  cell: NodeId,
  landing: NodeId,
): void {
  const { x, y } = terrain.coordsOf(cell);
  const regions = routeRegions(world, ctx, terrain);
  const stranded = stockpilesAtNode(world, x, y).filter(
    (e) =>
      world.has(e, GroundDrop) &&
      positionedStanceCells(world, ctx, terrain, e).every((stance) => regions.unroutable(landing, stance)),
  );
  if (stranded.length === 0 || !regions.standable(landing)) return;
  for (const pile of canonicalById(stranded)) movePile(world, terrain, pile, landing);
}

/** Re-create `pile` at `landing`, since a positioned stockpile never moves in the node index. */
function movePile(world: World, terrain: TerrainGraph, pile: Entity, landing: NodeId): void {
  const c = terrain.coordsOf(landing);
  const at = positionOfNode(c.x, c.y);
  const moved = world.create();
  world.add(moved, Position, { x: at.x, y: at.y });
  world.add(moved, Stockpile, { amounts: world.get(pile, Stockpile).amounts });
  const trunk = world.tryGet(pile, GroundDrop);
  if (trunk !== undefined) world.add(moved, GroundDrop, { goodType: trunk.goodType });
  const harvested = world.tryGet(pile, HarvestedBy);
  if (harvested !== undefined) world.add(moved, HarvestedBy, { by: harvested.by });
  world.destroy(pile);
}

/**
 * The nearest walkable node outside every walk-block where a displaced pile may lie: unblocked and off
 * every doorway. It may traverse the evicting building's own `body`, since the pile is displaced across its plot
 * rather than carried, but never any other blocked cell. Settler occupancy is not tested, as a pile and a
 * settler share a tile freely.
 *
 * A tile with no pile yet is preferred so a different-good heap is never buried under the landing; when the
 * cap runs out before one turns up, the second pass lands on an occupied tile, which is a supported state.
 */
function nearestPileLanding(
  world: World,
  terrain: TerrainGraph,
  from: NodeId,
  body: ReadonlySet<NodeId>,
  blocked: BlockOverlay,
  doors: ReadonlySet<NodeId>,
): NodeId | null {
  const traverse = (n: NodeId): boolean => !blocked.has(n) || body.has(n);
  const standable = (n: NodeId): boolean => !body.has(n) && !blocked.has(n) && !doors.has(n);
  const cap = STAND_SEARCH_CAP + body.size;
  const vacant = ringSearch(terrain, from, cap, {
    traverse,
    accept: (n) => {
      if (!standable(n)) return false;
      const { x, y } = terrain.coordsOf(n);
      return stockpilesAtNode(world, x, y).length === 0;
    },
  });
  return vacant ?? ringSearch(terrain, from, cap, { traverse, accept: standable });
}
