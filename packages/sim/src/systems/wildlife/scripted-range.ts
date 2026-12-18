import { Anger, Frightened, Owner, StayPoint, WildHabitat } from '../../components/index.js';
import type { Entity, World } from '../../ecs/world.js';
import type { HalfCellNode } from '../../nav/halfcell.js';
import type { TerrainGraph } from '../../nav/terrain/index.js';
import type { SystemContext } from '../context.js';
import { stopAtNextNode } from '../movement/nav-state.js';

/** The narrowest leash, in map points. A stacked animal steps 2 points aside to clear its neighbour, which
 *  must never carry it past a leash that would call it back; the content's own ranges are at least 3. */
export const LEASH_FLOOR_POINTS = 3;

/**
 * Keep the wild animal `e` within `range` map points of `point` from now on, and never less than
 * {@link LEASH_FLOOR_POINTS}: its birth, stay and work-center points move there, the range bounds its roaming
 * in place of its species' own, and it decides again at once. A walk is cut at its next map point; a fight or
 * a flight runs on, and the animal comes back after. An animal a seat owns or claimed is left as it is.
 */
export function leashAnimal(
  world: World,
  ctx: SystemContext,
  terrain: TerrainGraph,
  e: Entity,
  point: HalfCellNode,
  range: number,
): void {
  if (!world.has(e, WildHabitat) || world.has(e, Owner)) return;
  const anchor = terrain.nodeAtClamped(point.hx, point.hy);
  const habitat = world.mut(e, WildHabitat);
  habitat.birth = anchor;
  habitat.workCenter = anchor;
  habitat.leash = Math.max(LEASH_FLOOR_POINTS, range);
  habitat.food = 0;
  habitat.nextPoint = undefined;
  habitat.nextStayAt = ctx.tick;
  if (world.get(e, StayPoint).cell !== anchor) world.mut(e, StayPoint).cell = anchor;
  if (!world.has(e, Frightened) && !world.has(e, Anger)) stopAtNextNode(world, e);
}
